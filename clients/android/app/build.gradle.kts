import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

fun computeVersionCode(versionName: String): Int {
    val clean = versionName.trim().removePrefix("v").substringBefore('-').substringBefore('+')
    val parts = clean.split('.').mapNotNull { it.toIntOrNull() }
    val major = parts.getOrElse(0) { 1 }
    val minor = parts.getOrElse(1) { 8 }
    val patch = parts.getOrElse(2) { 0 }
    return (major * 10_000) + (minor * 100) + patch
}

val resolvedVersionName = System.getenv("TIMEBOPRINT_VERSION_NAME")
    ?.trim()
    ?.removePrefix("v")
    ?.takeIf { it.isNotEmpty() }
    ?: "2.0.3"

val resolvedVersionCode = System.getenv("TIMEBOPRINT_VERSION_CODE")
    ?.trim()
    ?.toIntOrNull()
    ?: computeVersionCode(resolvedVersionName)

android {
    namespace = "dev.timeboprint"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.timeboprint"
        minSdk = 26
        targetSdk = 35
        versionCode = resolvedVersionCode
        versionName = resolvedVersionName

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    val releaseKeystorePath = System.getenv("TIMEBOPRINT_KEYSTORE_PATH")?.trim().orEmpty()
    val releaseKeystoreFile = if (releaseKeystorePath.isNotEmpty()) File(releaseKeystorePath) else null
    val hasReleaseKeystore = releaseKeystoreFile != null && releaseKeystoreFile.isFile

    signingConfigs {
        create("release") {
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
            if (hasReleaseKeystore) {
                storeFile = releaseKeystoreFile
                storePassword = System.getenv("TIMEBOPRINT_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("TIMEBOPRINT_KEY_ALIAS")
                keyPassword = System.getenv("TIMEBOPRINT_KEY_PASSWORD")
                storeType = System.getenv("TIMEBOPRINT_KEYSTORE_TYPE")?.trim()?.ifEmpty { null } ?: "PKCS12"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            // Use the persistent release keystore when provided (for seamless in-place APK upgrades);
            // fall back to debug signing on local / unconfigured builds so releases never break.
            signingConfig = if (hasReleaseKeystore) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.10.01")
    implementation(composeBom)

    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.6")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.6")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.6")
    implementation("androidx.savedstate:savedstate-ktx:1.2.1")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")

    // Compose Phone + Material3 + Icons
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")

    // Compose for Android TV (10-foot D-pad focus & typography)
    implementation("androidx.tv:tv-material:1.0.0")

    // Networking, JSON, Images, Persistence, QR Scanning
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("androidx.datastore:datastore-preferences:1.1.1")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")

    // Unit Tests
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.9.0")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
