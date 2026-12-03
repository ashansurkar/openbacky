# openBacky Android native capabilities implementation plan

Status: Slices 0–10 implemented in tree; native backup is not generally available

Updated: 2026-09-18

Locked contracts: [ANDROID_NATIVE_CONTRACTS.md](ANDROID_NATIVE_CONTRACTS.md),
`src/lib/native-sync-contract.ts`, and `tests/fixtures/android-native/`.

Scope: Android-first Capacitor application, Kotlin device services, automatic media backup, and native push

## 1. Outcome

Build an Android application that keeps the existing Svelte interface for the
product experience and adds a durable Kotlin engine for capabilities that a
browser or WebView cannot reliably own:

- Discovering photos and videos through `MediaStore`.
- Persisting a device-local backup queue.
- Uploading in the background with restart-safe resume.
- Applying network, battery, and charging constraints.
- Reporting progress and recoverable failures through Android notifications.
- Receiving native push when the signed-in account has new openBacky inbox
  activity, such as an album being shared with it.

The first release is a **one-way device backup**, not a general two-way sync
system. A successfully uploaded openBacky file becomes independent of its
device source. Deleting or editing device media does not delete or rewrite the
confirmed openBacky original, and deleting an openBacky file does not delete
device media.

This work is separate from the current V1 release gates. It must reuse V1's
authorization, resumable upload, storage ownership, quota, album, notification,
and recovery behavior rather than weakening or duplicating those systems.

## 2. Locked product and architecture decisions

These decisions are the baseline for implementation. Changing one requires a
recorded plan or architecture update before dependent slices proceed.

1. **Keep the Svelte interface.** Gallery, Albums, Search, sharing, Account, and
   most Settings continue to use the existing Svelte application inside
   Capacitor.
2. **Build a reusable pure-Kotlin sync core.** Media discovery, Room state,
   transfer logic, scheduling, credentials, and native notifications must not
   depend directly on Capacitor. A future Jetpack Compose client should be able
   to reuse this module.
3. **Keep the Capacitor plugin thin.** It passes commands, settings, summaries,
   and events. It never carries original media bytes or base64-encoded chunks.
4. **Keep openBacky as the control plane.** The server authorizes every upload,
   selects the destination, reserves quota, allocates object keys, confirms
   provider parts, commits entries, and starts preview work. Android never
   receives durable storage-provider credentials.
5. **Use one upload protocol.** Kotlin reuses the existing upload-session API,
   server-declared part size, SHA-256 part checks, confirmed offsets,
   idempotent replay, direct signed-part flow where offered, and completion
   verification.
6. **Use explicit device authentication.** Background workers do not copy or
   depend on WebView cookies. Device credentials are independently revocable,
   narrowly scoped, stored with Android Keystore, and accepted consistently by
   the self-hosted and hosted APIs.
7. **Make the inbox authoritative.** Native push is a best-effort signal that
   inbox state changed. Opening a notification always fetches current
   authorized state. Revoked or expired access stays revoked even when a stale
   push arrives later.
8. **Preserve deployment alignment.** Device-session and upload behavior must
   match across Bun/SQLite and Cloudflare Worker/D1. A deliberate native-push
   transport difference must be documented because hosted FCM and self-hosted
   delivery have different credential requirements.
9. **Request the least device access.** Manual selection works without broad
   library permission. Automatic backup handles full access, selected-media
   access, denial, and later revocation without pretending inaccessible media
   has been deleted.
10. **Do not mirror deletion.** No background path deletes device media or
    openBacky entries. Any future delete synchronization requires a separate
    threat model, product decision, and plan.

## 3. User-visible first release

A signed-in Android user can:

- Connect the installed app to hosted openBacky or one self-hosted instance.
- Explicitly enable device backup.
- Grant full-library or selected-media access supported by the device.
- Choose images, videos, or both.
- Choose an authorized openBacky storage location and folder.
- Start with media added after enablement, with a separate explicit action to
  enqueue existing accessible media.
- Require an unmetered network, charging, battery-not-low, or a combination.
- Pause and resume discovery and transfer without losing confirmed progress.
- See queued, active, complete, waiting, blocked, and failed counts.
- Retry or cancel unfinished work without deleting source media.
- Receive an honest foreground progress notification for user-visible long
  transfers and concise failure notifications that link to recovery controls.
- Enable native collaboration notifications and open the authoritative Inbox
  when another account shares an album or changes access.
- Review and revoke registered devices from Account settings.

The application must continue to work as the current web/PWA product when the
native plugin is unavailable. Native-only controls stay hidden or explain their
availability without breaking browser behavior.

## 4. Explicit non-goals

- Replacing the Svelte UI with Jetpack Compose.
- Shipping iOS in the first implementation. Keep plugin and server contracts
  portable enough for an iOS engine later.
- Bidirectional file, folder, album, edit, or delete synchronization.
- Automatic folder and additive album creation now follows the approved
  [Device backup setup](DEVICE_BACKUP_UX.md) extension. Automatic deletion and
  propagation of phone renames remain excluded.
- Persistently caching remote private originals on the device.
- Rebuilding local media editing, camera, or system gallery functionality.
- Content deduplication, perceptual hashing, face recognition, object
  recognition, or semantic search.
