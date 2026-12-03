# AndroidX Test's unused ViewCapture helper refers to an optional futures API.
# WorkManager pins the target APK's futures version; these tests never capture views.
# This suppression applies only to the instrumentation APK, not the app.
-dontwarn androidx.concurrent.futures.SuspendToFutureAdapter
