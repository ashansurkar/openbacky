package app.openbacky.sync.scheduler

import android.app.job.*
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import app.openbacky.sync.SyncRuntime
import kotlinx.coroutines.*

/** A system-owned MediaStore watch survives Activity and process death. No foreground service. */
class CameraChangeJob : JobService() {
    private var delivery: Job? = null

    override fun onStartJob(params: JobParameters): Boolean {
        delivery = CoroutineScope(Dispatchers.IO).launch {
            var retry = false
            try {
                deliver(applicationContext)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { retry = true }
            jobFinished(params, retry)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean { delivery?.cancel(); return true }

    companion object {
        // WorkManager allocates nonnegative job IDs. Keep this application-owned job separate.
        internal const val ID = -52401
        internal suspend fun deliver(context: Context) {
            val runtime = SyncRuntime.get(context)
            val settings = runtime.repository.getSettings()
            if (!settings.enabled || settings.paused) return
            runtime.scheduler.cameraChanged()
            // Content jobs are one-shot. Re-arm only after the scan is durably enqueued.
            arm(context, replace = true)
        }

        @Synchronized fun arm(context: Context, replace: Boolean = false) {
            val system = context.getSystemService(JobScheduler::class.java)
            if (!replace && system.getPendingJob(ID) != null) return
            // A disable/sign-out may have removed the job while delivery was reading settings.
            if (replace && system.getPendingJob(ID) == null) return
            val builder = JobInfo.Builder(ID, ComponentName(context, CameraChangeJob::class.java))
            // Volume-specific notifications (external_primary, SD cards) and provider-wide invalidations.
            builder.addTriggerContentUri(JobInfo.TriggerContentUri(Uri.parse("content://${MediaStore.AUTHORITY}"), JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
            system.schedule(builder.setTriggerContentUpdateDelay(2000).setTriggerContentMaxDelay(10000).build())
        }
        @Synchronized fun cancel(context: Context) { context.getSystemService(JobScheduler::class.java).cancel(ID) }
    }
}
