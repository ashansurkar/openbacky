package app.openbacky.sync.scheduler

import android.app.Application
import android.os.Build
import androidx.work.Configuration
import androidx.work.ExperimentalConfigurationApi

/** Let JobScheduler own the network grant for work that outlives the Activity. */
class BackupApplication : Application(), Configuration.Provider {
    @OptIn(ExperimentalConfigurationApi::class)
    override val workManagerConfiguration: Configuration
        get() = Configuration.Builder()
            // Android 15+ blocks background network access without a backing system job.
            // GreedyScheduler can win the start race, then cancel the worker on backgrounding.
            .setGreedySchedulerEnabled(Build.VERSION.SDK_INT < 35)
            .build()
}
