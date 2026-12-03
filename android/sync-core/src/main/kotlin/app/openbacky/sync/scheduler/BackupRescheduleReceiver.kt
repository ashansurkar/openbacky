package app.openbacky.sync.scheduler

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.state.SyncSettings
import kotlinx.coroutines.runBlocking

internal object BackupReschedule {
    suspend fun afterBoot(runtime: SyncRuntime, notifier: BackupNotifier? = null) {
        if (runtime.repository.snapshot().stopped) return
        runtime.backupMatching.request()
        val settings: SyncSettings = runtime.repository.getSettings()
        if (settings.paused) {
            runtime.scheduler.cancelPeriodicScan()
            notifier?.notifyProgress(notifier.progress(runtime.repository))
            return
        }
        if (settings.enabled) {
            runtime.scheduler.schedulePeriodicScan()
            runtime.scheduler.scheduleScan(0)
        } else {
            runtime.scheduler.cancelPeriodicScan()
        }
        if (runtime.repository.hasActionablePicked()) runtime.scheduler.schedulePickedTransfer(SyncWork.QUEUE_JOB_ID, 0)
    }
}

/** Re-enqueues scan and picked uploads after reboot or app update. WorkManager also reschedules pending work. */
class BackupRescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action: String = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val pending: PendingResult = goAsync()
        Thread {
            try {
                runBlocking { BackupReschedule.afterBoot(SyncRuntime.get(context), BackupNotifier(context)) }
            } finally {
                pending.finish()
            }
        }.start()
    }
}
