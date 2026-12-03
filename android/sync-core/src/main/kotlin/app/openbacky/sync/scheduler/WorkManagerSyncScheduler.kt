package app.openbacky.sync.scheduler

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ListenableWorker
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkInfo
import androidx.work.WorkManager
import app.openbacky.sync.database.SyncDatabase
import app.openbacky.sync.database.SyncDatabaseMigrations
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.state.BackupConstraint
import app.openbacky.sync.state.DefaultSyncSettings
import java.util.concurrent.TimeUnit

class WorkManagerSyncScheduler(
    private val context: Context,
    private val database: SyncDatabase,
    private val workManagerProvider: () -> WorkManager = { WorkManager.getInstance(context.applicationContext) },
    private val notificationsAllowed: () -> Boolean = { BackupNotifier.canPost(context.applicationContext) },
) : SyncScheduler {
    private val workManager: WorkManager get() = workManagerProvider()

    override fun scheduleScan(delayMs: Long) {
        enqueueUnique(SyncWork.SCAN, delayMs, ScanWorker::class.java, BackupConstraints.scanConstraints(readStoredConstraints(database)))
    }

    override fun schedulePeriodicScan() {
        val request = PeriodicWorkRequest.Builder(
            ScanWorker::class.java,
            PeriodicWorkRequest.MIN_PERIODIC_INTERVAL_MILLIS,
            TimeUnit.MILLISECONDS,
        ).setConstraints(BackupConstraints.scanConstraints(readStoredConstraints(database)))
            .setInitialDelay(PeriodicWorkRequest.MIN_PERIODIC_INTERVAL_MILLIS, TimeUnit.MILLISECONDS)
            .addTag(SyncWork.TAG)
            .build()
        workManager.enqueueUniquePeriodicWork(SyncWork.PERIODIC_SCAN, ExistingPeriodicWorkPolicy.UPDATE, request)
        ensureCameraWatch()
    }

    override fun ensureCameraWatch() {
        // A device job limit must not disable periodic reconciliation or transfer of the queue.
        try { CameraChangeJob.arm(context) } catch (_: IllegalStateException) { }
    }

    override suspend fun cameraChanged() {
        // Do not lose a change delivered after a running scan has already queried MediaStore.
        // At most one follow-up is needed while charging/storage constraints are unmet.
        val name = SyncWork.CAMERA_SCAN
        val pending = workManager.getWorkInfosForUniqueWork(name).get()
        if (pending.any { it.state == WorkInfo.State.ENQUEUED || it.state == WorkInfo.State.BLOCKED }) return
        val request = buildRequest(ScanWorker::class.java, 0, BackupConstraints.scanConstraints(readStoredConstraints(database)))
        val policy = if (pending.any { it.state == WorkInfo.State.RUNNING }) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.KEEP
        workManager.enqueueUniqueWork(name, policy, request).result.get()
    }

    override fun cancelPeriodicScan() {
        CameraChangeJob.cancel(context)
        workManager.cancelUniqueWork(SyncWork.CAMERA_SCAN)
        workManager.cancelUniqueWork(SyncWork.PERIODIC_SCAN)
    }

    override fun scheduleTransfer(jobId: String, delayMs: Long) {
        val unique: String = if (delayMs > 0L) SyncWork.transferName(jobId) else SyncWork.TRANSFER
        enqueueUnique(unique, delayMs, TransferWorker::class.java)
    }

    override fun schedulePickedTransfer(jobId: String, delayMs: Long) {
        val unique: String = if (delayMs > 0L) SyncWork.pickedTransferName(jobId) else SyncWork.PICKED_TRANSFER
        val policy: ExistingWorkPolicy = if (delayMs > 0L) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
        workManager.enqueueUniqueWork(
            unique,
            policy,
            buildRequest(PickedTransferWorker::class.java, delayMs, BackupConstraints.PICKED),
        )
    }

    override fun scheduleUserPickedTransfer(jobId: String) {
        val request = buildRequest(PickedTransferWorker::class.java, 0, BackupConstraints.PICKED)
        if (notificationsAllowed()) UserInitiatedPickedWork.mark(request.id)
        workManager.enqueueUniqueWork(
            SyncWork.pickedTransferName(jobId),
            ExistingWorkPolicy.KEEP,
            request,
        )
    }

    override fun cancelTransfer(jobId: String) {
        workManager.cancelUniqueWork(SyncWork.transferName(jobId))
        workManager.cancelUniqueWork(SyncWork.pickedTransferName(jobId))
    }

    override fun cancelAll() {
        CameraChangeJob.cancel(context)
        workManager.cancelAllWorkByTag(SyncWork.TAG)
    }

    override fun constraintDeferred(): Boolean {
        return try {
            listOf(SyncWork.SCAN, SyncWork.TRANSFER).any { name ->
                workManager.getWorkInfosForUniqueWork(name).get()
                    .any { it.state == WorkInfo.State.ENQUEUED }
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun enqueueUnique(
        name: String,
        delayMs: Long,
        worker: Class<out ListenableWorker>,
        constraints: Constraints = BackupConstraints.workConstraints(readStoredConstraints(database)),
    ) {
        val policy: ExistingWorkPolicy = if (delayMs > 0L) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
        workManager.enqueueUniqueWork(name, policy, buildRequest(worker, delayMs, constraints))
    }

    private fun buildRequest(
        worker: Class<out ListenableWorker>,
        delayMs: Long,
        constraints: Constraints = BackupConstraints.workConstraints(readStoredConstraints(database)),
    ): OneTimeWorkRequest {
        val builder = OneTimeWorkRequest.Builder(worker)
            .setConstraints(constraints)
            .addTag(SyncWork.TAG)
        if (delayMs > 0) builder.setInitialDelay(delayMs, TimeUnit.MILLISECONDS)
        return builder.build()
    }
}

internal fun readStoredConstraints(database: SyncDatabase): List<BackupConstraint> {
    return readSettingsColumn(database, "constraints")?.split(',')
        ?.map { it.trim() }
        ?.filter { it.isNotEmpty() }
        ?.mapNotNull { runCatching { BackupConstraint.fromWire(it) }.getOrNull() }
        ?.ifEmpty { null }
        ?: DefaultSyncSettings.VALUE.constraints
}

internal fun readStoredPaused(database: SyncDatabase): Boolean =
    readSettingsColumn(database, "paused").let { it == "1" || it.equals("true", ignoreCase = true) }

internal fun readStoredEnabled(database: SyncDatabase): Boolean =
    readSettingsColumn(database, "enabled").let { it == "1" || it.equals("true", ignoreCase = true) }

private fun readSettingsColumn(database: SyncDatabase, column: String): String? {
    val sql = "SELECT $column FROM sync_settings WHERE id = ?"
    val args = arrayOf(SyncDatabaseMigrations.SETTINGS_ROW_ID)
    return try {
        database.openHelper.writableDatabase.query(sql, args).use { cursor ->
            if (!cursor.moveToFirst() || cursor.isNull(0)) null
            else when (cursor.getType(0)) {
                android.database.Cursor.FIELD_TYPE_INTEGER -> cursor.getInt(0).toString()
                else -> cursor.getString(0)
            }
        }
    } catch (_: Exception) {
        null
    }
}
