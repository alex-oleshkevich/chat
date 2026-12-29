import java.util.Properties

plugins {
    alias(libs.plugins.android)
    alias(libs.plugins.compose)
    alias(libs.plugins.serialization)
}

val settings =
    Properties().apply {
        val file = rootProject.file("app.properties")
        if (file.exists()) file.inputStream().use(::load)
    }

fun setting(name: String, otherwise: String = "") = settings.getProperty(name)?.trim().orEmpty().ifEmpty { otherwise }

android {
    namespace = "me.aresa.chat"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "me.aresa.chat"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "1.0.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"

        val fields =
            mapOf(
                "SITE" to setting("api.url", "https://chat.aresa.me").trimEnd('/'),
                "CLERK_KEY" to setting("clerk.key"),
                "FIREBASE_PROJECT" to setting("firebase.project"),
                "FIREBASE_APP" to setting("firebase.app"),
                "FIREBASE_KEY" to setting("firebase.key"),
                "FIREBASE_SENDER" to setting("firebase.sender"),
            )
        fields.forEach { (name, value) -> buildConfigField("String", name, "\"$value\"") }
        manifestPlaceholders["cleartext"] = setting("api.url").startsWith("http://")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // The app is not given to a store, so the key of this computer is enough.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    // The translations are the ones of the website.
    sourceSets.getByName("main").assets.directories.add("../../lang")

    packaging.resources.excludes += "/META-INF/{AL2.0,LGPL2.1,LICENSE*,NOTICE*}"
}

kotlin {
    jvmToolchain(21)
}

dependencies {
    implementation(platform(libs.compose.bom))
    implementation(libs.activity.compose)
    implementation(libs.clerk.api)
    implementation(libs.clerk.ui)
    implementation(libs.coil.compose)
    implementation(libs.coil.okhttp)
    implementation(libs.commonmark)
    implementation(libs.commonmark.autolink)
    implementation(libs.commonmark.strikethrough)
    implementation(libs.commonmark.tables)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.core.ktx)
    implementation(libs.core.splashscreen)
    implementation(libs.firebase.messaging)
    implementation(libs.lifecycle.process)
    implementation(libs.lifecycle.runtime)
    implementation(libs.lifecycle.viewmodel)
    implementation(libs.media3)
    implementation(libs.navigation)
    implementation(libs.okhttp)
    implementation(libs.serialization)

    testImplementation(libs.junit)
    androidTestImplementation(libs.test.junit)
    androidTestImplementation(libs.test.runner)
    androidTestImplementation(libs.test.uiautomator)
}
