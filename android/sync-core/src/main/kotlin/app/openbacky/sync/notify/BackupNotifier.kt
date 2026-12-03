package app.openbacky.sync.notify

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.ForegroundInfo
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncRepository
import app.openbacky.sync.state.SyncSettings
import app.openbacky.sync.state.UploadJobSummary
import app.openbacky.sync.state.UploadJobState
import java.util.UUID
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

enum class NotificationAccess { GRANTED, DENIED, UNKNOWN }

data class BackupProgress(
    val queued: Int,
    val active: Int,
    val complete: Int,
    val waiting: Int,
    val blocked: Int,
    val failed: Int,
    val confirmedBytes: Long,
    val totalBytes: Long,
    val paused: Boolean,
    val files: List<BackupFileProgress> = emptyList(),
    val batchId: String? = null,
    val fileCount: Int? = null,
    val retryCount: Int? = null,
    val blockedFiles: List<BackupFileProgress>? = null,
) {
    val remaining: Int get() = queued + active + waiting
    val inFlight: Boolean get() = active > 0 || queued > 0 || waiting > 0
    val canClaimBackedUp: Boolean get() = !inFlight && complete > 0 && !paused && blocked == 0 && failed == 0

    companion object {
        val SCANNING: BackupProgress = BackupProgress(1, 0, 0, 0, 0, 0, 0, 0, false)
        val ACTIVE: BackupProgress = BackupProgress(0, 1, 0, 0, 0, 0, 0, 0, false)

        suspend fun from(repository: SyncRepository, batch: BackupBatch): BackupProgress {
            val settings: SyncSettings = repository.getSettings()
            val snapshot=batch.progress(repository)
            val totals=snapshot.progress.totals;val counts=totals.counts
            return BackupProgress(counts.queued,counts.active,counts.complete,counts.waiting,counts.blocked,counts.failed,
                totals.confirmedBytes,totals.totalBytes,settings.paused,snapshot.files,snapshot.progress.batchId,
                totals.totalFiles,snapshot.retries,snapshot.blocked)

        }
    }
}

data class BackupFileProgress(val state: UploadJobState, val confirmedBytes: Long, val totalBytes: Long, val mime: String?, val errorCode: NativeErrorCode? = null)

/** Keeps the notification's current run separate from lifetime Room totals, including across worker restarts. */
class BackupBatch(context: Context) {
    private val preferences = context.getSharedPreferences("backup_notification_batch", Context.MODE_PRIVATE)

    internal suspend fun read(load: suspend (Set<String>) -> List<UploadJobSummary>): Pair<List<UploadJobSummary>, String?> = readLock.withLock {
        select(load(ids()))
    }

    internal data class Snapshot(val progress:UploadBatchProgress,val files:List<BackupFileProgress>,val retries:Int,val blocked:List<BackupFileProgress>)
    internal suspend fun progress(repository:SyncRepository): Snapshot = readLock.withLock {
        var running=synchronized(lock) { caches[repository] }
        val changes=repository.progressChanges(running?.revision,running?.jobs?.keys ?: ids())
        if(changes.reset || running == null) {
            val (selected,id)=select(changes.jobs)
            running=RunningUploadProgress(changes.revision,id).also { value -> selected.forEach(value::put) }
        } else {
            val wasFinished=running.finished
            val starts=wasFinished && changes.jobs.any { it.state != UploadJobState.COMPLETE && it.state != UploadJobState.CANCELLED }
            var membershipChanged=starts
            if(starts) { running.clear();running.batchId=UUID.randomUUID().toString() }
            for(id in changes.removed) if(id in running.jobs) { running.remove(id);membershipChanged=true }
            for(job in changes.jobs) {
                val member=job.id in running.jobs
                if(job.state==UploadJobState.CANCELLED) {
                    if(member) {running.remove(job.id);membershipChanged=true}
                } else if(member || job.state!=UploadJobState.COMPLETE) {
                    if(!member)membershipChanged=true
                    running.put(job)
                }
            }
            if(running.jobs.isEmpty())running.batchId=null
            if(membershipChanged || wasFinished!=running.finished) synchronized(lock) {
                val edit=preferences.edit().putBoolean("finished",running.finished).putString("batch_id",running.batchId)
                if(membershipChanged)edit.putStringSet("ids",running.jobs.keys.toSet())
                if(starts)edit.putBoolean("completion_notified",false)
                edit.commit()
            }
            running.revision=changes.revision
        }
        synchronized(lock) { caches[repository]=running }
        Snapshot(running.view(),running.preview(),running.retries(),running.blocked())
    }

    fun ids(): Set<String> = synchronized(lock) { preferences.getStringSet("ids", emptySet())?.toSet().orEmpty() }

