@file:Suppress("DEPRECATION")

package com.campuscopilot.wear

import android.content.Context
import com.google.android.gms.common.api.GoogleApiClient
import com.google.android.gms.wearable.MessageApi
import com.google.android.gms.wearable.Wearable
import org.json.JSONObject
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.zip.GZIPInputStream

/**
 * 经手机连接：用手表和手机的系统蓝牙配对（Wear OS 数据层）发请求，手机 App 转给电脑。
 * 消息发出去不算成功，收到带同一个请求号的回复才算。
 * 用旧版 GoogleApiClient 接口：标准版和国行版 Google 通信库都支持。
 * 所有方法都会阻塞，只能在后台线程调用；失败时抛出带中文说明的 IOException。
 */
class PhoneLink(context: Context) {
    private val client = GoogleApiClient.Builder(context.applicationContext).addApi(Wearable.API).build()
    private val pending = ConcurrentHashMap<String, CompletableFuture<JSONObject>>()

    private val listener = MessageApi.MessageListener { event ->
        if (event.path != REPLY) return@MessageListener
        runCatching {
            val text = GZIPInputStream(event.data.inputStream()).bufferedReader().use { it.readText() }
            val reply = JSONObject(text)
            pending.remove(reply.getString("id"))?.complete(reply)
        }
    }

    fun request(method: String, path: String, body: String = ""): String {
        connect()
        val nodes = Wearable.NodeApi.getConnectedNodes(client).await(5, TimeUnit.SECONDS)
        if (!nodes.status.isSuccess) throw IOException("系统穿戴服务异常 ${nodes.status.statusCode}")
        val phone = nodes.nodes.firstOrNull { it.isNearby } ?: nodes.nodes.firstOrNull()
            ?: throw IOException("没找到已配对的手机，检查蓝牙")

        val id = UUID.randomUUID().toString()
        val reply = CompletableFuture<JSONObject>()
        pending[id] = reply
        try {
            val message = JSONObject().put("id", id).put("method", method).put("path", path).put("body", body)
            val sent = Wearable.MessageApi
                .sendMessage(client, phone.id, REQUEST, message.toString().toByteArray())
                .await(5, TimeUnit.SECONDS)
            if (!sent.status.isSuccess) throw IOException("发给手机失败 ${sent.status.statusCode}")
            val result = try {
                reply.get(15, TimeUnit.SECONDS)
            } catch (_: TimeoutException) {
                // 连接可能已失效，下次请求重新连接并注册监听
                close()
                throw IOException("手机没有回应，请更新并打开一次手机 App")
            }
            if (!result.optBoolean("ok")) throw IOException(result.optString("error", "手机转发失败"))
            return result.optString("body")
        } finally {
            pending.remove(id)
        }
    }

    @Synchronized
    private fun connect() {
        if (client.isConnected) return
        val result = client.blockingConnect(10, TimeUnit.SECONDS)
        if (!result.isSuccess) throw IOException("手表没有可用的穿戴服务 ${result.errorCode}")
        Wearable.MessageApi.addListener(client, listener).await(5, TimeUnit.SECONDS)
    }

    @Synchronized
    fun close() {
        client.disconnect()
    }

    private companion object {
        const val REQUEST = "/campuscopilot/request"
        const val REPLY = "/campuscopilot/reply"
    }
}
