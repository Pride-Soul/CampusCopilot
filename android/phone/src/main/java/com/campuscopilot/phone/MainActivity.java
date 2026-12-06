package com.campuscopilot.phone;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.net.URI;
import java.util.Objects;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String PREFS = "campuscopilot";
    private static final String SERVER = "server";
    private static final int FILE_PICK = 1;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout body;
    private TextView header;
    private Button action;
    private WebView board;
    private WebView schoolPage;
    private SchoolSync sync;
    private Uri server;
    private ValueCallback<Uri[]> fileChooser;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(47, 67, 56));

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(16), 0, dp(8), 0);
        header = new TextView(this);
        header.setTextSize(18);
        toolbar.addView(header, new LinearLayout.LayoutParams(0, -2, 1));
        action = new Button(this);
        toolbar.addView(action);
        root.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
        body = new FrameLayout(this);
        root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);

        board = newWebView();
        board.getSettings().setUserAgentString(board.getSettings().getUserAgentString() + " CampusCopilotPhone/1");
        board.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if ("campuscopilot".equals(url.getScheme()) && "hzau-sync".equals(url.getHost())) {
                    if (request.hasGesture() && sameOrigin(server, Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) {
                        startSync(url);
                    }
                    return true;
                }
                if (sameOrigin(server, url)) return false;
                if (request.hasGesture() && ("http".equals(url.getScheme()) || "https".equals(url.getScheme()))) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (ActivityNotFoundException ignored) {
                        new AlertDialog.Builder(MainActivity.this).setMessage("设备没有可打开此链接的浏览器")
                            .setPositiveButton("关闭", null).show();
                    }
                }
                return true;
            }
        });
        board.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams parameters) {
                if (fileChooser != null) fileChooser.onReceiveValue(null);
                fileChooser = callback;
                try {
                    startActivityForResult(parameters.createIntent(), FILE_PICK);
                    return true;
                } catch (ActivityNotFoundException ignored) {
                    fileChooser = null;
                    return false;
                }
            }
        });
        body.addView(board, new FrameLayout.LayoutParams(-1, -1));
        showBoardButton();
        String previousUrl = getSharedPreferences(PREFS, MODE_PRIVATE).getString(SERVER, "");
        if (validServer(previousUrl)) connect(previousUrl);
        else editServer();
    }

    private WebView newWebView() {
        WebView view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        return view;
    }

    private static int port(Uri uri) {
        if (uri.getPort() != -1) return uri.getPort();
        return "https".equals(uri.getScheme()) ? 443 : 80;
    }

    private static boolean sameOrigin(Uri a, Uri b) {
        return a != null && Objects.equals(a.getScheme(), b.getScheme()) &&
            Objects.equals(a.getHost(), b.getHost()) && b.getUserInfo() == null && port(a) == port(b);
    }

    private static boolean validServer(String url) {
        try {
            URI parsed = URI.create(url);
            return ("http".equals(parsed.getScheme()) || "https".equals(parsed.getScheme())) &&
                parsed.getHost() != null && parsed.getUserInfo() == null &&
                parsed.getPort() <= 65535 && parsed.getPort() != 0;
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    private void editServer() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("http://192.168.1.10:5173");
        if (server != null) input.setText(server.toString());
        FrameLayout field = new FrameLayout(this);
        field.setPadding(dp(20), 0, dp(20), 0);
        field.addView(input);
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("连接 CampusCopilot")
            .setMessage("输入你自己的 CampusCopilot 网页地址。局域网连接请让手机与电脑使用同一网络。")
            .setView(field).setPositiveButton("连接", null).setNegativeButton("取消", null).create();
        dialog.setOnShowListener(event -> dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
            String url = input.getText().toString().trim();
            if (!validServer(url)) {
                input.setError("请输入完整的 http:// 或 https:// 地址");
                return;
            }
            connect(url);
            dialog.dismiss();
        }));
        dialog.show();
    }

    private void connect(String url) {
        server = Uri.parse(url).buildUpon().clearQuery().fragment(null).build();
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(SERVER, server.toString()).apply();
        board.loadUrl(server.buildUpon().appendQueryParameter("view", "mobile").build().toString());
    }

    private void showBoardButton() {
        header.setText("CampusCopilot");
        action.setText("更换连接");
        action.setOnClickListener(view -> editServer());
    }

    private void startSync(Uri request) {
        if (sync != null) return;
        String token = request.getQueryParameter("token");
        String year = request.getQueryParameter("year");
        String semester = request.getQueryParameter("semester");
        if (token == null || !token.matches("[0-9-]{7,48}") || year == null || !year.matches("20[0-9]{2}") ||
            semester == null || !semester.matches("[12]")) return;
        board.evaluateJavascript(
            "document.querySelector('[data-hzau-sync]')?.getAttribute('data-hzau-sync') === " + JSONObject.quote(token),
            result -> {
                if ("true".equals(result) && sync == null && !isFinishing()) {
                    openSchool(token, Integer.parseInt(year), Integer.parseInt(semester));
                }
            }
        );
    }

    private void openSchool(String token, int year, int semester) {
        schoolPage = newWebView();
        try {
            sync = new SchoolSync(schoolPage, handler, year, semester, header::setText, message -> {
                hideSchool();
                postSync(token, message);
            });
        } catch (java.io.IOException error) {
            hideSchool();
            new AlertDialog.Builder(this).setMessage("学校同步组件无法加载").setPositiveButton("关闭", null).show();
            return;
        }
        postSync(token, status("started"));
        board.setVisibility(View.INVISIBLE);
        body.addView(schoolPage, new FrameLayout.LayoutParams(-1, -1));
        action.setText("取消同步");
        action.setOnClickListener(view -> sync.cancel());
        sync.start();
    }

    private static JSONObject status(String type) {
        try {
            return new JSONObject().put("type", type);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private void postSync(String token, JSONObject message) {
        if (!sameOrigin(server, Uri.parse(board.getUrl() == null ? "" : board.getUrl()))) return;
        try {
            message.put("source", "campuscopilot-hzau").put("token", token);
            board.evaluateJavascript("if (document.querySelector('[data-hzau-sync]')?.getAttribute('data-hzau-sync') === "
                + JSONObject.quote(token) + ") window.postMessage(JSON.parse(" + JSONObject.quote(message.toString())
                + "), location.origin)", null);
        } catch (JSONException error) {
            throw new IllegalStateException(error);
        }
    }

    private void hideSchool() {
        if (sync != null) sync.close();
        sync = null;
        if (schoolPage != null) {
            body.removeView(schoolPage);
            schoolPage.stopLoading();
            schoolPage.destroy();
            schoolPage = null;
        }
        board.setVisibility(View.VISIBLE);
        showBoardButton();
    }

    @Override public void onBackPressed() {
        if (sync != null) sync.cancel();
        else if (board.canGoBack()) board.goBack();
        else super.onBackPressed();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_PICK && fileChooser != null) {
            fileChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileChooser = null;
        }
    }

    @Override protected void onDestroy() {
        hideSchool();
        body.removeView(board);
        board.destroy();
        super.onDestroy();
    }

    private int dp(int amount) {
        return Math.round(amount * getResources().getDisplayMetrics().density);
    }
}
