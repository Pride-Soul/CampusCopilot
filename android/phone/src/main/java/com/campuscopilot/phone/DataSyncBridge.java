package com.campuscopilot.phone;

import android.webkit.JavascriptInterface;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;
import java.util.function.Supplier;
import org.json.JSONException;
import org.json.JSONObject;

final class DataSyncBridge {
    private static final int MAX_BYTES = 6 * 1024 * 1024;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Supplier<String> activeServer;
    private final Consumer<JSONObject> onReply;
    private final Consumer<String> onFinish;

    DataSyncBridge(Supplier<String> activeServer, Consumer<JSONObject> onReply, Consumer<String> onFinish) {
        this.activeServer = activeServer;
        this.onReply = onReply;
        this.onFinish = onFinish;
    }

    @JavascriptInterface public void send(String id, String body) {
        String server = activeServer.get();
        if (server == null || id == null || !id.matches("[0-9a-f-]{36}") || body == null) return;
        worker.execute(() -> {
            JSONObject response;
            try {
                response = exchange(server, body);
            } catch (IOException | JSONException error) {
                response = failure("无法同步，请确认 CampusCopilot 服务已更新并可以访问");
            }
            try {
                response.put("id", id);
                if (server.equals(activeServer.get())) onReply.accept(response);
            } catch (JSONException error) {
                onFinish.accept("同步响应格式异常");
            }
        });
    }

    @JavascriptInterface public void finish(String message) {
        if (message != null && activeServer.get() != null) onFinish.accept(message);
    }

    void close() {
        worker.shutdownNow();
    }

    private static JSONObject failure(String text) {
        try {
            return new JSONObject().put("ok", false).put("error", text);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private static JSONObject exchange(String server, String payload) throws IOException, JSONException {
        byte[] bytes = payload.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_BYTES) return failure("手机数据超出服务器同步容量");
        HttpURLConnection connection = (HttpURLConnection) new URL(server + "/api/phone-sync").openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(10000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
            }
            int status = connection.getResponseCode();
            if (status == 404) return failure("此服务器版本尚不支持手机数据同步");
            if (status == 413) return failure("手机数据超出服务器同步容量");
            if (status >= 300 && status < 400) return failure("同步地址发生跳转，请填写实际服务地址");
            try (InputStream input = status < 400 ? connection.getInputStream() : connection.getErrorStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IOException("empty sync response");
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > MAX_BYTES) return failure("服务器响应超出同步容量");
                    output.write(buffer, 0, count);
                }
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally {
            connection.disconnect();
        }
    }
}
