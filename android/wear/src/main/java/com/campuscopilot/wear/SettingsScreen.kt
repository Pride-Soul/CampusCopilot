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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Text

@Composable
fun SettingsScreen(
    initial: String,
    onPair: () -> Unit,
    onTest: (String, (Boolean, String) -> Unit) -> Unit,
    onSave: (String) -> String?,
    onClose: () -> Unit,
) {
    var url by remember { mutableStateOf(initial) }
    var status by remember { mutableStateOf<String?>(null) }
    var ok by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 22.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text("连接电脑", style = MaterialTheme.typography.title2, color = Color.White)
        Chip(
            onClick = onPair,
            label = { Text("手机扫码连接") },
            modifier = Modifier.padding(top = 6.dp),
        )
        Text(
            "或手动填电脑 IP:3001",
            style = MaterialTheme.typography.caption1,
            color = WearDim,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = 2.dp, bottom = 8.dp),
        )

        BasicTextField(
            value = url,
            onValueChange = {
                url = it
                status = null
            },
            singleLine = true,
            textStyle = TextStyle(color = Color.White, fontSize = 13.sp),
            keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Uri,
                imeAction = ImeAction.Done,
            ),
            keyboardActions = KeyboardActions(
                onDone = {
                    onTest(url) { success, message ->
                        ok = success
                        status = message
                    }
                },
            ),
            modifier = Modifier.fillMaxWidth(),
            decorationBox = { inner ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF171B19), RoundedCornerShape(12.dp))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                ) {
                    if (url.isBlank()) {
                        Text(
                            WatchClient.DEFAULT_URL,
                            style = MaterialTheme.typography.caption1,
                            color = Color(0xFF7A8782),
                        )
                    }
                    inner()
                }
            },
        )

        Row(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(top = 10.dp),
        ) {
            Chip(
                onClick = {
                    onTest(url) { success, message ->
                        ok = success
                        status = message
                    }
                },
                label = { Text("测试") },
            )
            Chip(
                onClick = {
                    val error = onSave(url)
                    if (error == null) {
                        onClose()
                    } else {
                        ok = false
                        status = error
                    }
                },
                label = { Text("保存") },
            )
        }

        status?.let {
            Text(
                it,
                style = MaterialTheme.typography.caption1,
                color = if (ok) WearGreen else WearAmber,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        Text(
            "返回",
            style = MaterialTheme.typography.caption1,
            color = WearDim,
            modifier = Modifier
                .padding(top = 6.dp)
                .clickable(onClick = onClose)
                .padding(vertical = 8.dp),
        )
    }
}