- Uploading when the current grant, destination, quota, or account state no
  longer authorizes the operation.
- Hiding Android background-execution limitations or claiming an exact backup
  schedule.
- Embedding FCM service credentials, storage credentials, session cookies, or
  provider secrets in the application.
- Making self-hosted native push depend on a central openBacky relay without a
  separate privacy and operations decision.

## 5. Target architecture

```text
Svelte application inside Capacitor
Gallery · Albums · Search · Inbox · Account · Sync settings
                         │
              typed commands and events
                         │
               Capacitor sync plugin
                         │
       ┌─────────────────▼──────────────────┐
       │        Kotlin sync-core module     │
       │                                    │
       │ MediaStore inventory + observer    │
       │ Room queue and confirmed state     │
       │ Device credential store            │
       │ Resumable upload client             │
       │ Scheduler abstraction               │
       │ WorkManager / transfer jobs          │
       │ Android notification coordinator    │
       │ FCM registration and receiver       │
       └─────────────────┬──────────────────┘
                         │ HTTPS
       ┌─────────────────▼──────────────────┐
       │        openBacky control plane     │
       │                                    │
       │ Device-session authentication      │
       │ Authorization and quota            │
       │ Upload-session state               │
       │ Inbox and push delivery jobs       │
       │ Preview dispatch                   │
       └─────────────────┬──────────────────┘
                         │
                Local · R2 · B2 · S3
```

### Authority boundaries

| Concern | Authority |
| --- | --- |
| Account, grants, destination access, quota, committed entries | openBacky API |
| Confirmed upload offset and completion | openBacky API and storage verification |
| Accessible device-media inventory | Android `MediaStore` at the time of access |
| Pending local jobs, retry time, and device constraints | Room |
| Device secret | Android Keystore; only a server-side hash is durable remotely |
| User-facing product content | Svelte application using current APIs |
| Inbox history, unread state, and target availability | openBacky API |
| Push delivery | Best effort only; never authoritative |

### Module boundary

The intended Android source shape is:

```text
android/
├── app/                         Capacitor host and Android resources
├── sync-core/                   Pure Kotlin library
│   ├── auth/
│   ├── database/
│   ├── media/
│   ├── network/
│   ├── notifications/
│   ├── scheduler/
│   └── uploads/
└── capacitor-sync-plugin/       Thin plugin adapter
```

`sync-core` must not import Capacitor classes. The plugin may depend on
`sync-core`; the reverse dependency is forbidden.

## 6. Shared contracts to lock before implementation

Slice 0 must turn these drafts into exact request/response fixtures and typed
client models. Later slices may not invent alternate contracts locally.

### 6.1 Device-session enrollment

The recommended flow is:

1. The user signs in normally in the WebView.
2. Svelte asks the authenticated API to prepare a short-lived, one-use device
   enrollment.
3. Svelte passes only that enrollment value to the native plugin.
4. Kotlin redeems it directly with the API and receives the device secret once.
5. Kotlin stores the secret using Android Keystore-backed storage.
6. The server stores only a token hash and returns ordinary unauthorized state
   after expiry or revocation.

Draft endpoints:

```text
POST   /api/device-sessions/prepare
POST   /api/device-sessions/{id}/activate
GET    /api/device-sessions
DELETE /api/device-sessions/{id}
```

Required properties:

- Enrollment values are random bearer capabilities, hashed at rest, expire in
  minutes, and work once.
- Device secrets are random, hashed at rest, independently revocable, and never
  returned by list endpoints.
- Activation is bound to the intended account and device-session record.
- Device authentication resolves through the same actor and policy boundary as
  a browser request.
- Device authentication is scoped to the minimum background functions:
  destination discovery needed for sync, upload-session operations, native
  push registration, and optionally an inbox refresh. It does not grant setup,
  user administration, connector credential management, sharing mutations, or
  destructive file operations.
- Audit records distinguish a device session without storing its secret.
- Revocation immediately blocks new parts and completion. Already committed
  entries remain ordinary openBacky files.
- Logout cancels native work, unregisters push where reachable, removes local
  credentials, and clears openBacky-controlled native queue metadata without
  deleting device media.

Cookie-authenticated browser mutations retain current CSRF/origin protections.
Bearer-authenticated native requests must not weaken those protections or turn
device credentials into browser cookies.

### 6.2 Upload protocol

The Kotlin uploader reuses:

```text
GET    /api/uploads
POST   /api/uploads
GET    /api/uploads/{id}
PATCH  /api/uploads/{id}
POST   /api/uploads/{id}/parts
POST   /api/uploads/{id}/parts/{partNumber}
POST   /api/uploads/{id}/complete
DELETE /api/uploads/{id}
```

Rules:

- Generate one UUID per local upload revision and persist it before creating the
  server session.
- Accept `partSize` from the server. Do not hard-code an Android-only part size.
- Read a bounded part from `content://`, calculate SHA-256, send it, and advance
  Room state only to the offset confirmed by the API.
- On uncertainty, fetch the session and resume from its confirmed offset.
- Treat replay of an already confirmed matching part as success.
- For a signed provider part, send bytes directly, then call the confirmation
  endpoint. Native networking is not subject to browser CORS, but provider
  confirmation remains mandatory.
