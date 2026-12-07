import org.gradle.api.file.DirectoryProperty
import org.gradle.api.tasks.OutputDirectory

plugins {
    id("com.android.application")
}

android {
    namespace = "com.campuscopilot.phone"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.campuscopilot.phone"
        minSdk = 28
        targetSdk = 34
        versionCode = 2
        versionName = "1.1"
        // 内置 AI 的接口地址：WebView 默认拦下所有外部请求，只放行它和已连接的电脑服务
        val aiBase = rootProject.file("../.env").takeIf { it.exists() }?.readLines()
            ?.firstOrNull { it.startsWith("AI_BASE_URL=") }?.substringAfter("=")?.trim() ?: ""
        buildConfigField("String", "AI_BASE_URL", "\"" + aiBase + "\"")
    }
    buildFeatures { buildConfig = true }

    sourceSets.getByName("main").assets.srcDir(rootProject.file("../extension/hzau"))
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
    // 扫码连接电脑：不依赖 Google Play 服务，国内手机也能用
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    // 扫码库运行时要用 ContextCompat 申请相机权限，但没有声明这个依赖，缺了会闪退
    implementation("androidx.core:core:1.13.1")
}

abstract class BuildPhoneWeb : Exec() {
    @get:OutputDirectory
    abstract val assetsDir: DirectoryProperty
}

val repo = rootProject.file("..")
val buildPhoneWeb by tasks.registering(BuildPhoneWeb::class) {
    assetsDir.set(layout.buildDirectory.dir("generated/phone-assets"))
    workingDir(repo)
    inputs.files(
        fileTree(repo.resolve("web")) { exclude("dist/**", ".vite/**") },
        fileTree(repo.resolve("plugins")) { exclude("generated/**") },
        fileTree(repo.resolve("presets")), fileTree(repo.resolve("shared")),
        fileTree(repo.resolve("server/campus")), repo.resolve("package-lock.json"),
        repo.resolve("package.json"), repo.resolve(".env")
    )
    // 现场演示：让 vite 把根目录 .env 的 AI 配置打进手机包（网页构建不会带）
    environment("CAMPUS_PHONE_AI", "1")
    commandLine(
        "npm", "exec", "--offline", "--", "vite", "build", "web",
        "--configLoader", "runner", "--outDir",
        assetsDir.get().dir("web").asFile.absolutePath, "--emptyOutDir"
    )
}

androidComponents.onVariants { variant ->
    variant.sources.assets?.addGeneratedSourceDirectory(buildPhoneWeb, BuildPhoneWeb::assetsDir)
}
