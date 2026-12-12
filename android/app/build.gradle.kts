import java.security.KeyStore

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun extInt(name: String) = rootProject.extra[name].toString().toInt()
fun extStr(name: String) = rootProject.extra[name].toString()

val releaseKeystoreFile = rootProject.file(".release/openbacky-upload.p12")
val releasePasswordFile = rootProject.file(".release/upload-password.txt")
val releaseSigningAvailable = releaseKeystoreFile.isFile && releasePasswordFile.isFile
val releasePassword = if (releaseSigningAvailable) releasePasswordFile.readText().trimEnd('\r', '\n') else ""
val releaseKeyAlias = if (releaseSigningAvailable) {
    val keystore = KeyStore.getInstance("PKCS12")
    releaseKeystoreFile.inputStream().use { keystore.load(it, releasePassword.toCharArray()) }
    keystore.aliases().toList().single { keystore.isKeyEntry(it) }
} else ""

android {
    namespace = "app.openbacky.android"
    compileSdk = extInt("compileSdkVersion")
    testBuildType = providers.gradleProperty("openbacky.testBuildType").getOrElse("debug")
    defaultConfig {
        applicationId = "app.openbacky.android"
        minSdk = extInt("minSdkVersion")
        targetSdk = extInt("targetSdkVersion")
        versionCode = 37
        versionName = "0.4.25"
        testInstrumentationRunner = if (testBuildType == "release") "app.openbacky.android.ReleaseRuntimeTest" else "androidx.test.runner.AndroidJUnitRunner"
        testProguardFiles("test-proguard-rules.pro")
    }
    androidResources {
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
    }
    signingConfigs {
        if (releaseSigningAvailable) {
            create("release") {
                storeFile = releaseKeystoreFile
                storeType = "PKCS12"
                storePassword = releasePassword
                keyAlias = releaseKeyAlias
                keyPassword = releasePassword
            }
        }
    }
    buildTypes {
        debug {
            isDebuggable = true
        }
        release {
            isMinifyEnabled = true
            if (releaseSigningAvailable) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
    testOptions { unitTests.isIncludeAndroidResources = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    packaging {
        resources.excludes += "META-INF/versions/9/OSGI-INF/MANIFEST.MF"
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_21)
    }
}

dependencies {
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.webkit:webkit:${extStr("androidxWebkitVersion")}")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("androidx.appcompat:appcompat:${extStr("androidxAppCompatVersion")}")
    implementation("androidx.coordinatorlayout:coordinatorlayout:${extStr("androidxCoordinatorLayoutVersion")}")
    implementation("androidx.core:core-splashscreen:${extStr("coreSplashScreenVersion")}")
    implementation("androidx.core:core-ktx:${extStr("androidxCoreVersion")}")
    implementation(project(":capacitor-android"))
    implementation(project(":capacitor-app"))
    implementation(project(":capacitor-sync-plugin"))
    implementation(project(":sync-core"))
    testImplementation("org.robolectric:robolectric:4.16")
    testImplementation("junit:junit:${extStr("junitVersion")}")
    androidTestImplementation("androidx.test.ext:junit:${extStr("androidxJunitVersion")}")
    androidTestImplementation("androidx.test.espresso:espresso-core:${extStr("androidxEspressoCoreVersion")}")
    androidTestImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
    if (file("../capacitor-cordova-android-plugins").exists()) {
        implementation(project(":capacitor-cordova-android-plugins"))
    }
}

val capacitorBuild = file("capacitor.build.gradle")
if (capacitorBuild.exists()) {
    apply(from = capacitorBuild)
}

val servicesJson = file("google-services.json")
if (servicesJson.exists() && servicesJson.readText().isNotBlank()) {
    apply(plugin = "com.google.gms.google-services")
}