- Completion succeeds only when the API returns the committed entry.
- A worker killed between remote part storage and confirmation must retry the
  confirmation/control flow safely.
- Never store or expose provider object keys, version IDs, signed URLs, or
  connector credentials beyond the short operation that needs them.
- Recheck the source signature before each resumed transfer and completion. If
  the accessible source changed size or generation, stop that revision and
  require a new upload ID rather than combining bytes from two revisions.

### 6.3 Native push registration

Draft endpoints:

```text
PUT    /api/device-sessions/{id}/push
DELETE /api/device-sessions/{id}/push
```

The registration contains a provider discriminator and current FCM
registration token. The server stores an idempotency hash plus encrypted token,
binds it to the device session, and never returns the token.

Push payload policy:

- The inbox record is committed before a delivery job exists.
- Payloads contain no names, email addresses, album titles, entry IDs, share
  capabilities, reaction text, filenames, storage details, or thumbnails.
- The initial payload contains only a coarse category such as
  `inbox_changed` and a fixed route such as `/inbox`.
- A tap opens the application and fetches current state. It does not trust a
  push-provided destination.
- Invalid/unregistered FCM tokens remove the subscription.
- FCM token rotation updates the existing device registration.
- Notification denial, provider delay, and delivery failure never block the
  Inbox or the action that created its event.

### 6.4 Plugin contract

The first typed plugin surface should be no larger than:

```ts
type NativeSyncPlugin = {
  getCapabilities(): Promise<Capabilities>;
  getPermissionState(): Promise<PermissionState>;
  requestMediaAccess(options: MediaAccessRequest): Promise<PermissionState>;
  getSettings(): Promise<SyncSettings>;
  updateSettings(patch: SyncSettingsPatch): Promise<SyncSettings>;
  getStatus(): Promise<SyncStatus>;
  listJobs(query: JobQuery): Promise<JobPage>;
  scanNow(): Promise<CommandResult>;
  enqueueExisting(query: ExistingMediaQuery): Promise<CommandResult>;
  pause(): Promise<CommandResult>;
  resume(): Promise<CommandResult>;
  retryJobs(input: JobSelection): Promise<CommandResult>;
  cancelJobs(input: JobSelection): Promise<CommandResult>;
  completeEnrollment(input: Enrollment): Promise<DeviceSessionSummary>;
  signOut(): Promise<CommandResult>;
  addListener('syncStateChanged', listener: (event: SyncEvent) => void): Handle;
};
```

Commands acknowledge durable acceptance, not completion. Svelte refreshes from
`getStatus`/`listJobs` after events and after returning to the foreground. Event
loss must not lose work because events are an optimization over persisted
state.

## 7. Device data model and state machine

Names are illustrative; Slice 3 owns the exact Room schema.

### Local entities

| Entity | Purpose | Important fields |
| --- | --- | --- |
| `SyncProfile` | One configured openBacky account/instance | profile ID, origin, device-session ID, enabled, timestamps |
| `SyncSettings` | User-selected backup policy | media types, baseline time, destination, constraints, paused |
| `MediaRecord` | Last reconciled accessible device item | volume, media ID, URI, generation/modified, size, MIME, bucket, observed state |
| `UploadJob` | Durable work for one media revision | upload UUID, media key, source signature, state, confirmed offset, attempts, next attempt, destination, entry ID |
| `SyncRun` | Bounded scan/transfer run summary | reason, started, finished, counts, sanitized outcome |

The device token and other bearer secrets do not belong in Room.

### Upload states

```text
DISCOVERED
   │
   ▼
QUEUED ───────────────► CANCELLED
   │
   ├──► WAITING_CONSTRAINTS
   ├──► BLOCKED_PERMISSION
   ├──► BLOCKED_AUTH
   ├──► NEEDS_DESTINATION
   ▼
CREATING_SESSION
   ▼
UPLOADING_PARTS
   ▼
COMPLETING
   ▼
COMPLETE
```

Retryable failures retain the last server-confirmed offset and a bounded next
attempt. Permanent source, validation, quota, or authorization failures use a
specific blocked/failed state and require an explicit state change or user
action. A generic exception string is not a state model.

### Media identity

- Do not use filesystem paths as identity or assume one is available.
- Use the `MediaStore` volume plus media ID as the local item key, with
  generation where supported and size/modified time as revision signals.
- Treat IDs and bucket names as untrusted data.
- A changed revision creates a new upload decision; it never resumes into an
  old byte stream.
- A disappeared item is marked unavailable locally. It does not cause a remote
  delete.
- App reinstall loses local history. The default “new media after enablement”
  baseline limits accidental re-upload. Cross-install deduplication is deferred.

## 8. Implementation slices

Each slice has one primary owner, explicit owned paths, an integration contract,
and acceptance checks. Agents should avoid editing paths owned by another live
slice. When a shared file is unavoidable, the coordinating agent sequences the
change or assigns one integration owner.

### Slice 0 — architecture decisions and executable contracts

- **Depends on:** nothing
- **Blocks:** Slices 1–8
- **Primary ownership:** plan/ADR documents and contract fixtures only
- **Status:** complete 2026-09-18. Capacitor 8 / minSdk 26 / SQLite 26 / D1 0033,
  device-bearer scopes, hosted-FCM-only native push, and one-way backup are
  locked. Do not change those keys without a contract revision.

