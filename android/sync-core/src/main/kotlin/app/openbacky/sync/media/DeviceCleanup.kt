package app.openbacky.sync.media

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.text.format.Formatter
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.work.*
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.state.UploadJobState
import java.util.Calendar
import java.util.concurrent.TimeUnit

/** Local preferences and discovery only. No worker can delete or trash media. */
class DeviceCleanup(private val runtime: SyncRuntime, private val library: DeviceLibrary = runtime.deviceLibrary) {
    data class Settings(val retentionMonths: Int = 24, val reminders: Boolean = true)
    private val context = runtime.context
    private val preferences = context.getSharedPreferences("device_cleanup", Context.MODE_PRIVATE)

    private suspend fun bind(): String? {
        val snapshot = runtime.repository.snapshot()
        val key = snapshot.deviceSessionId?.let { it + "@" + snapshot.origin }
        if (preferences.getString("session", null) != key) {
            preferences.edit().clear().putString("session", key).commit()
            cancelNotification()
        }
        return key
    }

    suspend fun settings(): Settings {
        bind()
        return Settings(preferences.getInt("months", 24), preferences.getBoolean("reminders", true))
    }

    suspend fun update(months: Int, reminders: Boolean): Settings {
        require(months in 1..1200) { "Choose an age between 1 month and 100 years." }
        bind()
        preferences.edit().putInt("months", months).putBoolean("reminders", reminders).remove("signature").commit()
        cancelNotification()
        return Settings(months, reminders)
    }

    suspend fun snooze() {
        bind()
        preferences.edit().putLong("snoozedUntil", runtime.clock.nowMillis() + TimeUnit.DAYS.toMillis(7)).remove("signature").commit()
        cancelNotification()
    }

    fun schedule() {
        if (Build.VERSION.SDK_INT < 30) return
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<DeviceCleanupWorker>(1, TimeUnit.DAYS).build())
    }

    suspend fun refreshReminder() {
        val session = bind() ?: run { cancelNotification(); return }
        val config = settings()
        if (!config.reminders || Build.VERSION.SDK_INT < 30) { cancelNotification(); return }
        val candidates = library.items().filter { candidate(it, config.retentionMonths, runtime.clock.nowMillis()) }
        if (bind() != session || settings() != config) return
        if (candidates.isEmpty()) { cancelNotification(); preferences.edit().remove("signature").commit(); return }
        val signature = DocumentMediaCatalog.digest(candidates.joinToString("\n") { it.revision })
        // Dismissal is respected until the candidate set changes, with at most one reminder per week.
        val now = runtime.clock.nowMillis()
        if (preferences.getString("signature", null) == signature || now < preferences.getLong("snoozedUntil", 0) ||
            now - preferences.getLong("lastPosted", 0) < TimeUnit.DAYS.toMillis(7) || !BackupNotifier.canPost(context)) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Cleanup suggestions", NotificationManager.IMPORTANCE_LOW))
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("openbacky://app/device-cleanup"))
            .setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val open = PendingIntent.getActivity(context, ID, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val size = Formatter.formatShortFileSize(context, candidates.sumOf { it.media.size })
        val icon = context.resources.getIdentifier("ic_notification", "drawable", context.packageName)
        val notification = app.openbacky.sync.notify.NotificationBrand.apply(context, NotificationCompat.Builder(context, CHANNEL))
            .setSmallIcon(if (icon != 0) icon else android.R.drawable.stat_sys_upload_done)
            .setContentTitle("$size to review for cleanup")
            .setContentText("Review phone copies to move to the recycle bin. Your checked openBacky backups stay available.")
            .setContentIntent(open).addAction(0, "Review", open).setAutoCancel(true).setOnlyAlertOnce(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).build()
        try {
            NotificationManagerCompat.from(context).notify(ID, notification)
            preferences.edit().putString("signature", signature).putLong("lastPosted", now).commit()
        } catch (_: SecurityException) { /* Permission may be revoked between check and post. */ }
    }

    suspend fun resolve(selection: List<DeviceMediaSelection>, deviceSessionId: String, months: Int): List<DiscoveredMedia> {
        val snapshot = runtime.repository.snapshot()
        require(snapshot.deviceSessionId == deviceSessionId && runtime.repository.loadCredential()?.deviceSessionId == deviceSessionId) { "Device connection changed. Review cleanup again." }
        require(settings().retentionMonths == months) { "Cleanup age changed. Review the files again." }
        val resolved = library.resolve(selection)
        val current = library.items().associateBy { it.media.mediaKey() }
        require(resolved.all { media -> current[media.mediaKey()]?.let { it.revision == media.signature().encode() && candidate(it, months, runtime.clock.nowMillis()) } == true }) {
            "A file or its backup changed. Review cleanup again."
        }
        return resolved
    }

    fun stop() { cancelNotification(); WorkManager.getInstance(context).cancelUniqueWork(WORK) }

    fun cancelNotification() { NotificationManagerCompat.from(context).cancel(ID) }

    companion object {
        const val WORK = "openbacky.cleanup.reminder"
        const val CHANNEL = "openbacky.cleanup"
        const val ID = 0x0B30
        fun cutoff(months: Int, now: Long): Long {
            require(months in 1..1200)
            return Calendar.getInstance().apply {
                timeInMillis = now
                set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
                add(Calendar.MONTH, -months)
            }.timeInMillis
        }
        fun candidate(item: DeviceMediaItem, months: Int, now: Long): Boolean {
            val taken = item.media.dateTaken ?: return false
            val before = cutoff(months, now)
            return taken > 0 && taken < before && item.media.dateModified > 0 && item.media.dateModified < before &&
                item.backups.any { it.state == UploadJobState.COMPLETE && !it.entryId.isNullOrBlank() }
        }
    }
}

class DeviceCleanupWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result = try {
        DeviceCleanup(SyncRuntime.get(applicationContext)).refreshReminder()
        Result.success()
    } catch (error: kotlinx.coroutines.CancellationException) { throw error }
      catch (_: Exception) { Result.retry() }
}
