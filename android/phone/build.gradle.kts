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
        versionCode = 1
        versionName = "1.0"
    }

    sourceSets.getByName("main").assets.srcDir(rootProject.file("../extension/hzau"))
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