Deliver:

- Confirm supported Android API range, pinned Capacitor/Android Gradle/Kotlin
  versions, application ID, and module layout.
- Confirm the device-enrollment and bearer-auth format, expiry/rotation policy,
  allowed scopes, and logout behavior.
- Confirm self-hosted origin requirements. Production sync should require HTTPS;
  debug-only cleartext allowances must not leak into release configuration.
- Confirm first-release FCM scope: hosted delivery first, with self-hosted native
  push disabled until operator-owned credentials or an approved relay design is
  available. Browser push and the Inbox continue to work for self-hosting.
- Write JSON fixtures for device enrollment, device authentication errors,
  native push registration, upload state, and plugin responses.
- Define shared error codes instead of making Android parse English messages.
- Record the one-way backup, default new-media baseline, and non-mirroring
  deletion decisions.

Acceptance:

- Both runtime implementers and Android implementers can generate typed models
  from or test against the same fixtures.
- No unresolved decision changes database keys, API auth, module boundaries, or
  first-release push deployment.
- The plan names every deliberate hosted/self-hosted difference.

### Slice 1 — Capacitor Android shell and plugin skeleton

- **Depends on:** Slice 0 version and module decisions
- **Can run with:** Slices 2 and 3
- **Status:** complete 2026-09-18. Capacitor 8 host, plugin no-op, web wrapper, and
  `/device-backup` deep link landed. Room/state lives in `sync-core`.

Deliver:

- Add pinned Capacitor dependencies and configuration for the static Svelte
  build.
- Create the Android application, theme, launch assets, notification icons, and
  development build path without modifying generated web output by hand.
- Create `sync-core` and `capacitor-sync-plugin` modules with dependency
  direction enforced.
- Implement a no-op/plugin-capability response and typed TypeScript wrapper.
- Add deep-link handling for fixed internal routes, initially `/inbox` and the
  native sync settings surface.
- Preserve the current web/PWA build and browser runtime behavior.

Acceptance:

- `bun run check` and `bun run build` still pass.
- Android debug compilation succeeds from a clean generated/synced project.
- The installed app opens the existing signed-out and signed-in Svelte flows.
- Browser builds do not reference unavailable native globals.
- A plugin smoke test crosses Svelte → Capacitor → Kotlin → Svelte without
  sending file bytes.

### Slice 2 — device-session API in both runtimes

- **Depends on:** Slice 0 auth contract
- **Can run with:** Slices 1 and 3
- **Primary ownership:** SQLite/D1 migrations, shared auth/policy code, Bun and
  Worker routes, API tests
- **Status:** complete 2026-09-18. Prepare/activate/list/revoke, scoped device
  bearer auth, destination discovery, SQLite 26, and D1 0033 are implemented in
  both runtimes.

Deliver:

- Add forward-only SQLite and D1 records for prepared enrollments and active
  device sessions.
- Add prepare, activate, list, and revoke endpoints with equivalent behavior in
  both runtimes.
- Extend the shared actor boundary to accept narrow device bearer credentials
  without exposing them to browser cookies.
- Add last-used tracking with bounded write frequency rather than a database
  write for every chunk.
- Invalidate device sessions when the account is disabled and on explicit
  revocation. Decide and test the relationship to ordinary browser logout.
- Audit enrollment, activation, and revocation without recording raw tokens.
- Return stable machine-readable auth, scope, expiry, and revocation errors.

Acceptance:

- Raw enrollment/device tokens never appear in database records, logs, API list
  responses, or test snapshots.
- Reuse, expiry, wrong-account activation, forged IDs, disabled accounts, and
  concurrent activation fail closed.
- Device credentials cannot call setup, user administration, connector secret,
  sharing mutation, trash, or permanent-delete endpoints.
- Revocation during chunk upload prevents the next authoritative mutation and
  completion.
- SQLite upgrade and D1 migration fixtures pass; existing browser sessions are
  unaffected.

### Slice 3 — pure Kotlin persistence and sync state machine

- **Depends on:** Slice 0 local contracts
- **Can run with:** Slices 1 and 2
- **Status:** complete 2026-09-18. Room schema 1, locked transitions, compare-and-set
  claims, and Keystore-backed credential interface are in `android/sync-core`.

Deliver:

- Add Room entities, migrations, DAOs, and repositories for profiles, settings,
  media inventory, upload jobs, and run summaries.
- Implement explicit state transitions and compare-and-set claims so duplicate
  workers cannot upload one job concurrently.
- Persist only confirmed offsets and stable retry metadata.
- Store device credentials through an injectable Keystore-backed interface,
  separate from Room.
- Add bounded retention for completed job detail while preserving enough local
  history to avoid re-enqueue during normal app upgrades.
- Provide fake clock, fake scheduler, fake credential store, and in-memory Room
  fixtures for other Android slices.

Acceptance:

- Unit tests cover every allowed/forbidden state transition.
- Recreating repositories after simulated process death reconstructs the same
  actionable queue.
