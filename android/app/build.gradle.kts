import java.util.Properties

plugins {
    alias(libs.plugins.android)
    alias(libs.plugins.compose)
    alias(libs.plugins.serialization)
}

val settings =
    Properties().apply {
        val file = rootProject.file(providers.gradleProperty("settings").getOrElse("app.properties"))
        if (file.exists()) file.inputStream().use(::load)
    }

fun setting(name: String, otherwise: String = "") = settings.getProperty(name)?.trim().orEmpty().ifEmpty { otherwise }

// The day of the release and its number on that day, as in Denrei.
val release = "20261230.6"
val (day, number) = release.split(".").map(String::toInt)
require(number in 1..99) { "The version code has two digits for the number of the release" }

android {
    namespace = "me.aresa.chat"
    compileSdk {
        version = release(37) { minorApiLevel = 2 }
    }

    defaultConfig {
        applicationId = "me.aresa.chat"
        minSdk = 26
        targetSdk = 37
        versionCode = day * 100 + number
        versionName = release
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

    signingConfigs {
        create("release") {
            storeFile = file(setting("signing.store", signingConfigs.getByName("debug").storeFile!!.path))
            storePassword = setting("signing.password", "android")
            keyAlias = setting("signing.alias", "androiddebugkey")
            keyPassword = storePassword
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("release")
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
