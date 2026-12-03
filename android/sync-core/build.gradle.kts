plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

fun extInt(name: String) = rootProject.extra[name].toString().toInt()
fun extStr(name: String) = rootProject.extra[name].toString()

android {
    namespace = "app.openbacky.sync"
    compileSdk = extInt("compileSdkVersion")
    defaultConfig {
        minSdk = extInt("minSdkVersion")
        consumerProguardFiles("consumer-rules.pro")
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    sourceSets.getByName("test") {
        resources.srcDir(rootProject.projectDir.resolve("../tests/fixtures/android-native"))
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.isIncludeAndroidResources = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21)
    }
}

ksp {
    arg("room.schemaLocation", "$projectDir/schemas")
}

dependencies {
    implementation("androidx.core:core-ktx:${extStr("androidxCoreVersion")}")
    implementation("androidx.room:room-runtime:${extStr("roomVersion")}")
    ksp("androidx.room:room-compiler:${extStr("roomVersion")}")
    implementation("androidx.work:work-runtime:${extStr("workVersion")}")
    implementation("androidx.work:work-runtime-ktx:${extStr("workVersion")}")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:${extStr("coroutinesVersion")}")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:${extStr("coroutinesVersion")}")
    implementation("androidx.security:security-crypto:1.0.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.firebase:firebase-messaging:24.1.2")
    testImplementation("junit:junit:${extStr("junitVersion")}")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:${extStr("coroutinesVersion")}")
    testImplementation("androidx.room:room-testing:${extStr("roomVersion")}")
    testImplementation("androidx.test:core:1.7.0")
    testImplementation("androidx.work:work-testing:${extStr("workVersion")}")
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
