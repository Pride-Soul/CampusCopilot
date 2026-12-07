package com.campuscopilot.phone;

import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * 手表直连手机（同一 Wi-Fi）：手机 App 在局域网开一个小服务，接口路径和电脑服务一样，
 * 只是前面多一段密钥：http://手机IP:8765/w/密钥/api/state。
 * 密钥只在手机扫手表二维码时发给手表，同一 Wi-Fi 下的其他设备猜不到，读不到你的数据。
 */
final class LocalApiServer {
    static final int PORT = 8765;
    private static final String TAG = "CampusLocalApi";
    private static final int MAX_BODY = 64 * 1024;

    private final String prefix;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final ScheduledExecutorService pinger = Executors.newSingleThreadScheduledExecutor();
    private volatile ServerSocket socket;

    LocalApiServer(String token) {
        this.prefix = "/w/" + token;
    }

    void start() {
        if (socket != null) return;
        pool.execute(() -> {
            try (ServerSocket server = new ServerSocket()) {
                server.setReuseAddress(true);
                server.bind(new InetSocketAddress(PORT));
                socket = server;
                while (!server.isClosed()) {
                    Socket client = server.accept();
                    pool.execute(() -> serve(client));
                }
            } catch (IOException error) {
                if (socket != null) Log.w(TAG, "Local API stopped", error);
            } finally {
                socket = null;
            }
        });
        // SSE 保活：手表读超时 25 秒，每 15 秒发一次 ping
        pinger.scheduleWithFixedDelay(() -> PhoneApi.push("ping", "{}"), 15, 15, TimeUnit.SECONDS);
    }

    void stop() {
        ServerSocket server = socket;
        socket = null;
        if (server != null) {
            try {
                server.close();
            } catch (IOException ignored) {
                // 已关闭
            }
        }
        pinger.shutdownNow();
        pool.shutdownNow();
        PhoneApi.closeListeners();
    }

    /** 本机在 Wi-Fi / 热点里的 IPv4 地址，手表连这个；找不到时为 null */
    static String lanAddress() {
        try {
            String fallback = null;
            for (NetworkInterface face : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!face.isUp() || face.isLoopback()) continue;
                for (InetAddress address : Collections.list(face.getInetAddresses())) {
                    if (!(address instanceof Inet4Address) || !address.isSiteLocalAddress()) continue;
                    String name = face.getName().toLowerCase(Locale.ROOT);
                    if (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan")) {
                        return address.getHostAddress();
                    }
                    if (fallback == null) fallback = address.getHostAddress();
                }
            }
            return fallback;
        } catch (SocketException error) {
            return null;
        }
    }

    private void serve(Socket client) {
        boolean keepOpen = false;
        try {
            client.setSoTimeout(10000);
            InputStream in = client.getInputStream();
            String requestLine = readLine(in);
            if (requestLine == null) return;
            String[] parts = requestLine.split(" ");
            if (parts.length < 2) return;
            String method = parts[0];
            String target = parts[1];
            int length = 0;
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                int colon = line.indexOf(':');
                if (colon > 0 && line.substring(0, colon).trim().equalsIgnoreCase("content-length")) {
                    length = Integer.parseInt(line.substring(colon + 1).trim());
                }
            }
            if (length < 0 || length > MAX_BODY) {
                respond(client, PhoneApi.failure(413, "请求太大"));
                return;
            }
            byte[] body = new byte[length];
            int read = 0;
            while (read < length) {
                int n = in.read(body, read, length - read);
                if (n < 0) break;
                read += n;
            }

            String path = target.contains("?") ? target.substring(0, target.indexOf('?')) : target;
            if (!path.startsWith(prefix + "/")) {
                respond(client, PhoneApi.failure(404, "地址不对，请在手机 App 里重新扫手表的二维码"));
                return;
            }
            path = path.substring(prefix.length());

            if ("GET".equals(method) && "/api/events".equals(path)) {
                OutputStream out = client.getOutputStream();
                out.write(("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream; charset=utf-8\r\n"
                    + "Cache-Control: no-cache\r\nConnection: keep-alive\r\n\r\nevent: ping\ndata: {}\n\n")
                    .getBytes(StandardCharsets.UTF_8));
                out.flush();
                client.setSoTimeout(0);
                PhoneApi.addListener(client);
                keepOpen = true;
                return;
            }
            respond(client, PhoneApi.call(method, path, new String(body, 0, read, StandardCharsets.UTF_8)));
        } catch (IOException | RuntimeException error) {
            Log.w(TAG, "Bad request", error);
        } finally {
            if (!keepOpen) {
                try {
                    client.close();
                } catch (IOException ignored) {
                    // 已关闭
                }
            }
        }
    }

    private static void respond(Socket client, PhoneApi.Reply reply) throws IOException {
        byte[] bytes = reply.body.getBytes(StandardCharsets.UTF_8);
        OutputStream out = client.getOutputStream();
        out.write(("HTTP/1.1 " + reply.status + " " + (reply.status < 300 ? "OK" : "Error") + "\r\n"
            + "Content-Type: application/json; charset=utf-8\r\nContent-Length: " + bytes.length
            + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(bytes);
        out.flush();
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') break;
            if (c != '\r') line.write(c);
            if (line.size() > 8192) throw new IOException("Header too long");
        }
        if (c == -1 && line.size() == 0) return null;
        return line.toString("UTF-8");
    }
}
