package com.campuscopilot.wear

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * 手表数据层：HTTP 拉取 + SSE 长连接 + 断线 2 秒轮询。
 * 两种通道走同一套后端接口：Wi-Fi 直连电脑，或经手机中转（[PhoneLink]，只轮询没有 SSE）。
 */
class WatchClient(context: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs = context.getSharedPreferences("watch", Context.MODE_PRIVATE)

    private val _snapshot = MutableStateFlow(WatchSnapshot())
    val snapshot: StateFlow<WatchSnapshot> = _snapshot.asStateFlow()

    private val _connected = MutableStateFlow(false)
    val connected: StateFlow<Boolean> = _connected.asStateFlow()

    private val _toasts = MutableSharedFlow<WatchNotice>(extraBufferCapacity = 8)
    val toasts: SharedFlow<WatchNotice> = _toasts.asSharedFlow()

    @Volatile
    var baseUrl: String = prefs.getString(KEY_URL, DEFAULT_URL).orEmpty().ifBlank { DEFAULT_URL }
        private set

    private val phone = PhoneLink(context)

    @Volatile
    var viaPhone: Boolean = prefs.getBoolean(KEY_VIA_PHONE, false)
        private set

    @Volatile
    private var active = false

    @Volatile
    private var sse: HttpURLConnection? = null

    @Volatile
    private var pluginNames: Map<String, String> = emptyMap()

    @Volatile
    private var quick: QuickAction? = null

    private var job: Job? = null

    @Volatile
    private var generation = 0

    fun start() {
        if (job?.isActive == true) return
        active = true
        val current = ++generation
        job = scope.launch {
            if (viaPhone) {
                phoneLoop(current)
                return@launch
            }
            runCatching { fetchPlugins() }
            runCatching { fetchState() }
            launch { pollLoop(current) }
            launch { sseLoop(current) }
        }
    }

    fun stop() {
        active = false
        generation += 1
        sse?.disconnect()
        sse = null
        job?.cancel()
        job = null
        _connected.value = false
        // 断开可能要等正在进行的连接，放到后台
        scope.launch { if (!active) phone.close() }
    }

    /** 保存并立即重连；返回 null 表示成功，否则是中文错误。 */
    fun updateBaseUrl(input: String): String? {
        val url = normalize(input) ?: return "地址格式不正确"
        prefs.edit().putString(KEY_URL, url).putBoolean(KEY_VIA_PHONE, false).apply()
        baseUrl = url
        viaPhone = false
        stop()
        start()
        return null
    }

    /** 经手机中转：手机和电脑都通了才切换。回调在主线程。 */
    fun connectViaPhone(onResult: (Boolean, String) -> Unit) {
        scope.launch {
            val error = runCatching {
                check(JSONObject(phone.request("GET", "/api/health")).optBoolean("ok")) { "手机填的地址不是 CampusCopilot" }
            }.exceptionOrNull()
            withContext(Dispatchers.Main) {
                if (error == null) {
                    prefs.edit().putBoolean(KEY_VIA_PHONE, true).apply()
                    viaPhone = true
                    stop()
                    start()
                }
                onResult(error == null, error?.message ?: "已连接")
            }
        }
    }

    /** 只测试连接，不保存。回调在主线程。 */
    fun test(input: String, onResult: (Boolean, String) -> Unit) {
        scope.launch {
            val url = normalize(input)
            if (url == null) {
                withContext(Dispatchers.Main) { onResult(false, "地址格式不正确") }
                return@launch
            }
            val ok = runCatching {
                JSONObject(readFrom(url, "/api/health")).optBoolean("ok", false)
            }.getOrDefault(false)
            withContext(Dispatchers.Main) {
                onResult(ok, if (ok) "连接成功" else "连接失败，检查 IP 和端口")
            }
        }
    }

    /** 手机扫码提交的地址：同步测试 /api/health，成功才保存。只能在后台线程调用。 */
    fun testAndSaveBlocking(input: String): String? {
        val url = normalize(input) ?: return "地址格式不正确"
        val ok = runCatching {
            JSONObject(readFrom(url, "/api/health")).optBoolean("ok", false)
        }.getOrDefault(false)
        if (!ok) return "连不上 $url，检查 IP、端口和热点"
        return updateBaseUrl(url)
    }

    fun runAction(pluginId: String, action: String) {
        if (pluginId.isBlank() || action.isBlank()) return
        scope.launch {
            val path = "/api/plugins/${encode(pluginId)}/actions/${encode(action)}"
            runCatching {
                if (viaPhone) {
                    phone.request("POST", path, ACTION_BODY)
                    fetchState()
                    return@runCatching
                }
                val conn = URL(baseUrl + path).openConnection() as HttpURLConnection
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.connectTimeout = 5000
                conn.readTimeout = 8000
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(ACTION_BODY.toByteArray()) }
                conn.responseCode
                conn.disconnect()
            }
        }
    }

    private suspend fun phoneLoop(current: Int) {
        var round = 0
        var lastNoticeId: String? = null
        var seeded = false
        while (active && current == generation) {
            val ok = runCatching {
                if (round % 10 == 0) fetchPlugins()
                fetchState()
            }.isSuccess
            if (!active || current != generation) break
            _connected.value = ok
            if (ok) {
                round += 1
                // 没有 SSE 推送，靠提醒编号变化来触发振动
                val notice = _snapshot.value.notice
                if (seeded && notice != null && notice.id != lastNoticeId) _toasts.tryEmit(notice)
                lastNoticeId = notice?.id ?: lastNoticeId
                seeded = true
            }
            delay(3000)
        }
    }

    private suspend fun pollLoop(current: Int) {
        while (active && current == generation) {
            if (!_connected.value) {
                runCatching { fetchState() }
            }
            delay(2000)
        }
    }

    private suspend fun sseLoop(current: Int) {
        while (active && current == generation) {
            runCatching { sseOnce(current) }
            if (!active || current != generation) break
            _connected.value = false
            delay(2000)
        }
    }

    private fun sseOnce(current: Int) {
        val conn = URL("$baseUrl/api/events?device=watch").openConnection() as HttpURLConnection
        sse = conn
        conn.connectTimeout = 5000
        conn.readTimeout = 25000
        conn.setRequestProperty("Accept", "text/event-stream")
        conn.setRequestProperty("Cache-Control", "no-cache")
        try {
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("SSE HTTP $code")
            if (!conn.contentType.orEmpty().contains("text/event-stream")) {
                throw IllegalStateException("不是 SSE 响应")
            }
            _connected.value = true
            conn.inputStream.bufferedReader().use { reader ->
                var event = ""
                val data = StringBuilder()
                while (active && current == generation) {
                    val line = reader.readLine() ?: break
                    when {
                        line.startsWith("event:") -> event = line.substringAfter("event:").trim()
                        line.startsWith("data:") -> data.append(line.substringAfter("data:").trim())
                        line.isEmpty() -> {
                            if (data.isNotEmpty()) handle(event, data.toString())
                            event = ""
                            data.clear()
                        }
                    }
                }
            }
        } finally {
            if (sse === conn) sse = null
            conn.disconnect()
        }
    }

    private fun handle(event: String, raw: String) {
        when (event) {
            "state" -> runCatching { parseState(JSONObject(raw)) }
            "plugins" -> runCatching { parsePlugins(JSONObject(raw)) }
            "toast" -> runCatching {
                val item = JSONObject(raw)
                if (item.optString("kind") != "notify") return@runCatching
                val notice = noticeFrom(item) ?: return@runCatching
                _snapshot.update { it.copy(notice = notice) }
                _toasts.tryEmit(notice)
            }
            "ping" -> _connected.value = true
        }
    }

    private fun fetchState() {
        parseState(JSONObject(read("/api/state")))
    }

    private fun fetchPlugins() {
        parsePlugins(JSONObject(read("/api/plugins")))
    }

    private fun parseState(root: JSONObject) {
        val campusId = root.optJSONObject("layout")
            ?.optJSONObject("bindings")
            ?.optString("campus")
            .orEmpty()
        val campus = if (campusId.isBlank()) {
            null
        } else {
            root.optJSONObject("data")?.optJSONObject(campusId)
        }

        val courses = mutableListOf<Course>()
        val courseArray = campus?.optJSONArray("todayCourses")
        if (courseArray != null) {
            for (index in 0 until courseArray.length()) {
                val item = courseArray.optJSONObject(index) ?: continue
                val time = item.optString("time")
                courses += Course(
                    start = time.substringBefore('–').substringBefore('-').ifBlank { "--:--" },
                    title = item.optString("title").ifBlank { "课程" },
                    room = item.optString("room"),
                )
            }
        }

        val activity = root.optJSONArray("activity")
        val aiAction = lastActivity(activity) { it.optString("source") == "ai" }
        val anyAction = lastActivity(activity) { it.optString("kind") == "action" }
        val noticeItem = lastActivity(activity) { it.optString("kind") == "notify" }

        _snapshot.value = WatchSnapshot(
            courseDayLabel = campus?.optString("courseDayLabel").orEmpty().ifBlank { "课表" },
            courses = courses,
            lastAiText = (aiAction ?: anyAction)?.optString("text")?.ifBlank { null },
            notice = noticeItem?.let { noticeFrom(it) },
            quick = quick,
        )
    }

    private fun parsePlugins(root: JSONObject) {
        val plugins = root.optJSONArray("plugins") ?: return
        val names = mutableMapOf<String, String>()
        var found: QuickAction? = null

        for (index in 0 until plugins.length()) {
            val plugin = plugins.optJSONObject(index) ?: continue
            val id = plugin.optString("id")
            if (id.isNotBlank()) names[id] = plugin.optString("name")

            if (found != null) continue
            val primary = plugin.optJSONObject("views")
                ?.optJSONObject("wear")
                ?.optString("primaryAction")
                .orEmpty()
            if (primary.isBlank()) continue

            var label = primary
            val actions = plugin.optJSONArray("actions")
            if (actions != null) {
                for (actionIndex in 0 until actions.length()) {
                    val action = actions.optJSONObject(actionIndex) ?: continue
                    if (action.optString("name") == primary) {
                        label = action.optString("label").ifBlank { primary }
                        break
                    }
                }
            }
            found = QuickAction(id, primary, label)
        }

        pluginNames = names
        quick = found
        _snapshot.update { it.copy(quick = found) }
    }

    private fun noticeFrom(item: JSONObject): WatchNotice? {
        val id = item.optString("id")
        if (id.isBlank()) return null
        val suggest = item.optJSONObject("suggestAction")
        val action = suggest?.let {
            SuggestAction(
                pluginId = it.optString("pluginId"),
                action = it.optString("action"),
                label = it.optString("label").ifBlank { "执行" },
            )
        }
        return WatchNotice(
            id = id,
            text = item.optString("text").ifBlank { "有一条新提醒" },
            from = pluginNames[item.optString("pluginId")],
            action = action,
        )
    }

    private inline fun lastActivity(
        array: JSONArray?,
        predicate: (JSONObject) -> Boolean,
    ): JSONObject? {
        if (array == null) return null
        for (index in array.length() - 1 downTo 0) {
            val item = array.optJSONObject(index) ?: continue
            if (predicate(item)) return item
        }
        return null
    }

    private fun read(path: String): String =
        if (viaPhone) phone.request("GET", path) else readFrom(baseUrl, path)

    private fun readFrom(base: String, path: String): String {
        val conn = URL(base + path).openConnection() as HttpURLConnection
        conn.connectTimeout = 5000
        conn.readTimeout = 8000
        conn.setRequestProperty("Accept", "application/json")
        try {
            val code = conn.responseCode
            if (code !in 200..299) throw IllegalStateException("HTTP $code")
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }

    private fun normalize(input: String): String? {
        var value = input.trim()
        if (value.isEmpty()) return null
        if (!value.startsWith("http://") && !value.startsWith("https://")) {
            value = "http://$value"
        }
        value = value.trimEnd('/')
        return runCatching { URL(value); value }.getOrNull()
    }

    private fun encode(value: String): String = URLEncoder.encode(value, "UTF-8")

    companion object {
        const val DEFAULT_URL = "http://10.0.2.2:3001"
        private const val KEY_URL = "server_url"
        private const val KEY_VIA_PHONE = "via_phone"
        private const val ACTION_BODY = """{"params":{},"source":"watch"}"""
    }
}
