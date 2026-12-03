package app.openbacky.sync.scheduler

import app.openbacky.sync.state.SyncClock
import java.util.concurrent.CopyOnWriteArrayList

enum class ScheduleKind { SCAN, TRANSFER, PICKED_TRANSFER }

data class ScheduledWork(
    val kind: ScheduleKind,
    val jobId: String?,
    val delayMs: Long,
    val scheduledAt: Long,
    val userInitiated: Boolean = false,
)

/** Abstraction over WorkManager / user-initiated transfer. */
interface SyncScheduler {
    fun scheduleScan(delayMs: Long = 0)
    fun schedulePeriodicScan()
    fun ensureCameraWatch() {}
    suspend fun cameraChanged() { scheduleScan() }
    fun cancelPeriodicScan()
    fun scheduleTransfer(jobId: String, delayMs: Long = 0)
    fun schedulePickedTransfer(jobId: String, delayMs: Long = 0)
    fun scheduleUserPickedTransfer(jobId: String)
    fun cancelTransfer(jobId: String)
    fun cancelAll()
    fun constraintDeferred(): Boolean = false
}

class FakeSyncScheduler(private val clock: SyncClock) : SyncScheduler {
    val scheduled: CopyOnWriteArrayList<ScheduledWork> = CopyOnWriteArrayList()
    val cancelledJobIds: CopyOnWriteArrayList<String> = CopyOnWriteArrayList()
    var cancelAllCount: Int = 0
        private set
    var periodicScanScheduled: Boolean = false
        private set

    override fun scheduleScan(delayMs: Long) {
        scheduled += ScheduledWork(ScheduleKind.SCAN, null, delayMs, clock.nowMillis())
    }

    override fun schedulePeriodicScan() { periodicScanScheduled = true }

    override fun cancelPeriodicScan() { periodicScanScheduled = false }

    override fun scheduleTransfer(jobId: String, delayMs: Long) {
        scheduled += ScheduledWork(ScheduleKind.TRANSFER, jobId, delayMs, clock.nowMillis())
    }

    override fun schedulePickedTransfer(jobId: String, delayMs: Long) {
        scheduled += ScheduledWork(ScheduleKind.PICKED_TRANSFER, jobId, delayMs, clock.nowMillis())
    }

    override fun scheduleUserPickedTransfer(jobId: String) {
        scheduled += ScheduledWork(ScheduleKind.PICKED_TRANSFER, jobId, 0, clock.nowMillis(), userInitiated = true)
    }

    override fun cancelTransfer(jobId: String) { cancelledJobIds += jobId }

    override fun cancelAll() {
        cancelAllCount += 1
        periodicScanScheduled = false
        scheduled.clear()
    }
}
