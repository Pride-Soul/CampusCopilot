plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
}

android {
    namespace = "com.campuscopilot.wear"
    compileSdk = 37

    defaultConfig {
        // Wear OS 数据层要求手表和手机的包名、签名完全一致
        applicationId = "com.campuscopilot.phone"
        minSdk = 30
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"
    }

    buildFeatures {
        compose = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// 手表与手机的蓝牙通道。国行设备连不上时两端一起加 -PwearChina=true -Pandroid.enableJetifier=true 重新编译
val wearChina = providers.gradleProperty("wearChina").orNull == "true"

dependencies {
    implementation("com.google.android.gms:play-services-wearable:${if (wearChina) "10.2.0" else "20.0.1"}") {
        // 国行旧库引用的 support 库由 Jetifier 转到 AndroidX
        if (wearChina) exclude(group = "com.android.support")
    }
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    implementation("androidx.compose.foundation:foundation:1.7.2")
    implementation("androidx.compose.ui:ui:1.7.2")
    implementation("androidx.compose.ui:ui-tooling-preview:1.7.2")

    implementation("androidx.wear.compose:compose-material:1.7.2")
    implementation("androidx.wear.compose:compose-foundation:1.7.2")

    implementation("com.google.zxing:core:3.5.3")

    debugImplementation("androidx.compose.ui:ui-tooling:1.7.2")
}
