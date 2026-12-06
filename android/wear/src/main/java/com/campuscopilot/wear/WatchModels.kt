package com.campuscopilot.wear

data class Course(
    val start: String,
    val title: String,
    val room: String,
)

data class SuggestAction(
    val pluginId: String,
    val action: String,
    val label: String,
)

data class WatchNotice(
    val id: String,
    val text: String,
    val from: String?,
    val action: SuggestAction?,
)

data class QuickAction(
    val pluginId: String,
    val action: String,
    val label: String,
)

data class WatchSnapshot(
    val courseDayLabel: String = "课表",
    val courses: List<Course> = emptyList(),
    val lastAiText: String? = null,
    val notice: WatchNotice? = null,
    val quick: QuickAction? = null,
)
