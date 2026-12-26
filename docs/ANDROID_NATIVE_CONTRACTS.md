# openBacky Android native contracts

Status: locked for implementation

Updated: 2026-10-18

Contract version: 1

This file freezes Slice 0 decisions. Executable fixtures live in
`tests/fixtures/android-native/`. Typed models live in
`src/lib/native-sync-contract.ts`. Later slices must consume these shapes
instead of inventing local variants.

## Local biometric app lock (additive, 2026-10-18)

`AppLock` is an independent activity plugin. `getStatus()` and
`setEnabled({enabled:boolean})` return only `{enabled:boolean,available:boolean}`;
`available` means an enrolled Class 2-or-stronger biometric is currently usable.
An enabled lock remains enabled if availability changes and permits Android
screen-lock fallback. The types live in `native-sync-contract.ts`, with fixtures
in `plugin-responses.json`. Neither method accepts identity material or backup
settings; changing the preference requires native system authentication from an
unlocked, foreground, same-origin page. There is no JavaScript unlock method.

The activity owns cold-start/background protection and a native retry screen,
not the Svelte app. The preference is keyed by canonical configured origin and
persists across account sign-out. Background device credentials, workers, Room,
permissions and sync settings retain their existing behavior. Browser and older
APK clients omit the setting. See `AUTHENTICATION.md` for recovery and physical
device acceptance requirements; browser bridge fixtures do not qualify native
biometric prompts or lifecycle rendering.

## Server discovery and feature negotiation (additive, 2026-12-02)

`GET /api/server-info` is public and uncached in both runtimes. It returns `ServerInfo` from
`src/lib/server-info.ts`: `product`, `edition` (`hosted` or `self-hosted`), `version`, `revision`,
the canonical `origin` the server uses for sign-in checks and device enrollment, the supported
`nativeContract` range, and feature flags (`deviceBackup`, `nativePush`, `passkeys`, `emailSignIn`,
`googleSignIn`). It never contains account data or secrets.

Clients negotiate instead of requiring matching versions: a native feature is offered only when the
app's `ANDROID_NATIVE_CONTRACT_VERSION` is inside the server's range and the matching flag is true;
otherwise the feature is hidden with update guidance. Self-hosted servers report `nativePush: false`.
The self-hosted image records its version and revision in `/app/build-info.json`; a source checkout
reports `package.json`.

The web bundle comes from the server, so `nativeContractCompatible(pluginVersion)` in
`src/lib/native-sync.ts` compares the app's `Capabilities.pluginVersion` with `SERVER_NATIVE_CONTRACT`.
Outside the range, auto-connect is skipped and enrollment fails with "Update openBacky on this phone";
the rest of the app keeps working.

The self-hosted server reports `origin: null` when `PUBLIC_ORIGIN` is unset, because a request's `Host` can
be a proxy-internal name. It answers `/.well-known/assetlinks.json` with 404 even though the web build
contains hosted openBacky's file: a self-hosted domain never delegates links or credentials to the app.

**Hosted-only native sign-in (security boundary).** Native Google sign-in (`googleSignInAllowed`) and
app-mode WebAuthn (`PasskeyWebView.configure`) are enabled only when no custom server is saved. Both would
otherwise let a self-hosted page obtain hosted openBacky credentials: a Google ID token for the hosted
client, or an assertion for `app.openbacky.com` from the app's credential access. In the app, self-hosted
servers use passwords; `passkeysAvailable()` hides passkey UI there. Passkeys still work in a browser.

## Server choice (additive, 2026-12-02)

The app loads the saved server, or the bundled `server.url` (hosted) when nothing is saved, so existing
installs are unchanged. `ServerChoice` in sync-core stores one normalised origin (`openbacky_server`
preferences). `MainActivity` rewrites only `server.url` and `server.cleartext` in a copy of the bundled
Capacitor config. `NativeOriginPolicy.current` binds native sync to the same origin.

- **Picker:** `ServerChoiceActivity` checks `/api/server-info` without following redirects. It falls back
  to `/api/health` for servers from before server-info (401 or 404). It connects to the server's reported
  canonical origin only after confirming openBacky answers there. It refuses a loopback `PUBLIC_ORIGIN`
  reached from another address and an HTTPS address that reports a plain-HTTP origin. Only the editions
  `hosted` and `self-hosted` and a plain version string are shown.
- **Entry points:** it opens from the sign-in page, the "Change server" launcher shortcut and the
  unreachable-server screen, so a broken server can't trap the user.
- **Switching:** `NativeSignOut` (the same teardown as `NativeSync.signOut`) runs first. Then the choice is
  saved and the process restarts, because `SyncRuntime` captures its origin once. A device token can't
  revoke its own session, so a switch while signed in leaves the old server listing the phone until it is
  removed there.
- **Transport:** plain HTTP is allowed only for the exact chosen origin in native sync (`CleartextPolicy`).
  The web app hashes upload parts with `sha256Hex` and creates IDs with `randomUuid`, which fall back when
  a plain-HTTP page has no `crypto.subtle` or `crypto.randomUUID`.
  The network security config allows HTTP and user certificate authorities except for `openbacky.com` and
  its subdomains, which stay HTTPS-only with system authorities. There is no debug-only override.
- **Links:** `AppLinkPolicy.appUrl` maps `openbacky://app/...` routes to the current server. Sign-in tokens
  and `https://app.openbacky.com` links are only honoured on hosted openBacky, never forwarded to a
  self-hosted server.

The UI-only Capacitor plugin `ServerChoice` (`SERVER_CHOICE_PLUGIN_VERSION = 1`) exposes
`current() → {origin, custom, version, homeRoute?}` and `open()`. It never receives sessions or credentials. Builds
without it hide the web link (`src/lib/server-choice.ts`). Fixtures: `plugin-responses.json`
`serverChoice`.

## Home network routes (additive, 2026-12-14)

A self-hosted server may list home-network addresses (`LOCAL_ORIGINS`, see `docs/HOME_NETWORK.md`). The
saved origin stays the identity: credentials, `Origin` headers, cookies and `NativeOriginPolicy` are
unchanged. Only the connection target changes.

