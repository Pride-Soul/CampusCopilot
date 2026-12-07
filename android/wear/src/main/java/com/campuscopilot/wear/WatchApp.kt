package com.campuscopilot.wear

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import androidx.wear.compose.material.TimeText

@Composable
fun WatchApp() {
    val context = LocalContext.current
    val client = remember { WatchClient(context) }
    val snapshot by client.snapshot.collectAsStateWithLifecycle()
    val connected by client.connected.collectAsStateWithLifecycle()
    val pagerState = rememberPagerState(pageCount = { 3 })
    var settings by remember { mutableStateOf(false) }
    var pairing by remember { mutableStateOf(false) }
    var hiddenNoticeId by remember { mutableStateOf<String?>(null) }

    DisposableEffect(Unit) {
        client.start()
        onDispose { client.stop() }
    }

    LaunchedEffect(client) {
        client.toasts.collect {
            vibrate(context)
            hiddenNoticeId = null
            pagerState.animateScrollToPage(2)
        }
    }

    if (pairing) {
        PairScreen(client = client, onClose = { pairing = false })
        return
    }

    if (settings) {
        SettingsScreen(
            initial = client.baseUrl,
            viaPhone = client.viaPhone,
            onPhone = { done -> client.connectViaPhone(done) },
            onPair = {
                settings = false
                pairing = true
            },
            onTest = { input, done -> client.test(input, done) },
            onSave = { input -> client.updateBaseUrl(input) },
            onClose = { settings = false },
        )
        return
    }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        HorizontalPager(state = pagerState, modifier = Modifier.fillMaxSize()) { page ->
            when (page) {
                0 -> SchedulePage(snapshot, connected, onSettings = { settings = true })
                1 -> CopilotPage(
                    snapshot = snapshot,
                    connected = connected,
                    onAction = { client.runAction(it.pluginId, it.action) },
                    onSettings = { settings = true },
                )
                else -> NoticePage(
                    snapshot = snapshot,
                    hidden = hiddenNoticeId != null && hiddenNoticeId == snapshot.notice?.id,
                    onAction = { client.runAction(it.pluginId, it.action) },
                    onLater = { hiddenNoticeId = snapshot.notice?.id },
                    onSettings = { settings = true },
                )
            }
        }

        TimeText(modifier = Modifier.align(Alignment.TopCenter))
        Box(
            Modifier
                .align(Alignment.TopCenter)
                .padding(top = 34.dp)
                .size(6.dp)
                .background(if (connected) WearGreen else WearAmber, CircleShape),
        )
        PageDots(
            current = pagerState.currentPage,
            modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 14.dp),
        )
    }
}

@Composable
private fun SchedulePage(
    snapshot: WatchSnapshot,
    connected: Boolean,
    onSettings: () -> Unit,
) {
    val next = snapshot.courses.firstOrNull()
    ScalingLazyColumn(
        state = rememberScalingLazyListState(),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 30.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp, Alignment.CenterVertically),
    ) {
        item {
            Label(snapshot.courseDayLabel, MaterialTheme.typography.caption1, WearDim)
        }
        item {
            Label(next?.start ?: "--:--", MaterialTheme.typography.display2, Color.White)
        }
        item {
            Label(next?.title ?: "今天没有课", MaterialTheme.typography.title2, Color.White)
        }
        if (next != null && next.room.isNotBlank()) {
            item { Label(next.room, MaterialTheme.typography.body1, WearDim) }
        }
        item {
            Label("共 ${snapshot.courses.size} 节课", MaterialTheme.typography.caption1, WearDim)
        }
        if (!connected) {
            item { SettingsLink("未连接 · 设置", onSettings) }
        }
    }
}

@Composable
private fun CopilotPage(
    snapshot: WatchSnapshot,
    connected: Boolean,
    onAction: (QuickAction) -> Unit,
    onSettings: () -> Unit,
) {
    ScalingLazyColumn(
        state = rememberScalingLazyListState(),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 30.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
        item { Label("Copilot", MaterialTheme.typography.title2, WearDim) }
        item {
            Label(
                snapshot.lastAiText ?: "还没有记录",
                MaterialTheme.typography.body1,
                Color.White,
            )
        }
        snapshot.quick?.let { quick ->
            item {
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Chip(
                        onClick = { onAction(quick) },
                        label = { Text(quick.label, style = MaterialTheme.typography.button) },
                    )
                }
            }
        }
        if (!connected) {
            item { SettingsLink("未连接 · 设置", onSettings) }
        }
        item { SettingsLink("连接设置", onSettings) }
    }
}

@Composable
private fun NoticePage(
    snapshot: WatchSnapshot,
    hidden: Boolean,
    onAction: (SuggestAction) -> Unit,
    onLater: () -> Unit,
    onSettings: () -> Unit,
) {
    val notice = snapshot.notice
    ScalingLazyColumn(
        state = rememberScalingLazyListState(),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 30.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
        if (notice == null || hidden) {
            item { Label("暂时没有提醒", MaterialTheme.typography.title2, Color.White) }
            item { SettingsLink("连接设置", onSettings) }
        } else {
            item { Label(notice.text, MaterialTheme.typography.title2, Color.White) }
            notice.from?.let { from ->
                item { Label("来自 $from", MaterialTheme.typography.caption1, WearDim) }
            }
            notice.action?.let { action ->
                item {
                    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                        Chip(
                            onClick = { onAction(action) },
                            label = { Text(action.label, style = MaterialTheme.typography.button) },
                        )
                    }
                }
            }
            item { SettingsLink("稍后", onLater) }
        }
    }
}

@Composable
private fun Label(
    text: String,
    style: androidx.compose.ui.text.TextStyle,
    color: Color,
) {
    Text(
        text = text,
        style = style,
        color = color,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun SettingsLink(text: String, onClick: () -> Unit) {
    Text(
        text = text,
        style = MaterialTheme.typography.caption1,
        color = WearGreen,
        textAlign = TextAlign.Center,
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(vertical = 6.dp),
    )
}

@Composable
private fun PageDots(current: Int, modifier: Modifier = Modifier) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(3) { index ->
            Box(
                Modifier
                    .size(if (index == current) 6.dp else 4.dp)
                    .background(
                        if (index == current) WearGreen else Color(0x66FFFFFF),
                        CircleShape,
                    ),
            )
        }
    }
}

private fun vibrate(context: Context) {
    val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
    } else {
        @Suppress("DEPRECATION")
        context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        vibrator.vibrate(VibrationEffect.createOneShot(200, VibrationEffect.DEFAULT_AMPLITUDE))
    } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(200)
    }
}
