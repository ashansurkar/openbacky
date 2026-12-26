package app.openbacky.sync.server

import android.content.Context
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.download.DownloadTracker
import app.openbacky.sync.media.DeviceCleanup
import app.openbacky.sync.push.NativePushCoordinator

/**
 * Native sign-out: stop every background path and clear the device credential and native state for the
 * current server. Used by the plugin's signOut() and before switching to another server.
 */
object NativeSignOut {
    /** `keepBackup` (a plain sign-out) keeps the Auto Backup choices for the account the server named at
     *  activation, until it signs back in. Without it (a revoke or a server switch) they are forgotten. */
    suspend fun run(context: Context, keepBackup: Boolean = false) {
        val runtime = SyncRuntime.get(context)
        runCatching { runtime.backupResume.signOut(keepBackup) }.onFailure { runCatching { runtime.backupResume.clear() } }
        runCatching { NativePushCoordinator.get(context).clearOnLogout() }
        runtime.scheduler.cancelAll()
        runtime.backupMatching.stop()
        DeviceCleanup(runtime).stop()
        DownloadTracker(context).clear()
        runtime.repository.clearControlledState()
        runtime.homeRoutes.clear()
        runtime.webHomeRoutes.clear()
    }
}

/** For callers without coroutines, such as the server picker; call off the main thread. */
fun NativeSignOut.runBlocking(context: Context) = kotlinx.coroutines.runBlocking { run(context) }