    fun select(jobs: List<UploadJobSummary>): Pair<List<UploadJobSummary>, String?> = synchronized(lock) {
        caches.clear()
        val available = jobs.filter { it.state != UploadJobState.CANCELLED }
        val pending = available.filter { it.state != UploadJobState.COMPLETE }
        val previous = preferences.getStringSet("ids", emptySet())?.toSet().orEmpty()
        val finished = preferences.getBoolean("finished", true)
        val ids = when {
            pending.isNotEmpty() && finished -> pending.mapTo(mutableSetOf()) { it.id }
            pending.isNotEmpty() -> previous + pending.map { it.id }
            else -> previous
        }
        val selected = available.filter { it.id in ids }
        // Retryable, blocked and failed files still belong to this batch when resumed.
        val nowFinished = selected.isNotEmpty() && selected.all { it.state == UploadJobState.COMPLETE }
        val startsBatch = pending.isNotEmpty() && finished
        val batchId = if (selected.isEmpty()) null else if (startsBatch) UUID.randomUUID().toString()
            else preferences.getString("batch_id", null) ?: UUID.randomUUID().toString()
        // Legacy completed batches were already announced; active legacy batches still get their result.
        val completionNotified = if (startsBatch) false else preferences.getBoolean("completion_notified", finished)
        preferences.edit().putStringSet("ids", if (selected.isEmpty()) emptySet() else ids)
            .putBoolean("finished", selected.isEmpty() || nowFinished)
            .putString("batch_id", batchId).putBoolean("completion_notified", completionNotified).commit()
        selected to batchId
    }

    fun notifyCompletionOnce(batchId: String?, post: () -> Unit) = synchronized(lock) {
        if (batchId != null && (preferences.getString("batch_id", null) != batchId ||
                preferences.getBoolean("completion_notified", true))) return@synchronized
        post()
        if (batchId != null) preferences.edit().putBoolean("completion_notified", true).commit()
    }

    companion object { private val lock = Any(); private val readLock = Mutex(); private val caches=java.util.WeakHashMap<SyncRepository,RunningUploadProgress>() }
}

object BackupNotificationCopy {
    const val CHANNEL_BACKUP: String = "openbacky.backup"
    const val CHANNEL_INBOX: String = "openbacky.inbox"

    private fun retries(progress: BackupProgress): Int = progress.retryCount ?: progress.files.count { it.state == UploadJobState.FAILED_RETRYABLE }
    private fun needsReview(progress: BackupProgress): Boolean = progress.blocked > 0 || progress.failed > retries(progress)

    fun title(progress: BackupProgress): String = when {
        progress.paused -> "Uploads paused"
        progress.active > 0 -> "Uploading files"
        progress.waiting > 0 -> "Waiting to upload"
        progress.queued > 0 -> "Uploads queued"
        needsReview(progress) -> "Uploads need attention"
        progress.failed > 0 -> "Uploads will retry"
        progress.canClaimBackedUp -> "Backup finished"
        else -> "Device backup"
    }

    fun text(progress: BackupProgress): String {
        if (progress.paused) return "Uploads and automatic backup are paused. Resume when ready."
        if (progress.inFlight) {
            val status = when {
                progress.active > 0 -> "${progress.remaining} remaining" + if (progress.totalBytes > 0) " · ${percent(progress.confirmedBytes, progress.totalBytes)}% uploaded" else ""
                progress.waiting > 0 -> "Waiting for connection or device conditions."
                else -> "${progress.queued} ${if (progress.queued == 1) "file" else "files"} queued."
            }
            val issues = progress.blocked + progress.failed
            return status + if (issues > 0) " · $issues ${if (issues == 1) "file needs" else "files need"} attention. Open Device backup." else ""
        }
        if (progress.blocked > 0) {
            val blocked = progress.blockedFiles ?: progress.files.filter { it.state in setOf(UploadJobState.BLOCKED_AUTH,UploadJobState.BLOCKED_PERMISSION,UploadJobState.NEEDS_DESTINATION) }
            val recovery = blocked.map { fileStatus(it, false) }.distinct().singleOrNull()
            return "${progress.blocked} ${if (progress.blocked == 1) "file needs" else "files need"} attention. ${recovery ?: "Open Device backup to review."}"
        }
        if (progress.failed > 0) return if (needsReview(progress))
            "${progress.failed} ${if (progress.failed == 1) "file did" else "files did"} not upload. Open Device backup to review."
            else "${progress.failed} ${if (progress.failed == 1) "file will" else "files will"} retry automatically."
        if (progress.canClaimBackedUp) return "${progress.complete} ${if (progress.complete == 1) "item" else "items"} backed up"
        return "No uploads in progress."
    }

