package app.openbacky.sync.scheduler

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.state.ClaimScope
import app.openbacky.sync.state.NewSyncRun
import app.openbacky.sync.state.UploadJob
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CancellationException
import java.util.UUID

class ScanWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val runtime: SyncRuntime = SyncRuntime.get(applicationContext)
        return try {
            if (runtime.repository.snapshot().stopped) return Result.failure()
            if (readStoredPaused(runtime.database) || !readStoredEnabled(runtime.database)) {
                return Result.success()
            }
            val settings = runtime.repository.getSettings()
            if (settings.paused || !settings.enabled) return Result.success()
            runtime.scheduler.ensureCameraWatch()
            val override = SyncWorkerOverrides.reconcile
            if (override != null) override("workmanager") else runtime.reconciler.reconcile("workmanager")
            if (!isStopped) runtime.scheduler.scheduleTransfer(SyncWork.QUEUE_JOB_ID, 0)
            if (isStopped) {
                recordStop(runtime, "scan")
                Result.retry()
            } else {
                Result.success()
            }
        } catch (error: CancellationException) {
            recordStop(runtime, "scan")
            throw error
        }
    }
}

open class TransferWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {
    protected open val scope: ClaimScope = ClaimScope.ALL
    protected open val userInitiated: Boolean = false

    override suspend fun doWork(): Result {
        val runtime: SyncRuntime = SyncRuntime.get(applicationContext)
        val notifier: BackupNotifier = SyncWorkerOverrides.notifier ?: BackupNotifier(applicationContext)
        return try {
            if (runtime.repository.snapshot().stopped) return Result.failure()
            if (userInitiated) promoteForeground(notifier, runtime)
            val settings = runtime.repository.getSettings()
            if (settings.paused) return Result.success()
            val process = SyncWorkerOverrides.processNext ?: { workerId: String ->
                runtime.engine.processNext(workerId, scope) { _, _ ->
                    val progress = notifier.progress(runtime.repository)
                    if (userInitiated) runCatching { setForeground(notifier.foregroundInfo(progress)) }
                    else notifier.notifyProgress(progress)
                }
            }
            val completed = AtomicBoolean(false)
            coroutineScope {
                (0 until 2).map { lane -> async(Dispatchers.IO) {
                    drain("$id:$lane", { isStopped }, process) { job ->
                        notifier.notifyProgress(notifier.progress(runtime.repository))
                        if (job.state == app.openbacky.sync.state.UploadJobState.COMPLETE) completed.set(true)
                    }
                } }.awaitAll()
            }
            if (completed.get() && !isStopped) runtime.backupMatching.request(force=true)
            notifier.notifyProgress(notifier.progress(runtime.repository))
            if (isStopped) {
                recordStop(runtime, "transfer")
                Result.retry()
            } else {
                Result.success()
            }
        } catch (error: CancellationException) {
            recordStop(runtime, "transfer")
            throw error
        }
    }

    companion object {
        suspend fun drain(
            workerId: String,
            isStopped: () -> Boolean,
            processNext: suspend (String) -> UploadJob?,
            onJob: suspend (UploadJob) -> Unit = {},
        ): Int {
            var processed = 0
            while (!isStopped()) {
                val job = processNext(workerId) ?: break
                processed += 1
                onJob(job)
            }
            return processed
        }
    }
}

class PickedTransferWorker(
    context: Context,
    params: WorkerParameters,
) : TransferWorker(context, params) {
    override val scope: ClaimScope = ClaimScope.PICKED
    override val userInitiated: Boolean = UserInitiatedPickedWork.consume(id)
}

private suspend fun CoroutineWorker.promoteForeground(notifier: BackupNotifier, runtime: SyncRuntime) {
    try {
        setForeground(notifier.foregroundInfo(notifier.progress(runtime.repository)))
    } catch (_: Exception) {
    }
}

private suspend fun CoroutineWorker.recordStop(runtime: SyncRuntime, kind: String) {
    runCatching {
        val reason: String = AndroidStopReasons.name(stopReason)
        runtime.repository.recordRun(
            NewSyncRun(
                id = UUID.randomUUID().toString(),
                reason = kind,
                startedAt = runtime.clock.nowMillis(),
                finishedAt = runtime.clock.nowMillis(),
                diagnostics = mapOf("androidStopReason" to reason),
            ),
        )
    }
}
