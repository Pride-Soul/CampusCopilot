package com.campuscopilot.wear

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import kotlinx.coroutines.delay

/** 扫码连接页：显示二维码，等手机提交电脑地址。 */
@Composable
fun PairScreen(client: WatchClient, onClose: () -> Unit) {
    val server = remember {
        PairServer(
            currentUrl = { client.baseUrl },
            apply = { client.testAndSaveBlocking(it) },
        )
    }
    val link = remember { server.start() }
    DisposableEffect(server) { onDispose { server.stop() } }

    val status by server.status.collectAsStateWithLifecycle()
    val qr = remember(link) { link?.let { qrBitmap(it, 256) } }

    LaunchedEffect(status) {
        if (status is PairServer.Status.Done) {
            delay(1500)
            onClose()
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().background(Color.Black).padding(horizontal = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        when {
            status is PairServer.Status.Done -> {
                Text("✓", style = MaterialTheme.typography.display1, color = WearGreen)
                Text("已连接，开始同步", style = MaterialTheme.typography.body1, color = Color.White)
            }
            link == null || qr == null -> {
                Text("没连上 Wi-Fi", style = MaterialTheme.typography.title3, color = WearAmber)
                Text(
                    "请在手表设置里连上热点后再试",
                    style = MaterialTheme.typography.caption1,
                    color = WearDim,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            else -> {
                Text(
                    "用手机 App 扫码",
                    style = MaterialTheme.typography.caption1,
                    color = WearDim,
                    modifier = Modifier.padding(bottom = 4.dp),
                )
                Box(
                    Modifier
                        .size(112.dp)
                        .background(Color.White, RoundedCornerShape(8.dp))
                        .padding(5.dp),
                ) {
                    Image(
                        bitmap = qr,
                        contentDescription = "扫码连接二维码",
                        filterQuality = FilterQuality.None,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
                val line = when (val s = status) {
                    PairServer.Status.Working -> "正在测试连接…" to WearDim
                    is PairServer.Status.Failed -> s.message to WearAmber
                    else -> "验证码 ${server.code}" to WearDim
                }
                Text(
                    line.first,
                    style = MaterialTheme.typography.caption2,
                    color = line.second,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
        Text(
            "返回",
            style = MaterialTheme.typography.caption1,
            color = WearGreen,
            modifier = Modifier.clickable(onClick = onClose).padding(8.dp),
        )
    }
}

private fun qrBitmap(content: String, size: Int): ImageBitmap {
    val matrix = QRCodeWriter().encode(
        content,
        BarcodeFormat.QR_CODE,
        size,
        size,
        mapOf(
            EncodeHintType.MARGIN to 0,
            EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.L,
        ),
    )
    val pixels = IntArray(size * size)
    for (y in 0 until size) {
        for (x in 0 until size) {
            pixels[y * size + x] = if (matrix[x, y]) 0xFF000000.toInt() else 0xFFFFFFFF.toInt()
        }
    }
    return Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888).asImageBitmap()
}