- Two concurrent claimers cannot own the same job.
- Database migrations preserve pending, blocked, and completed mapping state.
- Sanitized diagnostics contain no bearer token, signed URL, object key, or
  original filename by default.

### Slice 4 — MediaStore inventory, permissions, and reconciliation

- **Depends on:** Slices 1 and 3
- **Can run with:** Slice 5 after Room interfaces stabilize
- **Status:** complete 2026-09-18. MediaStore catalog, permission snapshots, baseline,
  and idempotent reconciliation are in `android/sync-core` media.

Deliver:

- Implement image/video queries through `ContentResolver` without filesystem
  path assumptions.
- Support no access, selected access, image-only, video-only, and full accessible
  library states across supported Android versions.
- Do not request media-location permission unless a separately approved feature
  needs unredacted location metadata.
- Register a `ContentObserver` for prompt discovery while treating it only as a
  hint.
- Reconcile at enablement, app foreground, relevant permission change, and
  bounded scheduled intervals. Use MediaStore version/generation signals where
  available.
- Ignore pending/trashed or otherwise unavailable items according to supported
  platform fields.
- Establish the baseline before queuing automatic work. Default to media added
  after backup enablement; expose a separate bounded action for existing media.
- Mark permission/source loss honestly without deleting confirmed openBacky
  entries or treating inaccessible items as user deletion.

Acceptance:

- Instrumented tests cover full, partial, denied, revoked, and reselected access.
- Duplicate scans do not create duplicate upload jobs.
- Process death between discovery and enqueue is idempotent.
- Edited/replaced media creates a new revision decision rather than resuming an
  old stream.
- Removed, trashed, cloud-placeholder, zero-byte, corrupt-metadata, and very
  large items produce bounded, understandable states.
- No test or implementation requires a real filesystem path for media bytes.

### Slice 5 — native resumable upload client

- **Depends on:** Slices 0, 2, and 3
- **Can run with:** Slice 4 using synthetic `content://` sources
- **Status:** complete 2026-09-18. Device HTTP client, SHA-256 streamed parts, relay
  PATCH, hosted direct grant/confirm with relay fallback, and Room-confirmed offsets
  are in `android/sync-core` network/upload.


Deliver:

- Implement device-authenticated API access with strict origin construction,
  timeouts, cancellation, bounded retries, and response-size limits.
- Stream bounded parts from `ContentResolver`; never load a complete large file
  into memory.
- Implement session creation/recovery, SHA-256 part upload, direct signed-part
  transfer and confirmation, relay transfer, completion, and cancellation.
- Treat network failures plus 502/503/504 as retryable with jittered bounded
  backoff. Respect permanent validation, quota, scope, grant, and source errors.
- Reconcile every ambiguous result with the server session before resending.
- Limit active transfers initially to one, with a measured path to two. Scanning
  and hashing must not create unbounded parallel memory or file-descriptor use.
- Emit structured progress based on the server-confirmed offset, not bytes merely
  written to a socket.

Acceptance:

- JVM protocol tests use a fake `ContentProvider` and mock HTTP server for
  interruption before/after each request boundary.
- Integration tests exercise the same fixtures against self-hosted and hosted
  route implementations.
- Process kill after provider upload but before confirmation does not duplicate
  a part or entry.
- Expired session, changed source, revoked grant, removed destination, quota
  exhaustion, checksum mismatch, provider outage, and lost completion response
  reach deterministic states.
- Logs and errors do not expose tokens, signed URLs, object keys, or provider
  response bodies.

### Slice 6 — background orchestration and backup notifications

- **Depends on:** Slices 3–5
- **Can run with:** Slice 7 after plugin status models stabilize
- **Primary ownership:** `android/sync-core/scheduler` and backup notification
  channels
- **Status:** complete 2026-09-18. WorkManager scan/transfer, constraint mapping,
  backup notifications, and reboot reschedule are in `android/sync-core`
  scheduler/notify.

Deliver:

- Use WorkManager for deferrable automatic discovery and transfer work.
- Add an abstraction for immediate user-initiated transfers. Use the appropriate
  Android user-initiated data-transfer mechanism where supported and a qualified
  foreground/WorkManager fallback on earlier supported versions.
- Apply user-selected unmetered-network, charging, battery-not-low, and
  storage-not-low constraints. Label “unmetered network” honestly rather than
  promising a particular transport.
- Make every worker interruptible and reconstructible from Room.
- Add bounded aggregate progress notifications with pause/cancel actions where
  platform rules permit.
- Separate the persistent backup-progress channel from collaboration push.
- Reschedule safely after reboot, app update, constraint change, and system stop.
- Record Android stop reasons where available using sanitized diagnostics.

Acceptance:

- Tests cover constraint gain/loss, cancellation, pause/resume, retry timing,
  duplicate scheduling, reboot reconstruction, and force-stop recovery limits.
- No worker assumes its stop callback will always run.
- A long upload continues or resumes without requiring the WebView to stay open.
- Notifications never claim completion before the server commits the entry.
- Denied notification permission is represented honestly and does not corrupt
  the queue.

### Slice 7 — Capacitor bridge and Svelte native-sync experience

- **Depends on:** Slices 1 and 3; integrates Slices 2, 4–6
- **Can run with:** Slice 8
- **Primary ownership:** plugin adapter, TypeScript wrapper, Svelte native
  settings and status UI