    fun fileKind(mime: String?): String = when {
        mime?.startsWith("video/") == true -> "Video"
        mime?.startsWith("image/") == true -> "Photo"
        mime == "application/pdf" || mime?.startsWith("text/") == true || mime?.contains("officedocument") == true || mime == "application/msword" || mime?.startsWith("application/vnd.oasis.opendocument") == true -> "Document"
        else -> "File"
    }

    fun fileStatus(file: BackupFileProgress, paused: Boolean): String {
        if (paused && file.state == UploadJobState.FAILED_RETRYABLE) return "Retry paused"
        if (paused && file.state in listOf(UploadJobState.DISCOVERED, UploadJobState.QUEUED, UploadJobState.CREATING_SESSION,
                UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING, UploadJobState.WAITING_CONSTRAINTS)) return "Paused"
        return when (file.state) {
            UploadJobState.COMPLETE -> "Backed up"
            UploadJobState.BLOCKED_AUTH -> "Reconnect this phone in Device backup."
            UploadJobState.BLOCKED_PERMISSION -> "Allow file access in Device backup."
            UploadJobState.NEEDS_DESTINATION -> "Choose available storage in Device backup."
            UploadJobState.FAILED_RETRYABLE -> "Will retry automatically"
            UploadJobState.FAILED_PERMANENT -> when (file.errorCode) {
                NativeErrorCode.MEDIA_UNAVAILABLE, NativeErrorCode.UPLOAD_SOURCE_CHANGED -> "File changed or is unavailable. Review in Device backup."
                NativeErrorCode.UPLOAD_QUOTA_EXCEEDED -> "Storage is full. Review in Device backup."
                else -> "Upload failed. Review in Device backup."
            }
            UploadJobState.WAITING_CONSTRAINTS -> "Waiting for connection or device conditions"
            UploadJobState.DISCOVERED, UploadJobState.QUEUED -> "Queued"
            UploadJobState.CREATING_SESSION -> "Preparing upload"
            UploadJobState.COMPLETING -> "Finishing upload"
            UploadJobState.UPLOADING_PARTS -> if (file.totalBytes > 0) "${percent(file.confirmedBytes, file.totalBytes)}% uploaded" else "Uploading"
            UploadJobState.CANCELLED -> "Cancelled"
        }
    }

    fun claimsComplete(progress: BackupProgress): Boolean = progress.canClaimBackedUp

    private fun percent(confirmed: Long, total: Long): Int =
        if (total <= 0L) 0 else ((confirmed.coerceAtMost(total) * 100L) / total).toInt()
}

