package com.campuscopilot.wear

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicInteger

/**
 * 自动查找电脑：在手表所在的 /24 网段里，对常用端口探测 CampusCopilot 的 /api/health。
 * 先用 300ms 的 TCP 连接筛掉没人的地址，再确认接口返回 {"ok":true}，几秒内扫完。
 */
object Discovery {
    /** 按优先级排列：同一台电脑开了多个端口时取靠前的 */
    val PORTS = listOf(3001, 3002, 5173)

    /** 手表当前网段前缀，如 "192.168.43."；没连 Wi-Fi 时为 null */
    fun subnetPrefix(): String? = PairServer.localIp()?.substringBeforeLast('.')?.plus('.')

    suspend fun find(onProgress: (done: Int, total: Int) -> Unit): List<String> = withContext(Dispatchers.IO) {
        val ip = PairServer.localIp() ?: return@withContext emptyList()
        val prefix = ip.substringBeforeLast('.')
        val self = ip.substringAfterLast('.').toIntOrNull()
        val targets = (1..254).filter { it != self }.flatMap { host -> PORTS.map { "$prefix.$host" to it } }
        val gate = Semaphore(64)
        val done = AtomicInteger()
        val found = ConcurrentLinkedQueue<Pair<String, Int>>()
        coroutineScope {
            for ((host, port) in targets) {
                launch {
                    gate.withPermit { if (probe(host, port)) found += host to port }
                    onProgress(done.incrementAndGet(), targets.size)
                }
            }
        }
        found.groupBy({ it.first }, { it.second })
            .map { (host, ports) -> "http://$host:${PORTS.first { it in ports }}" }
            .sortedBy { it.substringAfterLast('.').substringBefore(':').toIntOrNull() ?: 0 }
    }

    private fun probe(host: String, port: Int): Boolean {
        val open = runCatching { Socket().use { it.connect(InetSocketAddress(host, port), 300) } }.isSuccess
        if (!open) return false
        return runCatching {
            val conn = URL("http://$host:$port/api/health").openConnection() as HttpURLConnection
            conn.connectTimeout = 800
            conn.readTimeout = 1500
            try {
                conn.responseCode in 200..299 &&
                    JSONObject(conn.inputStream.bufferedReader().use { it.readText() }).optBoolean("ok", false)
            } finally {
                conn.disconnect()
            }
        }.getOrDefault(false)
    }
}