- **Status:** complete 2026-09-18. Capacitor plugin adapter, Svelte device-backup
  settings, Account device sessions, and coalesced status events landed. WorkManager
  execution remains Slice 6.

Before editing UI, follow `docs/UIUX.md`, including accessible permission,
progress and recovery states and reduced-motion support.

Deliver:

- Implement the locked plugin API with paginated job summaries and coalesced
  state-change events.
- Add Account → Device backup settings with clear permission, destination,
  media-type, network, charging, and baseline choices.
- Reuse the server's authorized storage/folder selection patterns. If a chosen
  destination disappears, stop with `NEEDS_DESTINATION`; never silently upload
  to a different storage location.
- Add a compact sync status surface with confirmed progress and clear recovery
  actions.
- Add device-session listing/revocation to Account using server data.
- Keep native controls absent or appropriately explained in normal browsers.
- Deep-link notification taps to `/inbox`; resolve any more specific destination
  only after an authenticated inbox fetch.
- Preserve keyboard, screen-reader, contrast, reduced-motion, and minimum touch
  target behavior.

Acceptance:

- Browser, Capacitor-with-plugin, and missing/failed-plugin states are tested.
- Reloading or closing the WebView does not stop native work or lose status.
- Events may be dropped or coalesced without changing durable behavior.
- UI progress never gets ahead of Room/server-confirmed state.
- Permission, authentication, quota, destination, source, and provider failures
  have distinct plain-language recovery actions.
- Logout cancels work and clears controlled native state without deleting device
  media or confirmed remote entries.

### Slice 8 — native collaboration push

- **Depends on:** Slices 0–2 for auth/contracts
- **Can run with:** Slices 4–7
- **Primary ownership:** generalized push subscription/delivery code, FCM
  adapter, Kotlin messaging service, push tests

This slice can be split between one server agent and one Android agent after the
fixtures and table ownership are locked.

#### Slice 8A — transport-neutral server subscription model

- **Status:** complete 2026-09-18. Device FCM registrations are 1:1 with device
  sessions (`device_push_registrations` / `device_push_jobs`). SQLite 27, D1 0034.
  Browser Web Push is unchanged.

- Preserve current browser Web Push behavior and subscription cleanup.
- Generalize or add subscription records that bind Web Push or FCM delivery to
  the correct user and active browser/device session.
- Continue creating delivery jobs only from committed inbox notifications.
- Encrypt endpoints/tokens at rest and use hashes for idempotent registration.
- Keep delivery leases, bounded attempts, expiry, and invalid-token cleanup.
- Keep the existing account device cap or deliberately revise it with tests.

#### Slice 8B — hosted FCM sender

- **Status:** complete 2026-09-18. Hosted FCM HTTP v1 sends only
  `{category:'inbox_changed', route:'/inbox'}`. Self-hosted native push stays
  `PUSH_UNAVAILABLE`.

- Add an FCM HTTP v1 adapter behind the transport-neutral delivery interface.
- Keep service-account material in hosted secrets only; never in D1, SQLite,
  source control, client configuration, or API responses.
- Send only the minimal payload defined above with a short useful lifetime and
  collapse/coalescing behavior suitable for inbox changes.
- Treat provider success as delivery acceptance, not proof that the user saw or
  acted on the event.
- Use fake transports for automated tests. Live FCM delivery is a separate
  operator qualification step.

#### Slice 8C — Android registration and display

- **Status:** complete 2026-09-18. Hosted FCM register/unregister, hashed token
  refresh, logout DELETE, inbox channel `openbacky.inbox`, and generic
  lock-screen display are in `android/sync-core` push. Self-hosted stays
  `PUSH_UNAVAILABLE`. `POST_NOTIFICATIONS` is requested only from
  `enableCollaborationPush()`, never on first launch.

- Add FCM registration, token refresh, server update, invalidation, and logout
  cleanup to `sync-core`.
- Request Android notification permission contextually when the user enables
  collaboration notifications, not on first launch.
- Add distinct channels for sharing/access and optional broader album activity.
- Display generic lock-screen-safe text. Fetch inbox state on tap/foreground.
- Schedule longer refresh work through the normal scheduler rather than doing
  it inside the short messaging callback.

Initial native-push events:

- Album or folder shared with the account.
- Access role, expiry, export permission, or revocation changed.
- A contribution was added to a collection relevant to the account.
- Backup is blocked and requires user action, using a local notification rather
  than a server collaboration event.

Reactions and high-volume activity remain inbox-only until preference, mute,
and fan-out behavior are measured.

Acceptance:

- Creating an album/account share commits one inbox notification and at most one
  pending job per active registered device.
- Denied permission, missing FCM configuration, stale token, provider outage,
  duplicate delivery, and access revocation do not affect the inbox or share.
- Logout/account disable/revocation prevents future sends to the bound device.
- No push payload or delivery log contains private collection metadata.
- Browser Web Push tests continue to pass unchanged in behavior.
- Hosted/self-hosted availability is accurately reported in UI and docs.

### Slice 9 — security, privacy, and observability hardening

