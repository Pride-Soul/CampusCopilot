package com.campuscopilot.phone;

import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * 手表直连手机时的「后端」：把手表的接口请求交给 App 网页里的本机数据（window.__campusWatchApi），
 * 并把网页推来的变化（state / plugins / toast）转发给正在监听的手表。
 * 局域网小服务 {@link LocalApiServer} 和蓝牙中转 {@link WatchRelayService} 共用这里。
 */
final class PhoneApi {
    /** 一次请求的结果：HTTP 状态码 + JSON 文本 */
    static final class Reply {
        final int status;
        final String body;

        Reply(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static volatile WebView engine;
    /** 手机正在实时同步的电脑地址；空 = 用本机数据 */
    private static volatile String live = "";
    private static final List<Socket> listeners = new CopyOnWriteArrayList<>();
    /** 写 SSE 放到单独线程，慢的手表不会卡住网页 */
    private static final ExecutorService writer = Executors.newSingleThreadExecutor();

    private PhoneApi() {}

    static void attach(WebView view) {
        engine = view;
    }

    static void detach(WebView view) {
        if (engine == view) engine = null;
        closeListeners();
    }

    static boolean ready() {
        return engine != null;
    }

    static void setLive(String server) {
        live = server == null ? "" : server;
    }

    static String live() {
        return live;
    }

    /** 只放行手表用到的几个接口 */
    static boolean allowed(String method, String path) {
        if ("GET".equals(method)) return path.matches("/api/(health|state|plugins)");
        return "POST".equals(method) && path.matches("/api/plugins/[A-Za-z0-9_.%+-]+/actions/[A-Za-z0-9_.%+-]+");
    }

    /** 在后台线程调用：转给网页处理，最多等 6 秒 */
    static Reply call(String method, String path, String body) {
        WebView view = engine;
        if (view == null) return failure(503, "请先打开手机上的 CampusCopilot App");
        if (!allowed(method, path)) return failure(404, "手机不支持这个请求");
        String script = "window.__campusWatchApi ? window.__campusWatchApi(" + JSONObject.quote(method) + ","
            + JSONObject.quote(path) + "," + JSONObject.quote(body == null ? "" : body) + ") : null";
        AtomicReference<String> result = new AtomicReference<>();
        CountDownLatch done = new CountDownLatch(1);
        MAIN.post(() -> {
            WebView current = engine;
            if (current == null) {
                done.countDown();
                return;
            }
            current.evaluateJavascript(script, value -> {
                result.set(value);
                done.countDown();
            });
        });
        try {
            if (!done.await(6, TimeUnit.SECONDS)) return failure(504, "手机 App 没有响应");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return failure(503, "已中断");
        }
        try {
            Object value = result.get() == null ? null : new JSONTokener(result.get()).nextValue();
            if (!(value instanceof String)) return failure(503, "手机 App 还在加载，请稍后再试");
            String text = (String) value;
            int split = text.indexOf('\n');
            return new Reply(Integer.parseInt(text.substring(0, split)), text.substring(split + 1));
        } catch (JSONException | RuntimeException error) {
            return failure(500, "手机返回的数据有误");
        }
    }

    static Reply failure(int status, String message) {
        try {
            return new Reply(status, new JSONObject().put("ok", false).put("error", message).toString());
        } catch (JSONException error) {
            return new Reply(status, "{\"ok\":false}");
        }
    }

    // ---- SSE：手表的 /api/events 长连接 ----

    static boolean listening() {
        return !listeners.isEmpty();
    }

    static void addListener(Socket socket) {
        listeners.add(socket);
    }

    static void push(String event, String data) {
        if (listeners.isEmpty()) return;
        byte[] bytes = ("event: " + event + "\ndata: " + data.replace("\n", "\ndata: ") + "\n\n")
            .getBytes(StandardCharsets.UTF_8);
        writer.execute(() -> {
            for (Socket socket : listeners) {
                try {
                    OutputStream out = socket.getOutputStream();
                    out.write(bytes);
                    out.flush();
                } catch (IOException error) {
                    listeners.remove(socket);
                    closeQuietly(socket);
                }
            }
        });
    }

    static void closeListeners() {
        for (Socket socket : listeners) closeQuietly(socket);
        listeners.clear();
    }

    private static void closeQuietly(Socket socket) {
        try {
            socket.close();
        } catch (IOException ignored) {
            // 已经断开
        }
    }
}
