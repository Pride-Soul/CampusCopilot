plugins {
    // AGP 9 内置 Kotlin，只额外应用与之匹配的 Compose 编译器插件
    id("com.android.application") version "9.1.0" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.2.10" apply false
}