- **Depends on:** functional Slices 2–8
- **Can run with:** late UI polish
- **Primary ownership:** threat model, diagnostics, failure taxonomy, security
  tests
- **Status:** complete 2026-09-18. Threat model, request correlation, redacted
  diagnostics export, pause/revoke kill switches, backup exclusion, and
  fail-closed security tests landed. Native backup is still not generally
  available.

Deliver:

- Document threats for a lost device, stolen device token, rooted device,
  malicious media provider, hostile filename/MIME, replayed enrollment, forged
  push registration, unsafe self-hosted origin, and server/operator compromise.
- Require release HTTPS with normal certificate validation. Do not disable TLS
  validation or implement broad trust-all/self-signed workarounds.
- Add server and Android request correlation without logging filenames, media
  URIs, tokens, signed URLs, object keys, email addresses, or provider secrets
  by default.
- Add bounded diagnostic counters for discovered, queued, confirmed bytes,
  retries by category, blocked states, last successful reconciliation, and push
  registration/delivery health.
- Add an explicit “pause all device backup” control and server-side device
  revocation as operational kill switches.
- Confirm backups, Room contents, Android Auto Backup behavior, screenshots,
  notification previews, and debug reports do not export credentials or private
  originals.
- Ensure local database and credential migrations fail safely without deleting
  device media or claiming unconfirmed uploads succeeded.

Acceptance:

- Security tests cover scope escalation, cross-account device IDs, replay,
  revocation races, origin manipulation, malicious content metadata, and secret
  redaction.
- A diagnostic export is useful without private names or capabilities.
- Android backup/restore cannot clone a valid device credential to a second
  installation.
- Queue corruption or migration failure results in a visible stopped state, not
  silent duplicate upload or data deletion.

### Slice 10 — end-to-end qualification and controlled rollout

- **Depends on:** Slices 1–9
- **Primary ownership:** integration tests, device matrix, release documentation
- **Status:** complete 2026-09-18 for automated gates and the qualification
  checklist. Physical-device matrix, live FCM, APK publish, and remote
  migrations remain operator-only. Do not claim general availability.

Automated matrix:

- Kotlin/JVM state, protocol, and scheduler tests.
- Android instrumented MediaStore, Room migration, permission, deep-link, and
  notification tests.
- Bun API integration tests for device sessions, scoped upload, revocation, and
  push registration.
- Hosted Worker tests for the same policy and D1 migration behavior.
- Existing browser, browser-push, upload, authorization, migration, and build
  suites.
- Clean install and upgrade fixtures for the Android app and both server modes.

Physical-device matrix:

- Lowest supported Android version, Android 13 notification permission,
  Android 14 selected-media access, and the current target Android version.
- At least one Pixel/reference device and one manufacturer with aggressive
  background restrictions.
- Full library, selected library, permission denial, permission revocation, and
  reselection.
- Wi-Fi/unmetered to metered transition, loss of connectivity, charging change,
  low battery, low storage, reboot, process kill, force stop, and app update.
- Small image, large image, video larger than one part, zero-byte/unavailable
  source, edited source, and large existing-library batch.
- Self-hosted local storage, hosted managed storage, and every enabled direct
  connector path qualified for the release.
- Album-share push between two real accounts and devices, including revoked
  access before tap, token rotation, notification denial, and logout cleanup.

Rollout:

1. Internal/debug build against isolated test accounts and storage.
2. Closed test with automatic backup default-off and explicit diagnostics.
3. Hosted FCM qualification with synthetic/private test albums.
4. Self-hosted sync qualification over operator-controlled HTTPS.
5. Gradual availability with server capability discovery and a kill switch.
6. Only then document native backup or push as generally available.

No agent may deploy, apply remote migrations, send real invitations, register
production credentials, or publish an APK without explicit operator approval.

## 9. Dependency graph and parallel build waves

```text
                         Slice 0
                            │
          ┌─────────────────┼─────────────────┐
          ▼                 ▼                 ▼
       Slice 1           Slice 2           Slice 3
     Android shell     Device auth        Room/state
          │                 │                 │
          ├────────────┐    │    ┌────────────┤
          ▼            ▼    ▼    ▼            ▼
       Slice 4      Slice 5     Slice 8     Slice 7
      MediaStore     Upload       Push      Bridge/UI
          └────────────┬───────────┘            │
                       ▼                        │
                    Slice 6 ◄───────────────────┘
                    Scheduling
                       │
                       ▼
                    Slice 9
                    Hardening
                       │
                       ▼
                    Slice 10
                  Qualification
```

Recommended waves:

| Wave | Parallel work | Merge/integration gate |
| --- | --- | --- |
| 0 | Slice 0 only | Contracts and ownership locked |
| 1 | Slices 1, 2, and 3 | Android shell, device actor, and Room interfaces compile/test independently |
| 2 | Slices 4 and 5; Slice 8A/8B server work | Media inventory and uploader pass fixture contracts; migrations integrated by one owner |
| 3 | Slices 6, 7, and 8C | Background end-to-end upload plus push tap-to-inbox works |
| 4 | Slice 9 plus targeted UX correction | Security/diagnostic gates pass |
| 5 | Slice 10 | Release evidence recorded; no unqualified availability claims |

## 10. Multi-agent coordination rules

