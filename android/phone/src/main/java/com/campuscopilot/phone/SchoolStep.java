package com.campuscopilot.phone;

import android.net.Uri;
import java.util.Arrays;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

enum SchoolStep {
    PORTAL("portal", "教育教学门户", "jyjx.hzau.edu.cn", "", ""),
    TIMETABLE("timetable", "课表", "byjxyt.hzau.edu.cn", "/kbcx/xskbcx_cxXskbcxIndex.html", "N2151"),
    EXAMS("exams", "考试", "byjxyt.hzau.edu.cn", "/kwgl/kscx_cxXsksxxIndex.html", "N358105"),
    SCORES("scores", "成绩", "jwgl.hzau.edu.cn", "/cjcx/cjcx_cxDgXscj.html", "N305005"),
    HEALTH("health", "健康云", "tygl.hzau.edu.cn", "", ""),
    SPORTS("sports", "体育成绩", "tygl.hzau.edu.cn", "/main.php", "stu_pe_score"),
    RUNNING("running", "环湖跑", "tygl.hzau.edu.cn", "/main.php", "stu_sun_score");

    private static final List<String> SCHOOL_HOSTS = Arrays.asList(
        "jyjx.hzau.edu.cn", "byjxyt.hzau.edu.cn", "jwgl.hzau.edu.cn", "tygl.hzau.edu.cn",
        "cas-paas.hzau.edu.cn", "cas.hzau.edu.cn", "authx-service.hzau.edu.cn"
    );

    private static final List<String> HTTP_HOSTS = Arrays.asList("byjxyt.hzau.edu.cn", "jwgl.hzau.edu.cn");

    final String kind;
    final String label;
    final String host;
    final String path;
    final String pageCode;

    SchoolStep(String kind, String label, String host, String path, String pageCode) {
        this.kind = kind;
        this.label = label;
        this.host = host;
        this.path = path;
        this.pageCode = pageCode;
    }

    String entry() {
        if (this == PORTAL) return "https://jyjx.hzau.edu.cn/";
        if (this == HEALTH) {
            return "https://cas-paas.hzau.edu.cn/cas/login?service=https%3A%2F%2Ftygl.hzau.edu.cn%2F";
        }
        if (this == SPORTS || this == RUNNING) {
            return "https://tygl.hzau.edu.cn/main.php?module=stu&title=" + pageCode;
        }
        String target = Uri.encode(path.substring(1) + "?gnmkdm=" + pageCode + "&layout=default");
        // jwgl / byjxyt 只开放 http，https 会被拒绝连接（ERR_CONNECTION_REFUSED）
        return this == SCORES ? "http://" + host + "/sso/hnyyxyiotlogin?url=" + target
            : "http://" + host + "/swlogin?url=" + target;
    }

    static boolean official(Uri uri) {
        String host = uri.getHost();
        if (host == null || uri.getUserInfo() != null || uri.getPort() != -1) return false;
        return ("https".equals(uri.getScheme()) && SCHOOL_HOSTS.contains(host))
            || ("http".equals(uri.getScheme()) && HTTP_HOSTS.contains(host));
    }

    boolean isResultPage(Uri uri) {
        if (!official(uri) || !host.equals(uri.getHost())) return false;
        if (!path.isEmpty() && !path.equals(uri.getPath())) return false;
        return (this != SPORTS && this != RUNNING) || pageCode.equals(uri.getQueryParameter("title"));
    }

    JSONObject query(int year, int semester) throws JSONException {
        return new JSONObject().put("kind", kind).put("host", host).put("path", path)
            .put("year", year).put("semester", semester);
    }
}
