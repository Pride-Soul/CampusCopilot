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
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.MimeTypeMap;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.google.zxing.client.android.Intents;
import com.journeyapps.barcodescanner.ScanOptions;
import java.net.URI;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.Objects;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String PREFS = "campuscopilot";
    private static final String SERVER = "server";
    static final String LIVE = "live";
    private static final String WATCH_TOKEN = "watch_token";
    private LocalApiServer localApi;
    private static final int FILE_PICK = 1;
    private static final int SCAN = 2;
    private static final Uri APP_ORIGIN = Uri.parse("https://appassets.androidplatform.net");
    private static final String APP_URL = APP_ORIGIN + "/index.html?view=mobile";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout body;
    private LinearLayout toolbar;
    private TextView header;
    private Button action;
    private WebView board;
    private WebView schoolPage;
    private SchoolSync sync;
    private volatile String server;
    private volatile String activeSyncServer;
    private AlertDialog dataSyncDialog;
    private DataSyncBridge dataBridge;
    private final Runnable syncTimeout = () -> {
        board.evaluateJavascript("window.dispatchEvent(new Event('campuscopilot-sync-timeout'))", null);
        finishDataSync("同步超时，请重试");
    };
    private ValueCallback<Uri[]> fileChooser;
    private static final int SURFACE = Color.rgb(0xF5, 0xFA, 0xF6);
    private static final int NAV_SURFACE = Color.rgb(0xE9, 0xEF, 0xEB);
    private static final int ON_SURFACE = Color.rgb(0x17, 0x1D, 0x1A);
    private static final int PRIMARY = Color.rgb(0x24, 0x62, 0x4F);

    /** 网页「账号与设置」里的「数据同步」按钮走这里打开原生的服务地址对话框 */
    public static final class ShellBridge {
        private final MainActivity activity;

        ShellBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface public void openDataSync() {
            activity.runOnUiThread(() -> {
                if (activity.idle()) activity.editServer();
            });
        }

        @JavascriptInterface public void scanDataSync() {
            activity.runOnUiThread(() -> {
                if (activity.idle()) activity.scanServer();
            });
        }

        /** 手表直连手机：有手表在监听变化推送 */
        @JavascriptInterface public boolean watchListening() {
            return PhoneApi.listening();
        }

        @JavascriptInterface public void watchEvent(String event, String data) {
            if (event != null && data != null && event.matches("[a-z]+")) PhoneApi.push(event, data);
        }

        /** 网页告诉原生层：正在实时同步的电脑地址（空 = 用本机数据），蓝牙中转据此决定转给谁 */
        @JavascriptInterface public void liveChanged(String server) {
            String clean = server == null || server.isEmpty() ? "" : cleanServer(server);
            PhoneApi.setLive(clean == null ? "" : clean);
            activity.getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(LIVE, clean == null ? "" : clean).apply();
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        // 系统栏与网页同色：状态栏接页面底色，导航栏接底部导航栏（m3-theme.css 的 surface / surface-container）
        getWindow().setStatusBarColor(SURFACE);
        getWindow().setNavigationBarColor(NAV_SURFACE);
        getWindow().getDecorView().setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(SURFACE);
        // 原生标题栏只在学校同步时出现（显示进度和「取消同步」），平时整屏交给网页
        toolbar = new LinearLayout(this);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setPadding(dp(20), dp(8), dp(12), dp(8));
        toolbar.setBackgroundColor(SURFACE);
        header = new TextView(this);
        header.setTextSize(16);
        header.setTextColor(ON_SURFACE);
        header.setSingleLine(true);
        toolbar.addView(header, new LinearLayout.LayoutParams(0, -2, 1));
        action = new Button(this, null, android.R.attr.borderlessButtonStyle);
        action.setTextColor(PRIMARY);
        action.setAllCaps(false);
        toolbar.addView(action);
        root.addView(toolbar, new LinearLayout.LayoutParams(-1, -2));
        body = new FrameLayout(this);
        root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);

        board = newWebView();
        // 实时同步时，App 页面（https）要直接访问电脑上的 http 服务
        board.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        board.getSettings().setUserAgentString(board.getSettings().getUserAgentString() + " CampusCopilotPhone/1");
        board.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                // 外部请求只放行内置 AI 接口和已连接的电脑服务（实时同步），其余仍然拦下
                if (!request.isForMainFrame() && allowedRemote(url)) return null;
                return packagedAsset(url);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if ("campuscopilot".equals(url.getScheme()) && "hzau-sync".equals(url.getHost())) {
                    if (request.hasGesture() && sameOrigin(APP_ORIGIN, Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) {
                        startSync(url);
                    }
                    return true;
                }
                if (sameOrigin(APP_ORIGIN, url)) return false;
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
        dataBridge = new DataSyncBridge(() -> activeSyncServer,
            message -> runOnUiThread(() -> dispatch("campuscopilot-sync-result", message.toString())),
            message -> runOnUiThread(() -> finishDataSync(message)));
        board.addJavascriptInterface(dataBridge, "CampusPhoneSync");
        board.addJavascriptInterface(new ShellBridge(this), "CampusPhoneShell");
        body.addView(board, new FrameLayout.LayoutParams(-1, -1));
        showBoardButton();
        server = cleanServer(getSharedPreferences(PREFS, MODE_PRIVATE).getString(SERVER, ""));
        PhoneApi.setLive(getSharedPreferences(PREFS, MODE_PRIVATE).getString(LIVE, ""));
        PhoneApi.attach(board);
        localApi = new LocalApiServer(watchToken());
        localApi.start();
        board.loadUrl(APP_URL);
    }

    private boolean allowedRemote(Uri url) {
        String connected = server;
        if (connected != null && sameOrigin(Uri.parse(connected), url)) return true;
        return !BuildConfig.AI_BASE_URL.isEmpty() && "https".equals(url.getScheme())
            && sameOrigin(Uri.parse(BuildConfig.AI_BASE_URL), url);
    }

    private WebResourceResponse packagedAsset(Uri url) {
        if (sameOrigin(APP_ORIGIN, url)) {
            String path = url.getPath();
            if (path != null && path.matches("/[a-zA-Z0-9_./-]+") && !path.contains("..")) {
                int dot = path.lastIndexOf('.');
                String suffix = dot < 0 ? "" : path.substring(dot + 1);
                String mime = "js".equals(suffix) ? "text/javascript"
                    : MimeTypeMap.getSingleton().getMimeTypeFromExtension(suffix);
                try {
                    WebResourceResponse asset = new WebResourceResponse(mime, "utf-8", getAssets().open("web" + path));
                    if ("html".equals(suffix)) {
                        asset.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                            "frame-src 'none'; object-src 'none'; base-uri 'self'"));
                    }
                    return asset;
                } catch (IOException ignored) {
                    // Unknown asset paths fall through to the local 404.
                }
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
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

    private static String cleanServer(String url) {
        try {
            URI parsed = URI.create(url);
            if ((!"http".equals(parsed.getScheme()) && !"https".equals(parsed.getScheme())) ||
                parsed.getHost() == null || parsed.getUserInfo() != null ||
                parsed.getPort() > 65535 || parsed.getPort() == 0) return null;
            int port = parsed.getPort();
            if ("https".equals(parsed.getScheme()) && port == 443 ||
                "http".equals(parsed.getScheme()) && port == 80) port = -1;
            return new URI(parsed.getScheme(), null, parsed.getHost(), port, null, null, null).toString();
        } catch (IllegalArgumentException | java.net.URISyntaxException error) {
            return null;
        }
    }

    private void editServer() {
        EditText input = new EditText(this);
        input.setSingleLine(true);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("http://192.168.1.10:5173");
        if (server != null) input.setText(server);
        FrameLayout field = new FrameLayout(this);
        field.setPadding(dp(20), 0, dp(20), 0);
        field.addView(input);
        AlertDialog dialog = new AlertDialog.Builder(this)
            .setTitle("同步数据")
            .setMessage("填入你的 CampusCopilot 服务地址。Wear OS 连接同一服务即可交换插件数据。")
            .setView(field).setPositiveButton("同步", null).setNeutralButton("扫码", null)
            .setNegativeButton("取消", null).create();
        dialog.setOnShowListener(event -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(button -> {
                String address = cleanServer(input.getText().toString().trim());
                if (address == null) {
                    input.setError("请输入完整的 http:// 或 https:// 地址");
                    return;
                }
                dialog.dismiss();
                startDataSync(address);
            });
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(button -> {
                dialog.dismiss();
                scanServer();
            });
        });
        dialog.show();
    }

    private boolean idle() {
        return !isFinishing() && !isDestroyed() && sync == null && dataSyncDialog == null &&
            sameOrigin(APP_ORIGIN, Uri.parse(board.getUrl() == null ? "" : board.getUrl()));
    }

    /** 扫电脑端「手机扫码」弹窗里的二维码，取出服务地址后直接同步 */
    private void scanServer() {
        Intent intent = new ScanOptions()
            .setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt("扫描电脑端「手机扫码」或手表上的二维码")
            .setBeepEnabled(false)
            .setOrientationLocked(false)
            .createScanIntent(this);
        try {
            startActivityForResult(intent, SCAN);
        } catch (ActivityNotFoundException ignored) {
            new AlertDialog.Builder(this).setMessage("无法打开扫码").setPositiveButton("关闭", null).show();
        }
    }

    /** 手表「手机扫码连接」页的二维码：http://手表局域网IP:端口/setup?code=四位数字 */
    private static boolean isWatchLink(Uri uri) {
        String host = uri.getHost();
        String code = uri.getQueryParameter("code");
        return "http".equals(uri.getScheme()) && "/setup".equals(uri.getPath()) && uri.getPort() > 0 &&
            host != null && host.matches("(10|172|192)\\.[0-9.]+") && code != null && code.matches("[0-9]{4}");
    }

    /**
     * 手机连着电脑（实时同步）时，把电脑地址发给手表，手表直连电脑；
     * 否则把手机自己的地址发过去，手表直接用手机上的数据。
     */
    private void pairWatch(Uri link) {
        String connected = PhoneApi.live();
        if (!connected.isEmpty()) {
            sendToWatch(link, connected, "手表会直接连电脑 " + connected);
            return;
        }
        String ip = LocalApiServer.lanAddress();
        if (ip == null) {
            new AlertDialog.Builder(this).setMessage("手机没连 Wi-Fi。请让手机和手表连同一个 Wi-Fi（或手表连手机热点）后再扫。")
                .setPositiveButton("确定", null).show();
            return;
        }
        sendToWatch(link, "http://" + ip + ":" + LocalApiServer.PORT + "/w/" + watchToken(),
            "手表会直接连这台手机，使用手机上的数据");
    }

    /** 手表连手机用的密钥：第一次用时生成，之后不变（已配对的手表不用重配） */
    private String watchToken() {
        android.content.SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String token = prefs.getString(WATCH_TOKEN, null);
        if (token != null && token.matches("[0-9a-f]{32}")) return token;
        byte[] bytes = new byte[16];
        new java.security.SecureRandom().nextBytes(bytes);
        StringBuilder hex = new StringBuilder();
        for (byte b : bytes) hex.append(String.format(java.util.Locale.ROOT, "%02x", b));
        token = hex.toString();
        prefs.edit().putString(WATCH_TOKEN, token).apply();
        return token;
    }

    private void sendToWatch(Uri link, String address, String hint) {
        AlertDialog progress = new AlertDialog.Builder(this).setMessage("正在连接手表…\n" + hint)
            .setCancelable(false).show();
        String endpoint = "http://" + link.getHost() + ":" + link.getPort() + "/pair";
        String code = link.getQueryParameter("code");
        new Thread(() -> {
            String message;
            try {
                message = WatchPairing.send(endpoint, code, address);
            } catch (java.io.IOException | JSONException error) {
                message = "连不上手表，请确认手机和手表在同一个 Wi-Fi，且手表停留在扫码页";
            }
            String result = message;
            runOnUiThread(() -> {
                progress.dismiss();
                if (!isFinishing() && !isDestroyed()) {
                    new AlertDialog.Builder(this).setMessage(result).setPositiveButton("确定", null).show();
                }
            });
        }).start();
    }

    private void startDataSync(String address) {
        server = address;
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(SERVER, address).apply();
        activeSyncServer = address;
        dataSyncDialog = new AlertDialog.Builder(this).setMessage("正在连接 " + address + "…").setCancelable(false).show();
        handler.postDelayed(syncTimeout, 30000);
        dispatch("campuscopilot-sync-request", JSONObject.quote(address));
    }

    private void dispatch(String event, String json) {
        if (isFinishing() || isDestroyed() || !sameOrigin(APP_ORIGIN, Uri.parse(board.getUrl() == null ? "" : board.getUrl()))) return;
        board.evaluateJavascript("window.dispatchEvent(new CustomEvent(" + JSONObject.quote(event)
            + ",{detail:JSON.parse(" + JSONObject.quote(json) + ")}))", null);
    }

    private void finishDataSync(String message) {
        if (dataSyncDialog == null) return;
        activeSyncServer = null;
        handler.removeCallbacks(syncTimeout);
        dataSyncDialog.dismiss();
        dataSyncDialog = null;
        if (!isFinishing() && !isDestroyed()) {
            new AlertDialog.Builder(this).setMessage(message).setPositiveButton("确定", null).show();
        }
    }

    private void showBoardButton() {
        toolbar.setVisibility(View.GONE);
        action.setOnClickListener(null);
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
        header.setText("正在连接学校系统…");
        action.setText("取消同步");
        toolbar.setVisibility(View.VISIBLE);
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
        if (!sameOrigin(APP_ORIGIN, Uri.parse(board.getUrl() == null ? "" : board.getUrl()))) return;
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
        if (requestCode == SCAN) {
            String contents = resultCode == RESULT_OK && data != null ? data.getStringExtra(Intents.Scan.RESULT) : null;
            if (contents == null) return;
            Uri scanned = Uri.parse(contents.trim());
            if (isWatchLink(scanned)) {
                if (idle()) pairWatch(scanned);
                return;
            }
            String address = cleanServer(contents.trim());
            if (address == null) {
                new AlertDialog.Builder(this).setMessage("这不是 CampusCopilot 的连接二维码，请扫电脑端「手机扫码」或手表上的二维码")
                    .setPositiveButton("确定", null).show();
            } else if (idle()) {
                startDataSync(address);
            }
            return;
        }
        if (requestCode == FILE_PICK && fileChooser != null) {
            fileChooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileChooser = null;
        }
    }

    @Override protected void onDestroy() {
        activeSyncServer = null;
        handler.removeCallbacks(syncTimeout);
        if (dataSyncDialog != null) dataSyncDialog.dismiss();
        dataBridge.close();
        PhoneApi.detach(board);
        if (localApi != null) localApi.stop();
        hideSchool();
        body.removeView(board);
        board.destroy();
        super.onDestroy();
    }

    private int dp(int amount) {
        return Math.round(amount * getResources().getDisplayMetrics().density);
    }
}
