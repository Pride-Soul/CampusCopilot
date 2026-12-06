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
    }

    sourceSets.getByName("main").assets.srcDir(rootProject.file("../extension/hzau"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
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
