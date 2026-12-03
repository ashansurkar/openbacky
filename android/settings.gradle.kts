pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

include(":app")
include(":sync-core")
include(":capacitor-sync-plugin")

apply(from = "capacitor.settings.gradle")

val cordovaDir = file("capacitor-cordova-android-plugins")
if (cordovaDir.exists()) {
    include(":capacitor-cordova-android-plugins")
    project(":capacitor-cordova-android-plugins").projectDir = cordovaDir
}
