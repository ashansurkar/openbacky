plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
}

fun extInt(name: String) = rootProject.extra[name].toString().toInt()
fun extStr(name: String) = rootProject.extra[name].toString()

android {
    namespace = "app.openbacky.plugin"
    compileSdk = extInt("compileSdkVersion")
    defaultConfig {
        minSdk = extInt("minSdkVersion")
        consumerProguardFiles("consumer-rules.pro")
    }
    testOptions { unitTests.isIncludeAndroidResources = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21)
    }
}

dependencies {
    implementation("androidx.exifinterface:exifinterface:1.4.2")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    testImplementation("junit:junit:${extStr("junitVersion")}")
    testImplementation("androidx.test:core:1.7.0")
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:${extStr("coroutinesVersion")}")
    implementation(project(":sync-core"))
    // Same version as sync-core; the WebView's home-route reads (HomeRouteReads) use it directly.
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation(project(":capacitor-android"))
    implementation("androidx.appcompat:appcompat:${extStr("androidxAppCompatVersion")}")
    implementation("androidx.core:core-ktx:${extStr("androidxCoreVersion")}")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:${extStr("coroutinesVersion")}")
}
