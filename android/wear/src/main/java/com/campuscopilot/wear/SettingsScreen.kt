package com.campuscopilot.wear

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.CompactChip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import kotlinx.coroutines.launch
import java.net.URL

private sealed interface Search {
    data object Idle : Search
    data class Running(val percent: Int) : Search
    data class Found(val urls: List<String>) : Search
}

/**
 * 连接电脑：经手机（蓝牙）> 手机扫码 > 自动查找 > 手动输入。
 * 经手机之外的三种都走 Wi-Fi 直连。
 * 手动输入只填 IP（预填好网段前缀，通常只需补最后一段数字）+ 点选端口，「连接」= 测试通过才保存。
 */
@Composable
fun SettingsScreen(
    initial: String,
    viaPhone: Boolean,
    onPhone: ((Boolean, String) -> Unit) -> Unit,
    onPair: () -> Unit,
    onTest: (String, (Boolean, String) -> Unit) -> Unit,
    onSave: (String) -> String?,
    onClose: () -> Unit,
) {
    val parsed = remember(initial) { runCatching { URL(initial) }.getOrNull() }
    // 模拟器默认地址 10.0.2.2 不算真的填过，换成手表所在网段的前缀
    val startHost = parsed?.host?.takeIf { it != "10.0.2.2" } ?: Discovery.subnetPrefix().orEmpty()
    var ip by remember { mutableStateOf(TextFieldValue(startHost, TextRange(startHost.length))) }
    var port by remember { mutableIntStateOf(parsed?.port?.takeIf { it in Discovery.PORTS } ?: Discovery.PORTS.last()) }
    var status by remember { mutableStateOf<String?>(null) }
    var ok by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var search by remember { mutableStateOf<Search>(Search.Idle) }
    val scope = rememberCoroutineScope()

    val url = "http://${ip.text.trim()}:$port"

    /** 测试通过才保存并返回，失败只提示 */
    fun connect(target: String) {
        if (busy) return
        busy = true
        ok = false
        status = "正在连接…"
        onTest(target) { success, message ->
            busy = false
            if (!success) {
                status = message
                return@onTest
            }
            val error = onSave(target)
            ok = error == null
            status = error ?: "已连接"
            if (error == null) onClose()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("连接手机或电脑", style = MaterialTheme.typography.title3, color = Color.White)
        val current = when {
            viaPhone -> "当前 经手机连接"
            // 手机 App 发来的地址带 /w/密钥，表示直连手机
            parsed != null && parsed.path.startsWith("/w/") -> "当前 直连手机 ${parsed.host}"
            parsed != null && parsed.host != "10.0.2.2" -> "当前 ${parsed.host}:${parsed.port}"
            else -> null
        }
        if (current != null) {
            Text(
                current,
                style = MaterialTheme.typography.caption2,
                color = WearDim,
            )
        }

        Chip(
            onClick = {
                if (busy) return@Chip
                busy = true
                ok = false
                status = "正在连接手机…"
                onPhone { success, message ->
                    busy = false
                    ok = success
                    status = message
                    if (success) onClose()
                }
            },
            label = { Text("经手机连接") },
            secondaryLabel = { Text("蓝牙，不用 Wi-Fi") },
            colors = ChipDefaults.primaryChipColors(),
            modifier = Modifier.fillMaxWidth(),
        )
        // 结果紧跟按钮显示，圆屏上不用滚到底部找
        status?.let {
            Text(
                it,
                style = MaterialTheme.typography.caption1,
                color = if (ok) WearGreen else WearAmber,
                textAlign = TextAlign.Center,
            )
        }

        Chip(
            onClick = onPair,
            label = { Text("手机扫码连接") },
            secondaryLabel = { Text("同一 Wi-Fi，可以不开电脑") },
            colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF1C2622), contentColor = Color.White, secondaryContentColor = WearDim),
            modifier = Modifier.fillMaxWidth(),
        )

        when (val s = search) {
            is Search.Running -> Text(
                "正在查找电脑… ${s.percent}%",
                style = MaterialTheme.typography.caption1,
                color = WearDim,
                modifier = Modifier.padding(vertical = 10.dp),
            )
            is Search.Found -> {
                if (s.urls.isEmpty()) {
                    Text(
                        "没找到。确认电脑开着 CampusCopilot，且和手表连同一个 Wi-Fi",
                        style = MaterialTheme.typography.caption2,
                        color = WearAmber,
                        textAlign = TextAlign.Center,
                    )
                }
                s.urls.forEach { found ->
                    Chip(
                        onClick = { connect(found) },
                        label = { Text(found.removePrefix("http://")) },
                        secondaryLabel = { Text("点按连接") },
                        colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF1C2622), contentColor = Color.White, secondaryContentColor = WearDim),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                CompactChip(onClick = { search = Search.Idle }, label = { Text("重新查找") })
            }
            Search.Idle -> Chip(
                onClick = {
                    if (Discovery.subnetPrefix() == null) {
                        ok = false
                        status = "手表没连 Wi-Fi"
                        return@Chip
                    }
                    search = Search.Running(0)
                    scope.launch {
                        val urls = Discovery.find { done, total ->
                            val percent = done * 100 / total
                            if ((search as? Search.Running)?.percent != percent) search = Search.Running(percent)
                        }
                        search = Search.Found(urls)
                    }
                },
                label = { Text("自动查找电脑") },
                secondaryLabel = { Text("扫描同一 Wi-Fi") },
                colors = ChipDefaults.chipColors(backgroundColor = Color(0xFF1C2622), contentColor = Color.White, secondaryContentColor = WearDim),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Text(
            "手动输入",
            style = MaterialTheme.typography.caption1,
            color = WearDim,
            modifier = Modifier.padding(top = 6.dp),
        )
        BasicTextField(
            value = ip,
            onValueChange = { next ->
                // 只留数字和点，误粘贴整段网址时取出主机部分
                val raw = next.text.substringAfter("://").substringBefore('/').substringBefore(':')
                val clean = raw.filter { it.isDigit() || it == '.' }.take(15)
                ip = next.copy(text = clean, selection = TextRange(minOf(next.selection.end, clean.length)))
                status = null
            },
            singleLine = true,
            textStyle = TextStyle(color = Color.White, fontSize = 16.sp, textAlign = TextAlign.Center),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { connect(url) }),
            modifier = Modifier.fillMaxWidth(),
            decorationBox = { inner ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF171B19), RoundedCornerShape(14.dp))
                        .padding(horizontal = 10.dp, vertical = 10.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (ip.text.isEmpty()) {
                        Text("电脑 IP，如 192.168.1.5", style = MaterialTheme.typography.caption1, color = Color(0xFF7A8782))
                    }
                    inner()
                }
            },
        )
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Discovery.PORTS.forEach { p ->
                CompactChip(
                    onClick = {
                        port = p
                        status = null
                    },
                    label = { Text("$p") },
                    colors = if (p == port) ChipDefaults.primaryChipColors() else ChipDefaults.chipColors(backgroundColor = Color(0xFF1C2622), contentColor = Color.White),
                )
            }
        }
        Text("端口：网页 5173，后端看电脑 .env", style = MaterialTheme.typography.caption3, color = WearDim)
        Chip(
            onClick = { connect(url) },
            enabled = !busy && ip.text.count { it == '.' } == 3 && !ip.text.endsWith('.'),
            label = { Text(if (busy) "连接中…" else "连接") },
            colors = ChipDefaults.primaryChipColors(),
            modifier = Modifier.fillMaxWidth(),
        )

        // 手动连接的结果在按钮下方再显示一次
        status?.let {
            Text(
                it,
                style = MaterialTheme.typography.caption1,
                color = if (ok) WearGreen else WearAmber,
                textAlign = TextAlign.Center,
            )
        }

        Text(
            "返回",
            style = MaterialTheme.typography.caption1,
            color = WearDim,
            modifier = Modifier
                .clickable(onClick = onClose)
                .padding(8.dp),
        )
    }
}
