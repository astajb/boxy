plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.astajb.boxy"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.astajb.boxy"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "0.1.${System.getenv("GITHUB_RUN_NUMBER") ?: "0"}"
    }

    // Sideload key, committed on purpose so every build can update the last one.
    // It is not a secret. For a Play Store release, use a private key instead.
    signingConfigs {
        create("sideload") {
            storeFile = file("boxy-sideload.keystore")
            storePassword = "boxyboxy"
            keyAlias = "boxy"
            keyPassword = "boxyboxy"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("sideload")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
}
