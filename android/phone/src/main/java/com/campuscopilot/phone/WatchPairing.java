package com.campuscopilot.phone;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** 手机 → 手表：把电脑服务地址 POST 到手表扫码页的 /pair，返回给用户看的结果文字 */
final class WatchPairing {
    private WatchPairing() {}

    static String send(String endpoint, String code, String server) throws IOException, JSONException {
        byte[] body = ("code=" + URLEncoder.encode(code, "UTF-8") + "&url=" + URLEncoder.encode(server, "UTF-8"))
            .getBytes(StandardCharsets.UTF_8);
        HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(5000);
            // 手表要先测试电脑地址（最长约 13 秒）才回复
            connection.setReadTimeout(20000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(body);
            }
            int status = connection.getResponseCode();
            if (status == 404) return "手表 App 版本太旧，请先更新手表 App，或用相机扫码在网页里填写";
            try (InputStream input = status < 400 ? connection.getInputStream() : connection.getErrorStream();
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IOException("empty watch response");
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1 && output.size() < 16384) output.write(buffer, 0, count);
                JSONObject reply = new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
                return reply.optBoolean("ok")
                    ? "手表已连接 " + reply.optString("url") + "，开始同步"
                    : "手表没连上：" + reply.optString("error", "未知错误");
            }
        } finally {
            connection.disconnect();
        }
    }
}