class BackupNotifier(
    private val context: Context,
    private val permission: () -> NotificationAccess = { currentAccess(context) },
    private val post: (Int, Notification) -> Unit = { id, notification ->
        NotificationManagerCompat.from(context).notify(id, notification)
    },
    private val cancelNotification: (Int) -> Unit = { NotificationManagerCompat.from(context).cancel(it) },
) {
    private val batch = BackupBatch(context)

    suspend fun progress(repository: SyncRepository): BackupProgress = BackupProgress.from(repository, batch)

    fun canPost(): Boolean = permission() != NotificationAccess.DENIED && canPost(context)

    fun notifyProgress(progress: BackupProgress) {
        ensureChannel()
        if (!canPost()) return
        if (!progress.inFlight && !progress.paused && progress.blocked == 0 && progress.failed == 0 && !progress.canClaimBackedUp) {
            cancelNotification(NOTIFICATION_ID)
            cancelNotification(RESULT_NOTIFICATION_ID)
            cancelNotification(PAUSED_NOTIFICATION_ID)
            return
        }
        if (progress.paused || progress.inFlight) cancelNotification(RESULT_NOTIFICATION_ID)
        if (progress.paused || !progress.inFlight) cancelNotification(NOTIFICATION_ID)
        if (!progress.paused) cancelNotification(PAUSED_NOTIFICATION_ID)
        val id: Int = when {
            progress.paused -> PAUSED_NOTIFICATION_ID
            progress.inFlight -> NOTIFICATION_ID
            else -> RESULT_NOTIFICATION_ID
        }
        runCatching {
            val postProgress = { post(id, build(progress, ongoing = progress.inFlight || progress.paused)) }
            if (progress.canClaimBackedUp && progress.blocked == 0 && progress.failed == 0)
                batch.notifyCompletionOnce(progress.batchId, postProgress)
            else postProgress()
        }
    }

    fun foregroundInfo(progress: BackupProgress): ForegroundInfo {
        ensureChannel()
        val notification: Notification = build(progress, ongoing = true)
        return if (Build.VERSION.SDK_INT >= 29) {
            ForegroundInfo(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(NOTIFICATION_ID, notification)
        }
    }

    /** Separate ID so the upload notification survives the scan finishing. */
    fun matchingForegroundInfo(checked: Int, total: Int): ForegroundInfo {
        ensureChannel()
        val builder = NotificationCompat.Builder(context, BackupNotificationCopy.CHANNEL_BACKUP)
            .setSmallIcon(icon())
            .setContentTitle("Checking uploaded files")
            .setContentText(if (total > 0) "${"%,d".format(checked)} of ${"%,d".format(total)} files checked" else "Comparing this phone with your backups")
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(openBackup())
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        if (total > 0) builder.setProgress(total, checked.coerceIn(0, total), false) else builder.setProgress(0, 0, true)
        val notification: Notification = NotificationBrand.apply(context, builder).build()
        return if (Build.VERSION.SDK_INT >= 29) {
            ForegroundInfo(MATCHING_NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(MATCHING_NOTIFICATION_ID, notification)
        }
    }

    fun cancel() {
        cancelNotification(NOTIFICATION_ID)
        cancelNotification(RESULT_NOTIFICATION_ID)
        cancelNotification(PAUSED_NOTIFICATION_ID)
    }

    fun dismissPaused() { cancelNotification(PAUSED_NOTIFICATION_ID) }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val manager: NotificationManager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(BackupNotificationCopy.CHANNEL_BACKUP) != null) return
        manager.createNotificationChannel(
            NotificationChannel(
                BackupNotificationCopy.CHANNEL_BACKUP,
                "Device backup",
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Backup progress and recovery"
                setShowBadge(false)
            },
        )
    }

    private fun build(progress: BackupProgress, ongoing: Boolean): Notification {
        val builder = NotificationCompat.Builder(context, BackupNotificationCopy.CHANNEL_BACKUP)
            .setSmallIcon(icon())
            .setContentTitle(BackupNotificationCopy.title(progress))
            .setContentText(BackupNotificationCopy.text(progress))
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setOngoing(ongoing)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setContentIntent(openBackup())
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        NotificationBrand.apply(context, builder)
        if (!progress.paused && progress.active > 0 && progress.totalBytes > 0) {
            builder.setProgress(
                100,
                ((progress.confirmedBytes.coerceAtMost(progress.totalBytes) * 100L) / progress.totalBytes).toInt(),
                false,
            )
        } else if (!progress.paused && progress.inFlight) {
            builder.setProgress(0, 0, true)
        }
        if (progress.files.isNotEmpty()) {
            val style = NotificationCompat.InboxStyle()
            progress.files.take(5).forEachIndexed { index, file ->
                val kind = BackupNotificationCopy.fileKind(file.mime)
                val status = BackupNotificationCopy.fileStatus(file, progress.paused)
                style.addLine("$kind ${index + 1} · $status")
            }
            if ((progress.fileCount ?: progress.files.size) > 5) style.setSummaryText("${(progress.fileCount ?: progress.files.size) - 5} more files")
            builder.setStyle(style)
        }
        if (progress.paused) {
            builder.addAction(0, "Resume uploads", action(BackupActionReceiver.ACTION_RESUME))
        } else if (progress.inFlight) {
            builder.addAction(0, "Pause all uploads", action(BackupActionReceiver.ACTION_PAUSE))
            builder.addAction(0, "Cancel all uploads", action(BackupActionReceiver.ACTION_CANCEL))
            builder.setSubText("Cancellation does not turn off automatic backup")
        } else {
            builder.addAction(0, if (progress.canClaimBackedUp) "View backups" else "Review uploads", openBackup())
        }
        return builder.build()
    }

    private fun icon(): Int {
        val id: Int = context.resources.getIdentifier("ic_notification", "drawable", context.packageName)
        return if (id != 0) id else android.R.drawable.stat_sys_upload
    }

    private fun openBackup(): PendingIntent {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("openbacky://app/device-backup"))
            .setPackage(context.packageName)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun action(action: String): PendingIntent {
        val intent = Intent(context, BackupActionReceiver::class.java).setAction(action)
        val request: Int = action.hashCode()
        return PendingIntent.getBroadcast(context, request, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        const val NOTIFICATION_ID: Int = 0x0B4C01
        const val RESULT_NOTIFICATION_ID: Int = 0x0B4C02
        const val PAUSED_NOTIFICATION_ID: Int = 0x0B4C03
        const val MATCHING_NOTIFICATION_ID: Int = 0x0B4C04

        fun canPost(context: Context): Boolean {
            if (currentAccess(context) == NotificationAccess.DENIED) return false
            return NotificationManagerCompat.from(context).areNotificationsEnabled()
        }

        fun currentAccess(context: Context): NotificationAccess {
            if (Build.VERSION.SDK_INT < 33) return NotificationAccess.GRANTED
            val granted: Boolean = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
                PackageManager.PERMISSION_GRANTED
            return if (granted) NotificationAccess.GRANTED else NotificationAccess.DENIED
        }
    }
}