- **Learning routes:** `HomeRouteService` in sync-core fetches `GET /api/home-routes` over the public
  HTTPS origin at most every six hours, with one quick attempt and a five-minute wait after a failure.
  `404` and `403 DEVICE_SCOPE_DENIED` mean no home routes. Two services keep separate slots in
  Keystore-backed `openbacky.home.routes` preferences: `SyncRuntime.homeRoutes` learns with the device
  login and only uses `device:` keys, and `SyncRuntime.webHomeRoutes` learns with the WebView's session and
  only uses `session:<member id>.<tag>` keys. `NativeSignOut` clears both, and a refresh or probe already
  running when it does installs nothing.
- **Verifying:** `HomeRouteSelector` probes routes in order only while a non-VPN Wi-Fi or Ethernet
  network is connected (`homeNetworkKey`). It uses no location permission and never reads the Wi-Fi name.
  Each route must answer `/api/home-routes/proof?subject=` with the server's `instanceId` and an HMAC of a
  fresh nonce, under this member's or device's own key. Plain HTTP is allowed only to private hosts
  (`HomeRouteRules`). A verified route is kept for 10 minutes. It is dropped when the network key changes or
  disappears, when a network callback fires, or after a failed native request or a home-listener refusal
  (`X-Openbacky-Route: refused`), which moves traffic back to the public origin for 2 minutes.
- **Using routes:** `DeviceApiClient` picks the route per attempt, so retries fall back, and never sends
  `/api/home-routes` over it. A refused request is resent to the public origin at once. `HomeRouteReads`
  serves the WebView's own `GET`/`HEAD` reads under `/api/` (not `/api/auth/`), only while the top-level
  page is the server's own. It sends only the `openbacky_session` and `openbacky_share_*` cookies plus
  `X-Openbacky-Route: read`, passes `Range` through, and never writes back cookies the route sets. It
  answers null on any failure, refusal or redirect, and for revalidations, since a `WebResourceResponse`
  can't carry a 304. Requests with bodies stay public.
- **Status:** `ServerChoice.current()` adds `homeRoute`, the verified address or null. The You page shows
  "Connected over your home network".

## Versions and module layout

