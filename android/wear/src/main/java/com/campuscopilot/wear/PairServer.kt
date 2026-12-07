package com.campuscopilot.wear

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.net.URLDecoder
import kotlin.random.Random

/**
 * 扫码连接：手表在本机 :8080 开一个极简 HTTP 服务。
 * 二维码内容是 http://手表IP:8080/setup?code=1234。
 * - CampusCopilot 手机 App 扫码后直接 POST /pair（code + url），自动把手机已连的电脑地址发过来，返回 JSON；
 * - 用相机/浏览器扫码则打开 /setup 网页手动填写。
 * 手表收到后先测 /api/health，成功才保存并重连。
 */
class PairServer(
    private val currentUrl: () -> String,
    /** 测试并保存地址；返回 null 表示成功，否则是中文错误。在 IO 线程调用。 */
    private val apply: (String) -> String?,
) {
    sealed interface Status {
        data object Waiting : Status
        data object Working : Status
        data class Done(val url: String) : Status
        data class Failed(val message: String) : Status
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var server: ServerSocket? = null

    val code: String = Random.nextInt(1000, 10000).toString()

    private val _status = MutableStateFlow<Status>(Status.Waiting)
    val status: StateFlow<Status> = _status.asStateFlow()

    /** 启动服务，返回二维码网址；拿不到局域网 IP 或端口被占用时返回 null。 */
    fun start(): String? {
        val ip = localIp() ?: return null
        val socket = runCatching { ServerSocket(PORT) }
            .recoverCatching { ServerSocket(PORT + 1) }
            .getOrNull() ?: return null
        server = socket
        scope.launch {
            while (!socket.isClosed) {
                val client = runCatching { socket.accept() }.getOrNull() ?: break
                launch { runCatching { serve(client) } }
            }
        }
        return "http://$ip:${socket.localPort}/setup?code=$code"
    }

    fun stop() {
        runCatching { server?.close() }
        server = null
        scope.cancel()
    }

    private fun serve(socket: Socket) {
        socket.use { s ->
            s.soTimeout = 10_000
            val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
            val requestLine = try {
                reader.readLine()
            } catch (_: SocketTimeoutException) {
                null
            } ?: return
            val parts = requestLine.split(' ')
            if (parts.size < 2) return
            val method = parts[0]
            val target = parts[1]

            var length = 0
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                val name = line.substringBefore(':').trim()
                if (name.equals("Content-Length", ignoreCase = true)) {
                    length = line.substringAfter(':').trim().toIntOrNull() ?: 0
                }
            }
            val body = if (method == "POST" && length in 1..8192) {
                val buffer = CharArray(length)
                var read = 0
                while (read < length) {
                    val n = reader.read(buffer, read, length - read)
                    if (n < 0) break
                    read += n
                }
                String(buffer, 0, read)
            } else {
                ""
            }

            val path = target.substringBefore('?')
            val query = parseForm(target.substringAfter('?', ""))
            val out = s.getOutputStream()
            when {
                path == "/pair" && method == "POST" -> {
                    val form = parseForm(body)
                    if (form["code"] != code) {
                        respondJson(out, 403, false, "验证码不对，请重新扫描手表上的二维码")
                        return
                    }
                    _status.value = Status.Working
                    val error = apply(form["url"].orEmpty().trim())
                    if (error == null) {
                        _status.value = Status.Done(currentUrl())
                        respondJson(out, 200, true, currentUrl())
                    } else {
                        _status.value = Status.Failed(error)
                        respondJson(out, 200, false, error)
                    }
                }
                path == "/setup" && method == "GET" -> {
                    if (query["code"] != code) {
                        respond(out, 403, page("验证码不对", "<p>请重新扫描手表上的二维码。</p>"))
                    } else {
                        respond(out, 200, formPage(null))
                    }
                }
                path == "/setup" && method == "POST" -> {
                    val form = parseForm(body)
                    if (form["code"] != code) {
                        respond(out, 403, page("验证码不对", "<p>请重新扫描手表上的二维码。</p>"))
                        return
                    }
                    val input = form["url"].orEmpty().trim()
                    _status.value = Status.Working
                    val error = apply(input)
                    if (error == null) {
                        _status.value = Status.Done(currentUrl())
                        respond(
                            out,
                            200,
                            page(
                                "✓ 已连接",
                                "<p>手表已连上 <b>${esc(currentUrl())}</b>，开始同步。</p>" +
                                    "<p class=dim>可以关掉这个页面了。</p>",
                            ),
                        )
                    } else {
                        _status.value = Status.Failed(error)
                        respond(out, 200, formPage(error, input))
                    }
                }
                else -> respond(out, 404, page("找不到页面", ""))
            }
        }
    }

    private fun formPage(error: String?, value: String = currentUrl()): String {
        val hint = guessPrefix()
        val err = error?.let { "<p class=err>${esc(it)}</p>" }.orEmpty()
        return page(
            "连接电脑",
            """
            <p class=dim>手机、手表、电脑连同一个热点。<br>填电脑上 CampusCopilot 的地址（网页端口 5173 或后端端口）。</p>
            $err
            <form method=post action="/setup">
              <input type=hidden name=code value="$code">
              <input name=url value="${esc(value)}" placeholder="${esc(hint)}"
                inputmode=url autocapitalize=off autocorrect=off spellcheck=false>
              <button type=submit>测试并保存</button>
            </form>
            <p class=dim>用 CampusCopilot 手机 App 扫这个二维码可以自动填好。</p>
            """.trimIndent(),
        )
    }

    private fun guessPrefix(): String {
        val ip = localIp() ?: return WatchClient.DEFAULT_URL
        return "http://${ip.substringBeforeLast('.')}.x:3001"
    }

    private fun page(title: String, content: String): String = """
        <!doctype html><html lang=zh-CN><head><meta charset=utf-8>
        <meta name=viewport content="width=device-width,initial-scale=1">
        <title>Campus Copilot 手表</title>
        <style>
          body{margin:0;min-height:100vh;background:#000;color:#fff;
            font:16px/1.5 -apple-system,system-ui,sans-serif;display:flex;justify-content:center}
          main{width:100%;max-width:420px;padding:40px 24px}
          h1{font-size:24px;margin:0 0 8px}
          .dim{color:#b8c4bf;font-size:14px}.err{color:#ffb74d}
          input{box-sizing:border-box;width:100%;padding:14px;border-radius:14px;border:1px solid #2a332f;
            background:#171b19;color:#fff;font-size:17px;margin:12px 0}
          button{width:100%;padding:14px;border:0;border-radius:999px;background:#7ddbb5;
            color:#00382a;font-size:17px;font-weight:600}
          b{color:#7ddbb5;word-break:break-all}
        </style></head><body><main><h1>${esc(title)}</h1>$content</main></body></html>
    """.trimIndent()

    /** /pair 的 JSON 结果：ok=true 时 message 是保存的地址，否则是中文错误 */
    private fun respondJson(out: OutputStream, code: Int, ok: Boolean, message: String) {
        val json = org.json.JSONObject().put("ok", ok).put(if (ok) "url" else "error", message).toString()
        val bytes = json.toByteArray(Charsets.UTF_8)
        val head = "HTTP/1.1 $code ${if (code == 200) "OK" else "Forbidden"}\r\n" +
            "Content-Type: application/json; charset=utf-8\r\n" +
            "Content-Length: ${bytes.size}\r\n" +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n"
        out.write(head.toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    private fun respond(out: OutputStream, code: Int, html: String) {
        val bytes = html.toByteArray(Charsets.UTF_8)
        val reason = when (code) {
            200 -> "OK"
            403 -> "Forbidden"
            else -> "Not Found"
        }
        val head = "HTTP/1.1 $code $reason\r\n" +
            "Content-Type: text/html; charset=utf-8\r\n" +
            "Content-Length: ${bytes.size}\r\n" +
            "Cache-Control: no-store\r\n" +
            "Connection: close\r\n\r\n"
        out.write(head.toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    private fun parseForm(raw: String): Map<String, String> =
        raw.split('&').filter { it.isNotEmpty() }.associate { pair ->
            val key = pair.substringBefore('=')
            val value = pair.substringAfter('=', "")
            decode(key) to decode(value)
        }

    private fun decode(value: String) =
        runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)

    private fun esc(value: String) = value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")

    companion object {
        const val PORT = 8080

        /** 优先取 Wi-Fi 网卡的局域网 IPv4。 */
        fun localIp(): String? {
            val candidates = runCatching { NetworkInterface.getNetworkInterfaces().toList() }
                .getOrDefault(emptyList())
                .filter { runCatching { it.isUp && !it.isLoopback }.getOrDefault(false) }
                .sortedBy { if (it.name.startsWith("wlan")) 0 else 1 }
            for (nif in candidates) {
                for (address in nif.inetAddresses) {
                    if (address is Inet4Address && address.isSiteLocalAddress) {
                        return address.hostAddress
                    }
                }
            }
            return null
        }
    }
}
