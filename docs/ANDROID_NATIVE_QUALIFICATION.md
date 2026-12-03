# Android native qualification

Status: Wave 5 checklist. Native backup and hosted FCM are **not** generally available.

Physical-device evidence, live FCM, APK publication, and remote D1 migrations
are operator actions. This file does not authorize them.

## Automated matrix (agents may run)

| Gate | Command | Notes |
| --- | --- | --- |
| Native contracts | `bun test tests/android-native-contracts.test.ts tests/native-sync.test.ts` | Plugin shapes, error codes, diagnostics fixture |
| Device sessions | `bun test tests/device-sessions.test.ts tests/hosted-device-sessions.test.ts` | Both runtimes, including Slice 9 hardening |
| Device push | `bun test tests/device-push.test.ts tests/hosted-device-push.test.ts` | Hosted FCM first; self-hosted unavailable |
| Typecheck | `bun run check` | |
| Kotlin/JVM | `cd android && ./gradlew :sync-core:test` | State, upload, scheduler, push, diagnostics |
| Plugin compile | `cd android && ./gradlew :capacitor-sync-plugin:compileDebugKotlin` | |

Do not run `bun run migrate`, `cf:migrate`, `cf:deploy`, or publish an APK.

## R8 release qualification

Release builds use R8 with `proguard-android-optimize.txt`. Capacitor, Room and
WorkManager provide their reflection keep rules; avoid package-wide keeps.
Resource shrinking remains disabled because native notifications look up their
drawable by name.

Build the signed release and run the smoke tests on a fresh, isolated emulator:

```sh
cd android
./gradlew :app:bundleRelease :app:assembleRelease :app:testReleaseUnitTest :sync-core:test :capacitor-sync-plugin:test
ANDROID_SERIAL=emulator-5584 ./gradlew -Popenbacky.testBuildType=release :app:connectedReleaseAndroidTest
```

Use the serial of your isolated emulator. The release-only platform runner
checks plugin annotations/methods, saved worker class names/constructors and
application startup with Room's generated implementation in the minified APK.
It avoids AndroidX Test's calls into Kotlin helpers that R8 can inline/remove
from the target APK. These checks do not replace the physical matrix below.
Retain the bundle's mapping file and R8 metadata for retracing and Play's
optimisation report. Measure uncompressed `.dex` entries, not APK download size.
An upload candidate also needs a fresh version code; this qualification does
not publish a release or advance the version automatically.

## Instrumented and physical matrix (operator)

Not executed in this checkout. Record evidence before any availability claim.

Operator report, 1 December 2026: automatic backup and one-time uploads worked
on the operator's own phone ahead of the Google Play production release (build
not recorded). That is one device, not this matrix; the Play listing keeps
"currently in beta".

Matrix:

- Lowest supported Android (API 26), Android 13 notification permission, Android 14 selected-media, current target.
- One Pixel/reference device and one OEM with aggressive battery restrictions.
- Full library, selected library, permission denial, revocation, and reselection.
- Unmetered → metered, offline, charging, low battery, low storage, reboot, process kill, force-stop, app update.
- Small image, large image, multi-part video, zero-byte/unavailable source, edited source, large existing-library batch.
- Self-hosted HTTPS, hosted managed storage, each enabled direct connector.
- Album-share push between two accounts, including revoke-before-tap, token rotation, notification denial, logout.
- In-app picked uploads: pick a large video and a PDF from Library, leave the app, lock the phone, and confirm both finish on mobile data with backup set to Wi-Fi only; repeat with process kill mid-transfer, a duplicate name, a Drive/cloud document, and Pause all backup.

`google-services.json` stays out of the repository (gitignored at `android/app/`). Credential setup is in [ANDROID_FCM_SETUP.md](ANDROID_FCM_SETUP.md).

## Rollout

1. Internal/debug build against isolated test accounts.
2. Closed test with automatic backup default-off and diagnostics export.
3. Hosted FCM on synthetic/private albums.
4. Self-hosted sync over operator-controlled HTTPS.
5. Capability discovery plus revoke/pause kill switches.
6. Only then document native backup or push as generally available.

Until step 6 is recorded, product copy must keep the Android app as a preview
capability, not a general-availability feature.

For automatic backup, enable one camera folder and record a photo and a multipart
video with openBacky in the background. Test both Home and removing the task from
Recents. Without reopening it, verify discovery and completion from another signed-in
Library. Interrupt the network after a confirmed part, restore the allowed network,
and check that the same file finishes once. Repeat with backup paused and a folder
deselected; neither should start a new file. Treat an explicit Android force-stop
as a separate case. Check the owner's pending Library tile before completion:
no preview, selection, or download, followed by one normal thumbnail in the destination.
