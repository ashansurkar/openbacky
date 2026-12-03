package app.openbacky.sync.scheduler

import androidx.work.Constraints
import androidx.work.NetworkType
import androidx.work.WorkInfo
import android.os.SystemClock
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.state.BackupConstraint
import app.openbacky.sync.state.UploadJob
import java.util.UUID

object SyncWork {
    const val TAG: String = "openbacky.sync"
    const val SCAN: String = "openbacky.scan"
    const val CAMERA_SCAN = "openbacky.scan.camera"
    const val PERIODIC_SCAN: String = "openbacky.scan.periodic"
    const val TRANSFER: String = "openbacky.transfer"
    const val PICKED_TRANSFER: String = "openbacky.transfer.picked"
    const val QUEUE_JOB_ID: String = "_"

    fun transferName(jobId: String): String =
        if (jobId.isEmpty() || jobId == QUEUE_JOB_ID) TRANSFER else "$TRANSFER.$jobId"

    fun pickedTransferName(jobId: String): String =
        if (jobId.isEmpty() || jobId == QUEUE_JOB_ID) PICKED_TRANSFER else "$PICKED_TRANSFER.$jobId"
}

/** A picker result can promote only its first run in this process, never a boot restore or retry. */
internal object UserInitiatedPickedWork {
    private const val MAX_AGE_MS: Long = 60_000
    private val pending = mutableMapOf<UUID, Long>()

    @Synchronized fun mark(id: UUID) {
        val now = SystemClock.elapsedRealtime()
        pending.entries.removeAll { now - it.value > MAX_AGE_MS }
        pending[id] = now
    }

    @Synchronized fun consume(id: UUID): Boolean {
        val startedAt = pending.remove(id) ?: return false
        return SystemClock.elapsedRealtime() - startedAt <= MAX_AGE_MS
    }

    @Synchronized fun clear() { pending.clear() }
}

object BackupConstraints {
    /** User-chosen files ignore backup-only constraints but still need a connection. */
    val PICKED: Constraints = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()

    /** Discovery reads MediaStore locally; connection preferences apply when transferring. */
    fun scanConstraints(constraints: List<BackupConstraint>): Constraints =
        workConstraints(constraints.filterNot { it == BackupConstraint.UNMETERED })

    fun workConstraints(constraints: List<BackupConstraint>): Constraints {
        if (constraints.isEmpty()) return Constraints.NONE
        val builder = Constraints.Builder()
        var network: NetworkType = NetworkType.NOT_REQUIRED
        for (constraint in constraints) {
            when (constraint) {
                BackupConstraint.UNMETERED -> network = NetworkType.UNMETERED
                BackupConstraint.CHARGING -> builder.setRequiresCharging(true)
                BackupConstraint.BATTERY_NOT_LOW -> builder.setRequiresBatteryNotLow(true)
                BackupConstraint.STORAGE_NOT_LOW -> builder.setRequiresStorageNotLow(true)
            }
        }
        if (network != NetworkType.NOT_REQUIRED) builder.setRequiredNetworkType(network)
        return builder.build()
    }
}

object AndroidStopReasons {
    fun name(reason: Int): String = when (reason) {
        WorkInfo.STOP_REASON_NOT_STOPPED -> "not_stopped"
        WorkInfo.STOP_REASON_CANCELLED_BY_APP -> "cancelled"
        WorkInfo.STOP_REASON_PREEMPT -> "preempt"
        WorkInfo.STOP_REASON_TIMEOUT -> "timeout"
        WorkInfo.STOP_REASON_CONSTRAINT_BATTERY_NOT_LOW -> "constraint_battery"
        WorkInfo.STOP_REASON_CONSTRAINT_CHARGING -> "constraint_charging"
        WorkInfo.STOP_REASON_CONSTRAINT_CONNECTIVITY -> "constraint"
        WorkInfo.STOP_REASON_CONSTRAINT_DEVICE_IDLE -> "constraint_idle"
        WorkInfo.STOP_REASON_CONSTRAINT_STORAGE_NOT_LOW -> "constraint_storage"
        WorkInfo.STOP_REASON_QUOTA -> "quota"
        WorkInfo.STOP_REASON_BACKGROUND_RESTRICTION -> "background_restriction"
        WorkInfo.STOP_REASON_APP_STANDBY -> "app_standby"
        WorkInfo.STOP_REASON_USER -> "user"
        WorkInfo.STOP_REASON_SYSTEM_PROCESSING -> "system"
        WorkInfo.STOP_REASON_UNKNOWN -> "unknown"
        else -> "android_$reason"
    }
}

internal object SyncWorkerOverrides {
    @Volatile var reconcile: (suspend (String) -> Unit)? = null
    @Volatile var processNext: (suspend (String) -> UploadJob?)? = null
    @Volatile var notifier: BackupNotifier? = null

    fun reset() {
        reconcile = null
        processNext = null
        notifier = null
    }
}
