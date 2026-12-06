package com.campuscopilot.wear

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.wear.compose.material.Colors
import androidx.wear.compose.material.MaterialTheme

val WearGreen = Color(0xFF7DDBB5)
val WearDark = Color(0xFF00382A)
val WearDim = Color(0xFFB8C4BF)
val WearAmber = Color(0xFFFFB74D)

@Composable
fun CampusCopilotTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colors = Colors(
            primary = WearGreen,
            onPrimary = WearDark,
            background = Color.Black,
            onBackground = Color.White,
            surface = Color.Black,
            onSurface = Color.White,
        ),
        content = content,
    )
}
