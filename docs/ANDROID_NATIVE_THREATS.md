# Android native threat model

Status: Slice 9. Native backup and hosted FCM are **not** generally available.

This file records threats for the Android Capacitor app, `sync-core`, and
device-session APIs. Mitigations are in code and tests, not in operator hope.

## Threats

| Threat | What an attacker gets | Mitigation |
| --- | --- | --- |
| Lost device | Whoever holds the phone can open the signed-in WebView and the local backup queue | Device secret is in EncryptedSharedPreferences/Keystore. Account revoke and Pause all backup are kill switches. Confirmed remote files stay; local photos are not deleted by the app. |
| Stolen device token | Upload and inbox-read as that user from another client | SHA-256 hashes only at rest. Bearer is not a cookie. Last-used is rate-limited. Revoke or account disable stops the secret. Scope allow-list excludes admin, shares, trash, and connector credentials. |
| Rooted device | Keystore and MediaStore may be readable on that phone | Assume the local device is not a confidentiality boundary against its owner. Server still stores hashes, not secrets. Diagnostics omit filenames, URIs, tokens, and signed URLs. |
| Malicious media provider | Hostile `DISPLAY_NAME`, MIME, or URI | Identity is volume+mediaId, not a filesystem path. Upload display names replace slashes and control characters, fall back for `.` and `..`, and cap UTF-8 length with room for numbered collision suffixes; missing names use `{jobId}.{safeExt}`. Automatic backup tries at most 20 numbered names, then one original-name variant containing the persisted job UUID; it never overwrites on conflict. Both runtimes reserve pending names per owner, storage, and folder so simultaneous phones choose different names before transferring bytes. MIME must be `image/*` or `video/*` without control characters. Server `nameOf` still rejects slashes and controls. |
| Hostile filename/MIME | Path traversal or unexpected content type on the server | Device sanitizes MediaStore display names before sending them; media identity and upload UUIDs remain independent of names. Self-hosted and hosted `nameOf`/`validName` reject `../`, NUL, and slashes. |
| Replayed enrollment | Second activate of a used or expired token | One-use, 5-minute enrollment. Concurrent activate: one 200, one `DEVICE_ENROLLMENT_USED`. |
| Forged push registration | Bind an FCM token to another device session | Device actor may only mutate its own session id. Token stored as hash + cipher. Payload is only `{category, route}`. Self-hosted native push stays unavailable. |
| Unsafe self-hosted origin | Cleartext or host mix-up | Production HTTPS required. Debug cleartext is loopback/private only. Release `networkSecurityConfig` forbids cleartext and trusts system CAs only. No custom `TrustManager`. |
| Server or operator compromise | Stored hashes, encrypted push tokens, library bytes | Device secrets are not in SQLite/D1. Push tokens are not returned. Audit rows use request ids, not secrets. Operator backups of `DATA_DIR` remain sensitive; see `docs/RECOVERY.md`. |

## Kill switches

1. **Pause all backup** on the device cancels WorkManager and leaves media on the phone.
2. **Revoke** (Account → Devices) or native `signOut()` invalidates the device secret. Confirmed files stay in OpenBacky.
3. **Disable the account** rejects further device auth (`DEVICE_ACCOUNT_DISABLED`).

## Correlation and diagnostics

Every API response may carry `X-Request-ID`. Device error JSON includes `requestId`.
Android keeps the last 20 ids. Diagnostic export is counters and codes only: no
filenames, content URIs, tokens, signed URLs, object keys, or email addresses.

## Android backup

`android:allowBackup="false"`. Cloud backup and device-transfer rules exclude the
Keystore credential file, native push prefs, and Room `openbacky-sync.db`. A
restored app cannot clone a live device secret onto a second installation.
