package app.openbacky.sync.notify

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.scheduler.SyncScheduler
import app.openbacky.sync.scheduler.SyncWork
import app.openbacky.sync.state.JobQuery
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.UploadStateMachine
import kotlinx.coroutines.runBlocking

class BackupActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action: String = intent?.action ?: return
        val pending: PendingResult = goAsync()
        Thread {
            try {
                val runtime: SyncRuntime = SyncRuntime.get(context)
                runBlocking {
                    applyBackupAction(action, runtime.repository, runtime.scheduler, BackupNotifier(context))
                }
            } finally {
                pending.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_PAUSE: String = "app.openbacky.sync.BACKUP_PAUSE"
        const val ACTION_RESUME: String = "app.openbacky.sync.BACKUP_RESUME"
        const val ACTION_CANCEL: String = "app.openbacky.sync.BACKUP_CANCEL"
    }
}

internal suspend fun applyBackupAction(
    action: String,
    repository: SyncRepository,
    scheduler: SyncScheduler,
    notifier: BackupNotifier,
) {
    when (action) {
        BackupActionReceiver.ACTION_PAUSE -> {
            repository.updateSettings(repository.getSettings().copy(paused = true))
            scheduler.cancelAll()
            notifier.notifyProgress(notifier.progress(repository))
        }
        BackupActionReceiver.ACTION_RESUME -> {
            repository.updateSettings(repository.getSettings().copy(paused = false))
            if (repository.hasActionablePicked()) scheduler.schedulePickedTransfer(SyncWork.QUEUE_JOB_ID, 0)
            notifier.dismissPaused()
        }
        BackupActionReceiver.ACTION_CANCEL -> {
            scheduler.cancelAll()
            var cursor: String? = null
            do {
                val page = repository.listJobs(JobQuery(limit = 200, cursor = cursor))
                for (job in page.jobs) {
                    if (UploadStateMachine.isTerminal(job.state)) continue
                    runCatching { repository.transition(job.id, UploadJobState.CANCELLED) }
                }
                cursor = page.nextCursor
            } while (cursor != null)
            notifier.cancel()
            val settings = repository.getSettings()
            if (settings.enabled && !settings.paused) scheduler.schedulePeriodicScan()
        }
    }
}
