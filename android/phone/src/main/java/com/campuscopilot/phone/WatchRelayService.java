package com.campuscopilot.phone;

import android.util.Log;
import com.google.android.gms.common.api.GoogleApiClient;
import com.google.android.gms.wearable.MessageEvent;
import com.google.android.gms.wearable.Wearable;
import com.google.android.gms.wearable.WearableListenerService;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import java.util.zip.GZIPOutputStream;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 手表经系统蓝牙配对发来的请求：手机连着电脑时转给电脑服务，否则直接用手机上的数据回答。
 * 手机 App 没打开时系统也会拉起本服务。只有同包名、同签名的手表 App 能发到这里。
 * 用旧版 GoogleApiClient 接口：标准版和国行版 Google 通信库都支持。
 */
@SuppressWarnings("deprecation")
public final class WatchRelayService extends WearableListenerService {
    private static final String TAG = "CampusWearRelay";
    private static final String REQUEST = "/campuscopilot/request";
    private static final String REPLY = "/campuscopilot/reply";
    /** Wear 消息上限约 100 KB */
    private static final int MAX_REPLY = 95 * 1024;
    private static final int MAX_BODY = 2 * 1024 * 1024;

    @Override public void onMessageReceived(MessageEvent event) {
        if (!REQUEST.equals(event.getPath())) return;
        try {
            JSONObject request = new JSONObject(new String(event.getData(), StandardCharsets.UTF_8));
            String id = request.getString("id");
            JSONObject reply;
            try {
                reply = forward(request);
            } catch (IOException error) {
                Log.w(TAG, "Cannot reach server", error);
                reply = failure("手机连不上电脑服务");
            }
            byte[] bytes = gzip(reply.put("id", id));
            if (bytes.length > MAX_REPLY) bytes = gzip(failure("数据太大，蓝牙传不过去").put("id", id));
            send(event.getSourceNodeId(), bytes);
        } catch (JSONException | IOException error) {
            Log.w(TAG, "Invalid watch request", error);
        }
    }

    /** 只放行手表用到的几个接口 */
    private static boolean allowed(String method, String path) {
        if ("GET".equals(method)) return path.matches("/api/(health|state|plugins)");
        return "POST".equals(method) && path.matches("/api/plugins/[A-Za-z0-9_.%+-]+/actions/[A-Za-z0-9_.%+-]+");
    }

    private JSONObject forward(JSONObject request) throws IOException, JSONException {
        String method = request.getString("method");
        String path = request.getString("path");
        if (!allowed(method, path)) return failure("手机不支持这个请求");
        // 手机没连电脑实时同步：直接用手机上的数据回答手表
        String server = getSharedPreferences("campuscopilot", MODE_PRIVATE).getString(MainActivity.LIVE, "");
        if (server == null || server.isEmpty()) {
            PhoneApi.Reply local = PhoneApi.call(method, path, request.optString("body"));
            if (local.status < 200 || local.status >= 300) {
                String error = "手机处理失败";
                try {
                    error = new JSONObject(local.body).optString("error", error);
                } catch (JSONException ignored) {
                    // 保留默认说明
                }
                return failure(error);
            }
            return new JSONObject().put("ok", true).put("body", "POST".equals(method) ? "" : local.body);
        }
        HttpURLConnection connection = (HttpURLConnection) new URL(server + path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(6000);
            connection.setRequestMethod(method);
            if ("POST".equals(method)) {
                byte[] body = request.optString("body").getBytes(StandardCharsets.UTF_8);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(body);
                }
            }
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) return failure("电脑服务返回 " + status);
            try (InputStream input = connection.getInputStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MAX_BODY) return failure("数据太大，蓝牙传不过去");
                    output.write(buffer, 0, count);
                }
                // 手表不需要返回内容的写请求，不占蓝牙带宽
                String body = "POST".equals(method) ? "" : new String(output.toByteArray(), StandardCharsets.UTF_8);
                return new JSONObject().put("ok", true).put("body", body);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static JSONObject failure(String message) throws JSONException {
        return new JSONObject().put("ok", false).put("error", message);
    }

    private static byte[] gzip(JSONObject json) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (GZIPOutputStream output = new GZIPOutputStream(bytes)) {
            output.write(json.toString().getBytes(StandardCharsets.UTF_8));
        }
        return bytes.toByteArray();
    }

    private void send(String node, byte[] bytes) {
        GoogleApiClient client = new GoogleApiClient.Builder(this).addApi(Wearable.API).build();
        try {
            if (!client.blockingConnect(10, TimeUnit.SECONDS).isSuccess()) {
                Log.w(TAG, "Cannot connect to wearable service");
                return;
            }
            if (!Wearable.MessageApi.sendMessage(client, node, REPLY, bytes).await(10, TimeUnit.SECONDS)
                    .getStatus().isSuccess()) {
                Log.w(TAG, "Cannot send reply to watch");
            }
        } finally {
            client.disconnect();
        }
    }
}