| Item | Value |
| --- | --- |
| Application ID / namespace | `app.openbacky.android` |
| minSdk | 26 (Android 8.0) |
| compileSdk / targetSdk | 36 |
| JVM target | 21 |
| Capacitor | 8.0.0 (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`, `@capacitor/app`) |
| Android Gradle Plugin | 8.13.0 |
| Gradle | 8.14.3 |
| Kotlin | 2.2.20 |
| KSP | 2.2.20-2.0.2 |
| Room | 2.7.2 (`room-runtime` + `room-compiler`; do not add empty `room-ktx`) |
| WorkManager | 2.12.0 (`work-runtime`) |
| Coroutines | 1.10.2 |
| AndroidX Core KTX | 1.17.0 |
| SQLite schema for device sessions | 26 |
| D1 migration | `0033_device_sessions.sql` (schema 33) |
| Room schema | 8 (1 → 2 picked names; 2 → 3 folder rules and organization; 3 → 4 picked album targets; 4 → 5 display status cache; 5 → 6 incremental matching results; 6 → 7 matching fingerprints and catalog cache; 7 → 8 indexed local sources and bounded progress journal) |
| Web output | SvelteKit static `build/`; Capacitor `webDir` is `build` |

Module layout:

```text
android/
├── app/
├── sync-core/
└── capacitor-sync-plugin/
```

`sync-core` must not import Capacitor. The plugin may depend on `sync-core`.
Ignore generated Gradle/Capacitor output under `android/**/build/`,
`.gradle/`, and `android/app/src/main/assets/public/`.

## Product decisions

- One-way device backup. Confirmed openBacky files are independent of device
  media. No background path deletes device media or remote entries.
- Default baseline is media added after backup is enabled. Enqueueing existing
  accessible media is an explicit user action.
- Automatic backup is off until the user enables it and chooses a still-
  authorized destination. One exception (2026-12-26): after a plain sign-out,
  the same account signing back in on the same server gets its own earlier
  choices back (see Auto-connect below).
- Browser/PWA behavior stays supported. Native-only controls stay hidden or
  explained when the plugin is missing.
- Browser logout does not revoke device sessions. Account disable, explicit
  device revoke, and native `signOut()` do.
- Native collaboration push is hosted FCM first. Self-hosted native push is
  disabled until operator-owned credentials or an approved relay exist.
  Browser Web Push and the Inbox continue for both deployments.

## Authentication

Enrollment:

1. Cookie-authenticated `POST /api/device-sessions/prepare` after WebView sign-in.
2. Svelte passes only `{id, token, origin}` into the plugin.
3. Kotlin redeems `POST /api/device-sessions/{id}/activate` with the enrollment
   bearer. No cookies.
4. Kotlin stores the returned device secret in Keystore-backed storage. Room
   never holds secrets.
5. The server stores only SHA-256 hex hashes.

Token rules:

- 32 random bytes, base64url, hashed at rest.
- Enrollment expires in 5 minutes and works once.
- Device secrets last until revoke, account disable, or native sign-out.
- Last-used writes at most once every 6 hours.
- Cap: 10 device sessions per account.
- Header: `Authorization: Bearer <secret>` plus `X-Openbacky: 1`.
- Device responses never set `openbacky_session`.
- Device secrets are not accepted as cookies. Cookies are not accepted as
  device secrets.
- Cookie mutations keep current CSRF/origin checks. Device requests send the
  configured instance origin and must match `PUBLIC_ORIGIN`.
- Production origins must be HTTPS. Debug cleartext is limited to the debug
  build type and loopback/private origins; release builds reject it
  (`DEVICE_CLEARTEXT_DENIED`).
- Native enrollment, saved credentials and Room profiles must match the server
  origin bundled in the APK (scheme, host and effective port). Headless uploads,
  push registration and reboot recovery enforce the same boundary. Missing or
  invalid bundled configuration fails closed. Switching between production and
  staging with retained state stops native work with `DEVICE_ORIGIN_DENIED`;
  explicit native sign-out or a clean reinstall is required before reconnecting.
  Queued jobs are never automatically moved to another server. Local media and
  confirmed remote files are not deleted by the origin guard.

Actor: the same policy boundary as a browser user, with `kind: 'device'` and
the locked scopes. Device credentials may only call the allow-list in
`src/lib/native-sync-contract.ts`. Destination discovery uses
`GET /api/device-sync/destinations`, not connector credential or library
mutation routes.

## Upload protocol

Reuse the existing upload-session API, including server-declared `partSize`,
SHA-256 parts, confirmed offsets, matching replay, signed-part grant plus
confirmation, relay PATCH, and completion that returns the committed entry.
Kotlin must persist the client UUID before `POST /api/uploads`. A changed
source signature stops that revision.

## In-app picked uploads

Library and album uploads started in the Android app use `pickUploads({destination})`
when the device is connected; otherwise, and in browsers, the WebView uploader
remains in charge.

- Opening the app while signed in auto-enrolls a phone that is not connected,
  so picked uploads keep the native background path. Auto-connect never
  enables automatic backup; it only establishes the device session. A stored
  opt-out written by a current-session revoke suppresses auto-connect until the
  user connects again from Device backup, and a successful enrollment clears
  it. A plain sign-out does not opt out, so signing back in reconnects (the
  web app re-arms auto-connect at sign-out); that sign-out revokes this
  phone's server session first, so reconnecting replaces it instead of
  accumulating device sessions.
- Activation returns `deviceSession.accountId`, the account the session acts
  for, and the phone records it with that session. A plain sign-out passes
  `signOut({keepBackup: true})`: before the teardown, native code keeps the
  enabled Auto Backup choices (folders, destination, media types, conditions,
  paused state), plus up to 2,000 Auto Backup uploads not yet committed, in
  app-private preferences under that server-named account and origin, never an
  account the page supplies. This works even when sync had stopped. An
  activation that names the same account on the same origin restores them and
  reports `backupRestored` in its summary; any other activation uses them up.
  The Device backup screen's own connect passes `restoreBackup: false`, because
  it saves fresh choices. A restore that fails part way keeps them for the next
  activation. A revoke (`signOut()`), the server picker, and a session
  activated before servers returned `accountId` keep nothing. The preferences
  file is excluded from cloud backup and device transfer. Sign-out wipes the
  upload history, so restored backup takes the sign-out time as its baseline:
  photos added while signed out are backed up, earlier ones are not uploaded
  twice, and the carried uploads are queued again. Older apps ignore the new
  fields.

- `ACTION_OPEN_DOCUMENT` with persisted read grants. A source whose grant
  cannot be persisted, or whose size is unknown, is skipped, not queued.
- Jobs live in the same Room queue as backup, keyed `picked:<uuid>`, and keep
  the user-visible file name (sanitized to the server's 1–240 byte rule). On
  "name is already in use" they retry as `name (n).ext`; backup names stay
  anonymous.
- `PickedTransferWorker` requires only a network connection and claims only
  picked jobs, so it never bypasses backup constraints. Pause all backup also
  pauses picked uploads; the backup enabled switch does not.
- While automatic backup is enabled and unpaused, an Android JobScheduler
  MediaStore change trigger wakes the constrained scanner without an Activity.
  It re-arms after delivery; the periodic scan also repairs the watch and covers
  missed notifications. Discovery still uses the user's media access, baseline,
  types and folder choices. Android may defer work or suppress it after force-stop.
  Cancelled transfers release their worker claims; due retries are reclaimed
  atomically and reconcile the server-confirmed offset before sending more bytes.
- On Android 15+, the application configures WorkManager to use system scheduling
  without its in-process greedy scheduler. JobScheduler owns execution and the
  background network grant; opening an Activity is not required to keep transfers
  running. Android still controls job timing, quotas, and constraints. Older Android
  versions retain the default scheduler.
- Automatic scans, transfers, retries, and reboot recovery run as ordinary
  constrained WorkManager jobs. They never request a `dataSync` foreground
  service or expedited compatibility service. A picker-started transfer may
  promote its first run while its in-process user-action token is fresh; any
  deferred or restarted run uses ordinary work and the resumable upload queue.
- Destinations are a folder in the device owner's space (`connectorId`,
  `parentId`; both `null` is managed storage root) or exactly one album target
  (`albumId` for an owned or household-shared album, `albumShareId` for a
  received album), never both. Builds report `albumUpload: true` before the
  web app routes album uploads natively; older builds keep the browser
  uploader. Builds advertising `albumPersonalCopy: true` accept an optional
  `alsoSaveToMyStorage` on picked uploads and Android photo-share imports.
  The choice persists with each job and its resumable session. After the album
  original commits, the server copies it to the contributor’s managed root.
  Album targets accept photos and videos only; other picks are
  skipped. The server re-checks the album grant at create, part and complete,
  and a device may only touch album sessions its own account started. A view-only, revoked,
  archived or deleted album fails the job with `GRANT_REVOKED`, never a device
  sign-in error. Folder-share and guest uploads stay browser-only.
- Opening an album or Transfers finishes any of the signed-in user's browser
  uploads whose bytes were all received but whose completion was never sent.
- Responses carry counts only: `{status, accepted, skipped, code?}`. Grants are
  released after completion or cancellation.

## Guided device backup and album import

`folderBackup: true` advertises the additive setup contract. Older APKs show an
update prompt. `listMediaFolders()` returns accessible local folder identities,
paths and photo/video counts. Settings add `sourceFolders` (`null` = all,
including future folders), `preserveFolders`, and `createAlbums`. Legacy settings
migrate to all folders with both organization switches off; existing uploads and
offsets are retained. An explicit `{connectorId:null,parentId:null}` is a valid
managed root, distinct from an unset destination.

Each queued automatic upload freezes its destination and organization. Changes
apply to newly queued media, without moving confirmed files or redirecting
existing jobs. Matching source revisions retain the existing deduplication rule;
changing destination is not an instruction to copy completed backups again.
Each automatic job also retains its source-folder identity, including flat
backups. Narrowing `sourceFolders` cancels pending jobs outside the new selection
before the next scan. Legacy jobs without source identity wait for the next media
scan, which classifies their folder and cancels only those outside the selection.
Uploads already committed on the server keep their album retry. Completed files stay in openBacky, and
one-time picked uploads remain independent of automatic folder selection.

Both runtimes expose narrow device-authorized routes:

- `POST /api/device-sync/target`: accepts the chosen owned destination,
  `sourceKey`, `volume`, relative `path`, `preserveFolders`, and `createAlbums`.
  It creates/reuses deterministic child folders and a matching owned album.
- `POST /api/device-sync/album-item`: the same snapshot plus a confirmed
  `entryId`. It adds an idempotent album reference only after upload completion.

These routes verify the current user, connector access, and every destination
ancestor. They cannot move/delete files, write to another account, contribute to
shares, or choose arbitrary albums. Removed destinations and archived albums
block work. Existing OpenBacky names are retained. Folder/album identity is scoped
to owner, destination and source grouping; same-named folders on different phone
volumes stay distinct. No server schema migration is required.

`pickUploads({destination,picker:'photos'})` opens AndroidX's multiple photo
picker (album tab on supporting Android versions, system fallback otherwise).
It uses persisted grants and the existing picked-transfer queue, independently of
automatic backup settings. The picker exposes selected media, not curated album
identity or a subscription; importing does not create or synchronize the source
album. A repeated explicit import may create another file. Normal automatic
rescans and upload retries remain idempotent.

See [DEVICE_BACKUP_UX.md](DEVICE_BACKUP_UX.md) for the guided defaults and flow.

## Push

- `PUT/DELETE /api/device-sessions/{id}/push`
- Provider discriminator `fcm` plus the current registration token
- Store an idempotency hash and encrypted token; never return the token
- Legacy payload remains `{category:'inbox_changed', route:'/inbox'}`. Optional `kind` is an allowlisted event category; contributions may include bounded decimal `count` (1–10000) and `media` (`photos`, `videos`, `items`). Optional `target` is only `album` or `folder`; omitted or invalid targets use generic shared-content wording. `album-shared` identifies new invitations and `share-access` identifies folder permission changes. Kotlin renders fixed local copy; arbitrary title/body/name/identifier fields are ignored.
- A picked photo selection persists one UUID `notificationBatchId` in its existing job organization metadata and sends it on upload creation. It is not a capability. Retries reuse it; a new selection creates a new ID. No Room schema change.
- One committed batch creates one Inbox entry per recipient and one alert per registered device. Later commits update its count and unread revision. A 60-second quiet period lets quick uploads coalesce; a slow batch may first alert with a partial committed count, while Inbox continues updating.
- Invalid tokens remove the registration
- Delivery jobs exist only after the inbox record commits

## Plugin

Commands acknowledge durable acceptance. Svelte refreshes from `getStatus` /
`listJobs`. Deep links are `/inbox`, `/device-backup` and `/device-cleanup`. Event loss must not
lose work.

## Hardening

Additive Slice 9 shapes: `SYNC_STOPPED`, `exportDiagnostics()`, and
`stopped` on `getStatus`. Release TLS stays system CAs only. Android Auto
Backup stays off and excludes Keystore credentials and Room. See
[ANDROID_NATIVE_THREATS.md](ANDROID_NATIVE_THREATS.md) and
[ANDROID_NATIVE_QUALIFICATION.md](ANDROID_NATIVE_QUALIFICATION.md).

## Transfers overview — additive extension, 2026-10-01

`Capabilities.downloadTracking` is optional and true on the updated Android build.
Older apps keep Android download notifications; the web adapter returns an empty
list and ignored commands. `listDownloads()` returns `{downloads:[{id,name,state,
received,total,createdAt}]}`. States are queued, running, waiting, complete and
failed; total -1 means unknown. `cancelDownload({id})` and `openDownload({id})`
acknowledge accepted/ignored, and only operate on tracked downloads for the
current origin and enrolled device session. Completed files cannot be cancelled. Logout
clears tracking metadata without deleting downloaded files. URLs, cookies, local
paths and session ownership never cross the bridge. Android DownloadManager
continues owning background execution and notifications.

`UploadJobSummary.source` optionally distinguishes media backup from picked
uploads. `SyncStatus.backupCounts` optionally excludes picked jobs, including
completed history; existing counts retain all native jobs. The drawer groups
these separately. No Room, SQLite or D1 schema migration is required.

`SyncStatus.queuedBytes` optionally reports the total file size of all jobs
counted in `counts.queued`, including one-time uploads. It includes discovered
and queued jobs. When the scheduler defers those jobs, they count as waiting
and the queued size is zero. Older apps and totals beyond JavaScript's safe
integer range omit this field.

### Transfer route summaries — additive extension, 2026-10-22 (local)

Upload summaries optionally include `sourceFolder:{id,name}|null` from the
saved organization metadata. The name is the local relative folder label,
including document folders; native URIs and internal source signatures stay in
Android. Missing or malformed metadata produces null. Older apps omit this field
and use neutral source labels.

Transfers groups pending jobs by source folder, source kind and exact destination
(including connector, folder and album identity). Confirmed COMPLETE history
supplies only that route's uploaded total; completed rows stay out of Uploads.
History is cached while the panel is mounted and refreshed when the native
completion count or enrollment changes. Optional `updatedAt` summaries and an
inclusive `JobQuery.updatedAfter` filter let updated Android builds fetch only
changed completion rows, keeping pagination stable on creation time and ID. A
count mismatch falls back to a full refresh, including after clock rollback. Queued includes waiting jobs, with a
separate waiting notice. Finished routes remain visible until the sheet closes.
No Room or server schema change.

## On this phone library

Device backup’s On this phone tab browses accessible MediaStore images and
videos, including existing media outside the automatic-backup selection/baseline.
Library no longer includes local media in its storage picker; old
`/library?storage=device` links redirect to `/device-backup?tab=phone`.
`deviceLibrary` and `deviceTrash` are additive capabilities; older native builds
show update guidance and browser/PWA controls remain hidden. Native methods are
`listDeviceMedia`, `deviceThumbnail`, `openDeviceMedia`, `uploadDeviceMedia`, and
`trashDeviceMedia`, plus `verifyDeviceCopy`. Pages expose media identity, an opaque revision, display
metadata and upload references; content URIs, filesystem paths and credentials
stay native. Thumbnail responses contain bounded JPEG data URLs only.
`deviceThumbnail` accepts an optional `size` pixel edge; newer bridges default to
512, clamp requests to 256–1024, and bound output to the requested edge,
encoding JPEG at quality 88. Older
bridges ignore the additive field. Identity and current revision remain required;
indexed ID queries still read current permissions, pending/trash visibility and
revision metadata. No URI supplied by the web is opened. Gallery/cleanup callers
bound thumbnail concurrency and keep only ephemeral, revision/size-keyed caches.
Local cards appear before remote backup checks and show Checking backup for
pending receipts. Rendering a local image or cached thumbnail never confirms a
backup or authorizes cleanup.

Photos uses the same viewer for device and stored images. Device backup’s On this phone tab uses it when the enrolled bridge advertises `devicePhotoOriginal`. For a device image
without a confirmed stored entry, `NativeSync.prepareDevicePhoto({items:[{id,revision}]})`
returns a one-use ticket for the current foreground, unlocked WebView. The app
intercepts the image request at `https://device-photos.openbacky.invalid/`.
The ticket expires after 30 seconds and is cleared when the activity pauses.
For each original, native code uses the current WebView cookie to check that
`GET /api/device-sessions` lists this enrollment. It rechecks the foreground
WebView, cookie, device session and ticket after that request. MediaStore
permission, revision and raster MIME must also match before the stream opens.
The image lives on a separate origin with no CORS permission and a no-store
response. If the server is unreachable or the original cannot open, the
device-only viewer can still show its local thumbnail. On Android 8 and 9
that thumbnail applies JPEG EXIF rotation and mirroring before display.

The Android photo viewer can open a verified local original for a personal
entry or an album item that belongs to the signed-in account. A foreground
WebView requests the item's `/viewer-local-original` path with
`X-Openbacky-Viewer: local`. The bridge checks the completed backup receipt,
MediaStore revision and permission, active device session and the server's
stored fingerprint for this exact version. It checks the download grant on
the exact album or scoped URL. Stored entries use the server-authorized
thumbnail while verification is pending. The viewer receives the same bytes that passed
the fingerprint check. A miss returns an empty response so the viewer can
apply its normal cache and network policy. Older viewers can still opt in on
the regular download path with `X-Openbacky-Viewer: original`.

An enrolled Android bridge that advertises `deviceVideoPlayback` can supply the
in-app video player in Photos and On this phone. For a device-only selection,
`prepareDeviceVideo({items:[{id,revision}]})` identifies the current MediaStore
video. For a backed-up item, the caller passes its scoped `/viewer-local-original`
API path. Before checking for a local copy, Android verifies the browser account’s
enrollment and, for a stored entry, download access on that route and the existing
backup fingerprint. A completed receipt identifies the candidate. Both calls
return an opaque ticket or `null`.

The media element uses the ticket at `https://device-videos.openbacky.invalid/`.
Android accepts video subrequests there and supports single byte ranges, including
suffix seeks. WebView applies a range's start itself by skipping that many bytes of
any intercepted stream, whatever status the response declares. The video stream
already starts at the requested byte, so it absorbs that skip. Without it, a read
starting at byte N lost N more bytes and camera MP4s never loaded. Each request
checks the foreground unlocked WebView, browser account, enrollment and MediaStore
revision. A backed-up video also requires download access
and an existing fingerprint for the current stored version. Android verifies each
8 MiB block the player needs and serves bytes from that verified block. A detected
change in access, MediaStore revision, or backup contents invalidates the ticket
and stops its open readers. Opening
a video creates no second file. The viewer releases the ticket on navigation or
close, and Android clears it on pause. A local miss for a stored video uses the
regular cloud playback path, preserving the position and playing or paused state.
A device-only video stays on the phone. For a stored video only, the viewer also
uses that cloud path when the phone check takes longer than 10 seconds, or when the
phone stream loads nothing for 10 seconds, stops for 10 seconds while playing, or
has no picture.

`NativeSync.viewerNetwork()` returns `{unmetered:boolean}`. The automatic
cloud upgrade requires unmetered Wi-Fi or Ethernet with Android Data Saver
off. An older bridge without this method leaves cloud originals available
through the manual control.

A completed job links a source revision to a remote entry. The accessible Uploaded status icon
uses that revision and an own-account remote availability/size check.
Filename, size and dates alone are not confirmation. Files without retained
upload provenance remain unconfirmed until explicitly comparing contents; reinstall/index rebuild and uploads through
other paths do not silently become verified matches. Check for existing copy
searches the own-account library across storage by size, ranking filenames and
dates as hints. The action means a possible copy can be searched for, not that
one already exists. Explicit verification downloads
the remote original in bounded 8 MiB ranges and compares SHA-256 chunks against
the full local stream. Native code rechecks the source revision and device session
before storing a completed receipt in the existing organization JSON, with no worker
or schema change. Verification explains connection/data use before downloading.
Provider corruption outside
openBacky is not detected by this availability check.

Manual imports use the existing picked queue without enabling or changing auto
backup. The existing organization JSON stores `localSource` so manual and
automatic uploads can share identity; no Room migration is needed. Concurrent
imports with matching source/destination/layout reuse active work. Manual imports
check the live MediaStore revision during transfer, including same-size edits.
Explicit reuploads can create a new completed copy when an old copy is missing.
`uploadDeviceMedia` requires the device session checked by the foreground UI.
Queue insertion validates both that profile and credential under the same session
lock used by logout/enrollment; the picked source and job are inserted in one Room
transaction. Stale sessions cannot insert or reuse work. Closing On this phone aborts
pending account/download requests and prevents late callbacks from queuing uploads
or saving cleanup intent. Verification receipts use the same session lock.

Device deletion is always an explicit foreground `MediaStore.createTrashRequest`
on Android 11+; there is no permanent-delete fallback on older Android. The native
bridge resolves identities against the current permission-filtered catalog and
rejects changed revisions before Android's confirmation. Direct trash warns about
every file without a confirmed backup and rechecks at confirmation. Upload and
trash remembers only a bounded account/session-bound cleanup intent in local
browser storage, rechecks source/remote availability, and asks for system approval
after uploads finish. Failed, changed or unverifiable files stay on the device;
remote entries are never deleted. Cancelling cleanup does not cancel uploads.
No worker deletes device media in the background.

### Phone favourites on upload

On Android 11 and later, native upload completion reads the source provider's
`is_favorite` flag and sends the optional boolean `favourite` in the completion
body. A true flag adds a personal favourite for the authenticated uploader only
after the entry is committed. Completion retries are idempotent; false or absent
flags never remove an existing cloud favourite. Unsupported or missing provider
metadata leaves the upload unchanged. Some gallery apps keep favourites private
and do not expose this flag. This imports the current mark during upload; it does
not synchronize later gallery changes or backfill already completed uploads.

A gallery metadata change can advance the MediaStore generation. Before creating
another automatic upload for the same item, size, and backup location, Android
can compare the current bytes with the previous entry's SHA-256 chunk digests.
A verified match updates the local receipt to the current revision. Changed
bytes or a missing remote copy follow the normal upload path.

`listJobs` summaries include an additive nullable `name` from the local media
record for both automatic backups and picked uploads. Older bridges may omit it;
the transfer list falls back to a media-type label. Names are local display
metadata only and stay out of diagnostics and push payloads. Upload naming and
remote storage keys are unchanged.

### Instant Backup, file types and queue clearing — 2026-10-20 (local)

`instantFolderBackup` and `documentBackup` are additive capability flags. Older
apps keep their existing picker imports and must update for the new native
folder commands. Automatic settings accept `image`, `video` and `document`;
existing defaults remain photos/videos. Type deselection cancels unfinished
uncommitted automatic jobs of that type and is rechecked atomically at enqueue.

Documents are application/text files from persistently granted
`ACTION_OPEN_DOCUMENT_TREE` roots, including their accessible subfolders. The
scanner never requests all-files access, and a document grant does not confer
photo/video access. Documents keep their names and folder paths, use the normal
streaming uploader and automatic constraints, and do not create photo albums.
Last-modified metadata defines document revisions and the new-items baseline;
providers that omit it cannot reliably advertise new or changed documents.

Instant Backup stores a non-secret setup in origin-local browser preferences,
keyed by the enrolled device session. Losing those preferences requires setup
again. Saving it does not enable automatic backup or scan/enqueue existing files.
The shared four-step wizard configures sources, destination and folder
organization. Files chosen through the system file picker save directly to the
destination; folder organization applies to folder uploads.

`previewFolderUpload({folderId,mediaTypes})` returns `{count,size,revision}` without
source URIs. `uploadFolder` receives that revision, destination, organization
and current device session. Native code re-enumerates the catalog-owned folder,
rejects a changed snapshot, checks the live owner on each insertion and reuses
matching active/completed jobs for the same setup. Whole-folder uploads are not
subject to the system file picker's 100-file selection cap. They use the picked
queue: any connected network, explicitly disclosed in the UI; global pause still
applies. Automatic backup's Wi-Fi/battery constraints remain independent.

`cancelJobs({allUnfinished:true})` traverses all unfinished job pages and preserves
completed files. The UI confirms before clearing and retains an ID-based fallback
for older plugins. Cancelled source revisions are not requeued by the next normal
scan while their cancellation records are retained. An explicit existing-media
request or manual folder upload can add them again. In-flight completion may win
a cancellation race; committed remote files are never deleted.

No Room, SQLite or D1 schema change. Physical Android picker, document-provider
and background-work qualification remains separate from browser and JVM tests.

Existing-media subset requests apply their types and include-existing flag only
to that scan. They never temporarily narrow saved automatic settings, cancel
other types, or mark unqueried media as missing. Explicit existing-media scans
can re-add a cancelled revision while the normal scanner continues to skip it.

### Folder uploaded counts — additive extension, 2026-10-21 (local)

`folderUploadCounts: true` enables optional
`listMediaFolders({destination,deviceSessionId})`. Each folder may include
`uploaded: {images,videos,documents}`; calls without a query retain ordinary
accessible totals. Receipts count distinct current accessible source revisions
with COMPLETE jobs, a remote entry reference and an exact selected destination.
Duplicate receipts count once; queued, changed, inaccessible and other-destination
files do not count. Device session identity is checked before and after counting;
source signatures and organization receipts stay native, with no schema change.

These are historical upload receipts, not a fresh remote existence/content check.
They never authorize cleanup or change the separate foreground remote checks,
account ownership, source revision or Android trash-confirmation requirements.
UI totals follow selected media types. Older bridges, missing uploaded fields
and failed count requests show unavailable rather than zero or indefinite loading.

## Reviewed phone cleanup

The additive `deviceCleanup` capability requires Android 11+. `/device-cleanup`
is an allowlisted native notification route. Cleanup keeps openBacky originals
independent and uses Android's trash request, never permanent deletion.

`DeviceMedia.takenAt` carries MediaStore capture time in milliseconds, or null.
Missing capture/modified dates and recent modifications are excluded. Age is a
positive calendar duration of 1–1200 months (UI years plus 0–11 months), with
month-end clamping and a visible local-calendar cutoff. This metadata extension
changes neither Room nor the upload source signature.

`getDeviceCleanupSettings`, `updateDeviceCleanupSettings` and
`snoozeDeviceCleanup` manage preferences scoped to the native connection.
`cleanupDeviceMedia` takes selected IDs/revisions, the expected device session
and retention months. The native bridge rejects stale sessions, changed rules,
changed source revisions and sources without completed matching receipts before
requesting Android approval. Batches contain at most 100 files; cancellation
stops subsequent batches. The browser verifies current own-account remote
availability and byte size again before every batch. Offline/unavailable backups
never authorize cleanup. The web adapter exposes no cleanup capability.

A low-priority local WorkManager reminder scans completed native receipts daily
and on app resume. Receipt-based reminders invite review; they do not claim that
remote availability has been checked in the background. One notification is
used, unchanged candidate sets are not reposted, changed sets notify at most
weekly, and users can disable or snooze reminders for seven days. No worker can
trash or delete files. Sign-out cancels reminder work and its notification.

The review page reports eligible bytes and actual moved/skipped results. It
never equates bytes moved to Android trash with immediately recovered storage.
Android owns its recycle-bin expiry and restore behavior; openBacky does not
promise a universal retention duration or provide an Empty bin action.

## Incoming shared media

The additive `SharedImport` plugin owns incoming Android content URIs. Its
`getPending` response exposes only an opaque batch ID, count, connected device
session ID and origin; identity fields may be null before native enrollment.
`upload` takes that batch/session and the existing `PickedUploadDestination`.
`cancel` consumes the matching batch without uploading. Repeated/stale requests
cannot consume a newer selection. All bridge calls require the unlocked app and
the configured origin’s `/share-import` page. No source URI or local path crosses
the bridge. The fixture lives under `sharedImport` in `plugin-responses.json`.

## Album links

`https://app.openbacky.com/a/<token>` is an autoVerify App Link, next to `/login`.
`AppLinkPolicy` accepts it only while the app is on hosted openBacky; a custom
server keeps it in the browser. `access-request` (someone asked to see your
album) is a native inbox kind. Push text stays generic and never names the
album or the person; older apps fall back to the default text.

## Sending links

The additive `ShareSheet` plugin has one method, `sendText({text,title?})`. It
opens Android's chooser for an `ACTION_SEND` `text/plain` intent with the text
(at most 2,000 characters) and an optional title (at most 200), and resolves
with `{}` once the chooser has opened. It never attaches files, streams or URI
grants. It works only while the app is unlocked on the configured origin; unlike
`SharedImport`, any page may call it. Apps installed before it existed do not
register it, so the web falls back to the Web Share API or to copying. Builds
whose `getCapabilities` reports `shareSheet: true` run the unlock check and the
chooser on the main thread; 0.4.32 registered the plugin without that capability
and crashed on `WebView.getUrl` from Capacitor's plugin thread, so the web uses the
plugin only when the capability is present. The fixture lives under `shareSheet`
in `plugin-responses.json`.


### Photos timeline queries

Bridges advertising `deviceContentDates` accept
`sort: "content"` and optional `takenFromMs` (inclusive) and `takenUntilMs`
(exclusive) on paged device listings. The range uses capture time with date
added as the fallback and applies before pagination. The default device listing
continues to use date added.

### Phone status display cache (Room 5)

The additive `deviceStatusCache` capability enables `cacheDeviceMediaStatus` and
`listDeviceMedia.cacheAccountId`. The phone stores display hints in Room, scoped
to browser account ID, native origin, device session, source revision and upload
receipt state. Hints expire after 24 hours, are cleared on native disconnect or
profile changes, and never contain credentials or photo bytes. `cachedStatus`
contains only state (`backed-up` or `not-backed-up`), entry ID and check time.
An uploaded hint requires a current completed native receipt. Older bridges omit
these fields and continue fresh verification without persistent display caching.

Cached badges render immediately while background checks refresh them. They do
not populate `verifiedBackup` or authorize cleanup. Trash and upload-and-trash
continue to re-read current source revisions, verify account ownership and check
remote availability before confirmation. Browsing recovery searches the configured
automatic-backup destination and its descendants first, publishes each recovered
match immediately, then searches all owned storage for remaining files. Failed or
partial searches never authorize a duplicate upload.

### Google sign-in (foreground, optional)

`NativeGoogleSignInPlugin` describes the separate `GoogleSignIn` plugin:
`signIn({clientId,nonce})` returns `{credential}` containing a transient Google ID
token; `signOut()` clears Credential Manager selection state after server logout.
Cancellation rejects with `CANCELLED`. No device enrollment or backup credential
changes. The plugin requires the configured HTTPS origin and an unlocked app.
Returning from Google's picker waits up to two minutes for biometric unlock before
delivering a credential, and aborts if the origin changes or the plugin dies.
The server verifies the token and creates the normal browser session. Old APKs
without this plugin retain email-code authentication. The synthetic contract
fixture is `tests/fixtures/android-native/google-sign-in.json`.


### Background uploaded-file matching (Room 6, additive, local 2026-11-08)

The `backgroundMatching` capability adds `checkDeviceBackups({deviceSessionId})`
and `SyncStatus.matching`. Progress contains state, account/origin/session,
checked/total/matched/reused counts, timestamps and a fixed error code. The
bridge never exposes native URIs, credentials or remote storage keys. Optional
`listMediaFolders.matchAccountId` returns uploaded totals from revision-bound
matching results; folders with incomplete or expired results omit their totals.
These totals describe copies anywhere in the signed-in account, not only the
currently selected upload destination. Legacy destination-scoped receipt counts
remain available without the new capability.

A unique WorkManager job is queued after photo/video permission grants and
native enrollment. It is recovered on app resume, reboot/update and after
completed uploads, with a six-hour periodic refresh. Automatic uploads can stay
off. Matching follows the saved Wi-Fi/unmetered preference, never enqueues an
upload and never deletes media. Android controls the actual start time. Resume
requests can skip an unchanged successful scan for 15 minutes; explicit requests
refresh the catalog while still reusing valid per-file results.

Device credentials gain GET `/api/device-sync/matches`,
`/api/device-sync/matches/{id}/{status|fingerprint}` and POST
`/api/device-sync/matches/check`. Both API runtimes enforce
own-account media, current connector grants and hosted household isolation.
Pages contain entry ID, byte size, destination IDs and an opaque catalog
revision. They contain no filename, storage key, URL or credentials. Copy status
checks current provider availability and size; fingerprints use the existing
bounded SHA-256 chunk contract. General entry browsing/downloads remain denied.

Room migration 5 → 6 adds a scoped results table without replacing existing
settings, jobs, receipts or display hints. The worker quickly lists accessible
local metadata and remote metadata, then reuses unchanged source and remote
revisions. Negative results additionally depend on the same-size candidate set.
New/edited sources, removed/edited catalog entries and affected candidate sets
are checked again. Results expire after 24 hours, bounding staleness from
provider changes made outside the catalog. Completed batches of 25 survive
interruption; completion requires stable local and remote manifests. Account,
origin or session changes invalidate the work and results. A previously rejected
receipt cannot authorize a later match by availability alone.

New bridges display cached counts and native progress without starting a second
WebView-wide matching pass. An unsupported (404) catalog switches to the legacy
foreground matcher. The Library cleanup hint uses cached display results only;
opening cleanup and every destructive batch still require fresh ownership,
source-revision and remote-availability checks. Cached hints never populate
`verifiedBackup` or authorize deletion.

### Matching performance caches (Room 7, local 2026-11-08)

Migration 6 → 7 preserves existing results and adds scoped local fingerprints
and a bounded catalog snapshot. A source revision is streamed once to calculate
the SHA-256 identity of its canonical `sha256-8m-v1` chunk manifest. Changed
revisions require a new read. This identity is not the conventional SHA-256 of
the entire file. Account, origin or device-session changes clear these caches.

SQLite migration 40 and D1 migration 0058 add an indexed manifest identity.
New verified upload proofs populate it immediately. Bulk matching can derive
missing identities from existing verified chunk vectors without rereading the
cloud object. Objects without such proofs use the existing fingerprint recovery
route once. A bulk request contains at most 25 opaque batch slots with receipt
revisions or fingerprints, never local media IDs or filenames. Positive results
still check current provider availability, size, storage revision and access;
provider checks run with concurrency bounded to eight. Storage checks only read
storage; each request looks up, decrypts and opens a client for a connector once.
After all storage work, both runtimes recheck ownership and policy for every
proven copy in one query and re-resolve the actor once; any change fails the
request or drops the copy.

For catalogs up to 10,000 entries, a known catalog revision can return an
unchanged response; changed catalogs refresh the snapshot. This is snapshot
reuse, not an entry-level delta feed. Snapshots larger than the local 500,000
character bound are not persisted. Larger server catalogs retain pagination;
subsequent pages use `paged=1` to avoid repeating the bounded snapshot probe.
Older servers keep the existing paged GET/status/fingerprint behavior.

Matching checks cancellation and a local session epoch for every source, then
revalidates credentials at network boundaries and scoped writes. This avoids
Keystore work per cached file while preserving disconnect/account-change
invalidation. Copy diagnostics exposes only whitelisted numeric phase timings
and a session-check count alongside the existing aggregate progress. Intermediate
display status writes are limited to one per 250 ms; Room still checkpoints each
batch and completion always publishes the final totals.

### Matching speed and foreground runs (local 2026-11-17)

A plain WorkManager job is stopped by Android after ten minutes and, under Battery
Saver, waits until the app is visible again. A scan the visible app requests
(`checkDeviceBackups`, permission grants, folder access and enrollment) sets a
one-use, in-process marker valid for 60 seconds. The running or next scan consumes
it and, once the run outlasts a cached pass (1.5 seconds) with files still to check,
promotes itself to a `dataSync` foreground job with its own progress notification.
Such a run is not subject to the ten-minute stop and keeps running under Battery
Saver. A visible request replaces a scan waiting in retry backoff but keeps one that
is running. The six-hour refresh, post-upload requests, retries and boot recovery
never promote, matching the automatic-backup rule; they still pause under Battery
Saver until the app opens. Promotion failure (for example when the app is already in
the background on Android 12+) leaves the scan as ordinary background work.

Local hashing reads up to three files at once on the IO dispatcher. Results,
fingerprints and progress stay in batch order; `hashMs` is wall time across lanes.

Catalogs advertise `prefix: true` when bulk check accepts first-chunk probes:
`{id,size,firstDigest,prefix:true}` for files larger than one 8 MiB chunk, with no
fingerprint or receipt. The result has `entry: null` and `prefix: "none"` only when
every same-size copy in the account scope has a current `sha256-8m-v1` chunk proof
and none shares that first digest; otherwise `"possible"`. A probe can only rule a
copy out; a match still requires the full manifest and the existing availability
checks. Ruled-out files are cached as not backed up under the usual same-size
candidate revision. First-chunk digests are never stored as fingerprints. Older
servers that reject probes (400/404) turn them off for the run. Diagnostics add
`prefixHashMs`, `prefixCheckMs`, `prefixCheckCalls` and `prefixRuledOut`.

### Overall upload progress

`SyncStatus.uploadProgress` is additive. It exposes the persisted current batch ID,
file counts, total files, confirmed bytes and total bytes, plus aggregates by source
folder and destination. Transfers and Device Backup use these same totals. Completed
members contribute their entire size; unfinished members contribute only confirmed
bytes. No filenames, native URIs, credentials or object keys are added to this summary.

Batch membership shares the native notification tracker and survives process death.
Pause, retry and blocked files retain membership; a new batch starts only after all
previous members complete or are cancelled. Cancelling removes that file from the
scope. Additional queued work extends the scope. Those explicit scope changes may
change the percentage; completing a file or restarting cannot reset it. Historical
completion receipts outside the batch are excluded. Old bridges without this field
retain route history in Transfers; Device Backup omits the misleading file-only bar.


Native startup optimization: `updateSettings.scanAfterSave` optionally suppresses the
immediate scan when the caller will immediately invoke `enqueueExisting`. It defaults
to true for existing clients; periodic recovery remains scheduled. Scans serialize,
and unchanged media metadata does not rewrite its observation timestamp. Room 8 adds
an indexed local-source signature and a bounded transactional progress-change journal;
progress totals rebuild after process restart or journal expiry. Neither cache grants
permission to upload, confirm a backup, or delete source media.