### Ownership lanes

Use these lanes to minimize merge conflicts:

| Lane | Primary paths | Must coordinate before editing |
| --- | --- | --- |
| Contracts | `docs/ANDROID_NATIVE_PLAN.md`, contract fixtures | Any API or plugin shape |
| Android shell/plugin | Capacitor config, `android/app`, `capacitor-sync-plugin` | Kotlin public interfaces, Svelte wrapper |
| Android core | `android/sync-core` | Room schema and public models |
| Self-hosted API | device routes/auth and SQLite migration code | Shared contract, hosted parity, schema version |
| Hosted API | Worker device routes/auth and D1 migrations | Shared contract, self-hosted parity, migration number |
| Push delivery | shared push abstraction and provider adapters | Existing browser-push behavior, subscription schema |
| Svelte UI | native wrapper and native settings/status components | Plugin types and design guide |
| Qualification | tests, fixtures, checklists | Do not rewrite production contracts to simplify tests |

### Shared-file rules

- One integration owner allocates SQLite schema versions and D1 migration
  numbers. Parallel agents must not independently claim “the next” migration.
- One agent owns each shared auth dispatcher or monolithic Worker route file at
  a time. Other agents provide a patch description or wait for the integration
  boundary rather than racing edits.
- Contract fixtures land before implementations that consume them.
- Public Kotlin and TypeScript models change through one coordinated contract
  patch, not divergent local additions.
- Preserve unrelated worktree changes and never edit generated output in
  `build/`, `.svelte-kit/`, `.wrangler/`, or generated Android build folders.
- A slice may add narrow test helpers, but it must not weaken production policy
  or bypass authorization to make its fixture pass.

### Agent work-package template

Every delegated slice should be given:

```text
Objective:
Owned paths:
Read-only dependencies:
Locked contracts/fixtures:
Explicit non-goals:
Required tests/checks:
Handoff output:
```

Every completing agent reports:

- User-visible and contract behavior implemented.
- Files and migrations changed.
- Tests run and exact results.
- Assumptions or unresolved integration issues.
- Whether hosted/self-hosted behavior is aligned.
- No claim of deployment, live delivery, or physical-device success without
  recorded evidence.

## 11. Global invariants for every slice

- Server authorization, household isolation, connector scope, quota, and live
  grant checks remain authoritative.
- Incomplete uploads never become visible entries.
- A client-reported byte count is not confirmed progress.
- Provider part upload is not confirmed until the control plane verifies it.
- Completion remains idempotent after a lost response.
- Device and push tokens are bearer capabilities: hash or encrypt them as
  appropriate, redact them everywhere, and make them revocable.
- Filenames, display names, MIME values, content URIs, bucket labels, endpoint
  origins, device labels, request bodies, and push tokens are untrusted input.
- Originals are streamed from their source and never rewritten to create a
  preview or normalize metadata.
- Automatic backup never implies remote disaster recovery, device deletion
  protection before confirmation, or end-to-end encryption.
- Background work is durable and interruption-safe; callbacks and push delivery
  are hints, not durable state.
- UI states distinguish waiting, transferring, server-confirmed, processing,
  complete, blocked, and failed.
- Self-hosted and hosted migrations move forward explicitly. Never rewrite an
  applied migration or silently downgrade a database.
- Existing PWA/browser behavior remains supported and tested.

## 12. Definition of done

The Android native capability is complete only when all of the following are
demonstrated:

- An installed release-like application can enroll and revoke a device without
  exposing browser cookies or raw device secrets.
- New accessible media is discovered and uploaded to an explicitly chosen,
  still-authorized destination under configured constraints.
- A multi-part video resumes after process death, device reboot, network loss,
  and an ambiguous response without duplicate entry creation.
- Permission revocation, account revocation, destination removal, quota
  exhaustion, source change, and provider outage stop safely with actionable
  state.
- The WebView can be destroyed throughout the transfer without affecting queue
  correctness.
- A second app account receives a generic album-share notification, opens the
  authoritative inbox, and cannot open a grant revoked before the tap.
- Notification denial and push outage leave the Inbox fully functional.
- Device logout/revocation stops future upload and push use and clears controlled
  local secrets/state without deleting device media or committed files.
- Both runtime suites, Android unit/instrumented tests, current web checks/build,
  migration fixtures, and physical-device acceptance pass.
- Documentation states actual hosted/self-hosted push availability and Android
  background limitations.
- No live deployment, migration, push credential, or app-store publication is
  implied without separate recorded operator action.

## 13. Deferred follow-up candidates

After the first release has real usage evidence, separately consider:

- A Compose UI reusing `sync-core` if WebView performance or product direction
  justifies a second presentation layer.
- iOS implementation behind the same high-level plugin and server contracts.
- User-approved device-folder to openBacky-folder rules.
- Explicit device-album to openBacky-album import, with rename/removal semantics.
- Cross-install duplicate detection or server-side device provenance.
- Per-album notification preferences, mutes, and reaction/activity push.
- A privacy-reviewed native-push option for self-hosted installations.
- User-controlled offline copies of selected remote originals.
- Widgets, Android share targets, camera capture, and richer system integrations.

None of these follow automatically from completing the Android backup and push
plan.
