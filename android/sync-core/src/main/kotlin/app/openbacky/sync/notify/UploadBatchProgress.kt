package app.openbacky.sync.notify

import android.content.Context
import app.openbacky.sync.state.*

/** UI and notification progress share persisted batch membership, never the current file alone. */
data class UploadProgressTotals(val counts: SyncCounts, val totalFiles: Int, val confirmedBytes: Long, val totalBytes: Long) {
    companion object {
        fun from(jobs: List<UploadJobSummary>): UploadProgressTotals {
            fun count(vararg states: UploadJobState) = jobs.count { it.state in states }
            return UploadProgressTotals(SyncCounts(
                queued = count(UploadJobState.DISCOVERED, UploadJobState.QUEUED),
                active = count(UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING),
                complete = count(UploadJobState.COMPLETE),
                waiting = count(UploadJobState.WAITING_CONSTRAINTS),
                blocked = count(UploadJobState.BLOCKED_AUTH, UploadJobState.BLOCKED_PERMISSION, UploadJobState.NEEDS_DESTINATION),
                failed = count(UploadJobState.FAILED_RETRYABLE, UploadJobState.FAILED_PERMANENT),
            ), jobs.size,
                jobs.sumOf { if (it.state == UploadJobState.COMPLETE) it.size else it.confirmedOffset.coerceIn(0, it.size) },
                jobs.sumOf { it.size })
        }
    }
}

data class UploadProgressRoute(val source: String, val sourceFolder: UploadSourceFolder?, val destination: SyncDestination?)
data class UploadProgressGroup(val route: UploadProgressRoute, val totals: UploadProgressTotals)
data class UploadBatchProgress(val batchId: String?, val totals: UploadProgressTotals, val groups: List<UploadProgressGroup>) {
    companion object {
        suspend fun read(context: Context, repository: SyncRepository): UploadBatchProgress {
            return BackupBatch(context).progress(repository).progress
        }
    }
}
