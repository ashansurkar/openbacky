package app.openbacky.sync

import android.content.Context
import android.content.pm.ApplicationInfo
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.auth.KeystoreDeviceCredentialStore
import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.auth.OriginBoundCredentialStore
import app.openbacky.sync.database.SyncDatabase
import app.openbacky.sync.database.SyncDatabaseFactory
import app.openbacky.sync.media.AndroidMediaPermissionReader
import app.openbacky.sync.media.MediaReconciler
import app.openbacky.sync.media.MediaStoreCatalog
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.scheduler.BackupReschedule
import app.openbacky.sync.scheduler.SyncScheduler
import app.openbacky.sync.scheduler.WorkManagerSyncScheduler
import app.openbacky.sync.state.SyncClock
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.SystemSyncClock
import app.openbacky.sync.upload.NativeUploadEngine
import app.openbacky.sync.upload.PickedUploads

/** Process-wide native sync host. Production uses WorkManager; tests inject FakeSyncScheduler. */
class SyncRuntime(
    val context: Context,
    val clock: SyncClock = SystemSyncClock(),
    credentials: DeviceCredentialStore? = null,
    scheduler: SyncScheduler? = null,
    database: SyncDatabase? = null,
    trustedOriginPolicy: NativeOriginPolicy? = null,
) {
    val cleartextAllowed: Boolean =
        context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    /** The user-chosen plain-HTTP server, the only non-TLS origin native sync may reach in release builds. */
    val cleartextOrigin: String? = app.openbacky.sync.server.ServerChoice.cleartextOrigin(context)
    val originPolicy = trustedOriginPolicy ?: NativeOriginPolicy.current(context, cleartextAllowed)
    val credentials: DeviceCredentialStore = OriginBoundCredentialStore(credentials ?: runCatching {
        KeystoreDeviceCredentialStore.create(context)
    }.getOrElse { InMemoryDeviceCredentialStore() }, originPolicy)
    val database: SyncDatabase = database ?: SyncDatabaseFactory.persistent(context)
    val scheduler: SyncScheduler = scheduler ?: WorkManagerSyncScheduler(context, this.database)
    val repository: SyncRepository = SyncRepository(this.database, clock, this.scheduler, this.credentials, originPolicy::requireMatches)
    val catalog = app.openbacky.sync.media.BackupMediaCatalog(context.contentResolver)
    val reconciler: MediaReconciler = MediaReconciler(
        repository,
        catalog,
        AndroidMediaPermissionReader(context),
        clock,
    )
    val sharedSources = app.openbacky.sync.upload.SharedUploadSources(context)
    /** Faster route to a self-hosted server on the same network (docs/HOME_NETWORK.md), learned with the device login. */
    val homeRoutes: app.openbacky.sync.route.HomeRouteService = app.openbacky.sync.route.HomeRouteService.create(context, app.openbacky.sync.route.HomeRouteStore.DEVICE)
    /** The same, learned with the WebView's session for its reads. Kept apart so neither key replaces the other. */
    val webHomeRoutes: app.openbacky.sync.route.HomeRouteService = app.openbacky.sync.route.HomeRouteService.create(context, app.openbacky.sync.route.HomeRouteStore.SESSION)
    /** Auto Backup choices kept through a plain sign-out for the same account's return; no secrets, so plain app-private preferences. */
    val backupResume = app.openbacky.sync.state.BackupResume(
        app.openbacky.sync.auth.SharedPreferencesBackend(context.getSharedPreferences(app.openbacky.sync.state.BackupResume.PREFS_FILE, Context.MODE_PRIVATE)),
        repository, clock,
    )
    private fun releaseSource(uri: android.net.Uri) {
        if (!sharedSources.release(uri)) PickedUploads.releaseGrant(context.contentResolver, uri)
    }
    val engine: NativeUploadEngine = NativeUploadEngine(
        repository = repository,
        resolver = context.contentResolver,
        cleartextAllowed = cleartextAllowed,
        releaseGrant = ::releaseSource,
        cleartextOrigin = cleartextOrigin,
        routes = homeRoutes.selector,
        prepareRoute = { credential ->
            // One quick attempt: a refresh must never hold up an upload, and a failure is retried later.
            homeRoutes.prepare(credential) {
                app.openbacky.sync.network.DeviceApiClient(credential.origin, credential.secret, cleartextAllowed,
                    retry = app.openbacky.sync.network.RetryPolicy(maxAttempts = 1, baseDelayMs = 0, jitter = 0.0),
                    timeouts = app.openbacky.sync.network.HttpTimeouts(connectMs = 5_000, readMs = 10_000, transferReadMs = 10_000),
                    cleartextOrigin = cleartextOrigin)
            }
        },
    )
    val deviceLibrary = app.openbacky.sync.media.DeviceLibrary(repository, catalog, AndroidMediaPermissionReader(context), clock)
    val backupMatching by lazy { app.openbacky.sync.media.DeviceBackupMatching(this) }
    val pickedUploads: PickedUploads = PickedUploads(repository, context.contentResolver, clock, releaseSource = ::releaseSource,
        persistGrant = { sharedSources.owns(it) || PickedUploads.persistReadGrant(context.contentResolver, it) })

    companion object {
        @Volatile private var instance: SyncRuntime? = null

        fun get(context: Context): SyncRuntime {
            instance?.let { return it }
            return synchronized(this) {
                instance ?: SyncRuntime(context.applicationContext).also { instance = it }
            }
        }

        fun installForTests(runtime: SyncRuntime) { instance = runtime }

        fun resetForTests() {
            instance = null
        }
    }

    suspend fun recoverScheduledWork(notifier: BackupNotifier? = null) {
        sharedSources.pruneUnused(database.media().listAll().map { it.uri }.toSet())
        BackupReschedule.afterBoot(this, notifier)
    }
}
