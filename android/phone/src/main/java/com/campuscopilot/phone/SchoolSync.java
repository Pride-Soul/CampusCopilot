package com.campuscopilot.phone;

import android.net.Uri;
import android.os.Handler;
import android.os.SystemClock;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class SchoolSync {
    private static final long STEP_TIMEOUT = 8 * 60 * 1000L;
    private final WebView page;
    private final Handler handler;
    private final int year;
    private final int semester;
    private final Consumer<String> progress;
    private final Consumer<JSONObject> complete;
    private final JSONArray results = new JSONArray();
    private final JSONArray errors = new JSONArray();
    private final SchoolStep[] steps = SchoolStep.values();
    private final String readers;
    private final Runnable poll = this::poll;
    private int index;
    private int revision;
    private long deadline;
    private String resultKey;
    private boolean closed;

    SchoolSync(WebView page, Handler handler, int year, int semester,
               Consumer<String> progress, Consumer<JSONObject> complete) throws IOException {
        this.page = page;
        this.handler = handler;
        this.year = year;
        this.semester = semester;
        this.progress = progress;
        this.complete = complete;
        this.readers = readAsset("readers.js") + "\n" + readAsset("school-page.js");
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || SchoolStep.official(request.getUrl())) return false;
                return true;
            }

            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (!SchoolStep.official(Uri.parse(url))) {
                    view.stopLoading();
                    return;
                }
                revision++;
                schedule();
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && ownsPage(request.getUrl())) {
                    advance("页面连接失败，请检查网络", false);
                }
            }

            @Override public void onPageFinished(WebView view, String url) {
                schedule();
            }
        });
        CookieManager.getInstance().setAcceptThirdPartyCookies(page, true);
    }

    private String readAsset(String name) throws IOException {
        try (InputStream stream = page.getContext().getAssets().open(name);
             InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
            StringBuilder text = new StringBuilder();
            char[] buffer = new char[4096];
            int count;
            while ((count = reader.read(buffer)) != -1) text.append(buffer, 0, count);
            return text.toString();
        }
    }

    void start() {
        loadStep();
    }

    void cancel() {
        finish(true);
    }

    void close() {
        closed = true;
        handler.removeCallbacks(poll);
    }

    private void loadStep() {
        if (index >= steps.length) {
            finish(false);
            return;
        }
        SchoolStep step = steps[index];
        revision++;
        resultKey = JSONObject.quote("__campusPhone_" + UUID.randomUUID());
        deadline = SystemClock.elapsedRealtime() + STEP_TIMEOUT;
        progress.accept("华农 · " + step.label + "（" + (index + 1) + "/" + steps.length + "）");
        page.loadUrl(step.entry());
        schedule();
    }

    private boolean ownsPage(Uri uri) {
        if (closed || index >= steps.length || !SchoolStep.official(uri)) return false;
        return uri.toString().equals(page.getUrl());
    }

    private void schedule() {
        handler.removeCallbacks(poll);
        if (!closed) handler.postDelayed(poll, 500);
    }

    private void poll() {
        if (closed || index >= steps.length) return;
        if (SystemClock.elapsedRealtime() >= deadline) {
            advance("学校页面等待超时", false);
            return;
        }
        SchoolStep step = steps[index];
        String url = page.getUrl();
        if (url == null || !step.isResultPage(Uri.parse(url))) {
            schedule();
            return;
        }
        int observedRevision = revision;
        try {
            String script = "(() => { const key = " + resultKey + ";\n"
                + "if (document.readyState === 'loading') return null;\n"
                + "if (Object.hasOwn(window, key)) return window[key];\n"
                + "window[key] = null;\n" + readers + "\n"
                + "readSchoolPage(" + step.query(year, semester) + ").then(result => window[key] = result)"
                + ".catch(() => window[key] = {error:'学校页面读取失败'}); return null; })()";
            page.evaluateJavascript(script, raw -> {
                if (closed || observedRevision != revision) return;
                if (raw == null || raw.equals("null")) {
                    schedule();
                    return;
                }
                try {
                    JSONObject data = new JSONObject(raw);
                    String error = data.optString("error");
                    if (error.isEmpty() && data.has("studentId")) results.put(data.put("kind", step.kind));
                    advance(error, data.optBoolean("stop"));
                } catch (JSONException error) {
                    advance("学校返回的数据无法识别", false);
                }
            });
        } catch (JSONException error) {
            advance("同步参数无效", false);
        }
    }

    private void advance(String error, boolean stop) {
        if (closed || index >= steps.length) return;
        SchoolStep step = steps[index];
        if (!error.isEmpty()) errors.put(step.label + "：" + error);
        if (stop || (!error.isEmpty() && (step == SchoolStep.PORTAL || step == SchoolStep.HEALTH))) {
            index = index < SchoolStep.HEALTH.ordinal() ? SchoolStep.HEALTH.ordinal() : steps.length;
        } else {
            index++;
        }
        loadStep();
    }

    private void finish(boolean cancelled) {
        if (closed) return;
        close();
        try {
            complete.accept(new JSONObject()
                .put("type", cancelled ? "cancelled" : "complete")
                .put("results", cancelled ? new JSONArray() : results)
                .put("errors", errors));
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }
}
