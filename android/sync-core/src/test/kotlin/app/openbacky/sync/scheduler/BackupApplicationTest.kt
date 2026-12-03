package app.openbacky.sync.scheduler

import android.annotation.SuppressLint
import androidx.work.ExperimentalConfigurationApi
import androidx.work.impl.WorkManagerImpl
import androidx.work.impl.background.greedy.GreedyScheduler
import androidx.work.impl.background.systemjob.SystemJobScheduler
import app.openbacky.sync.testContext
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@OptIn(ExperimentalConfigurationApi::class)
class BackupApplicationTest {
    @Test @Config(sdk = [35]) @SuppressLint("RestrictedApi")
    fun android15WorkUsesSystemSchedulerWithoutForegroundStartRace() {
        val manager = WorkManagerImpl(testContext(), BackupApplication().workManagerConfiguration)
        try {
            assertTrue(manager.schedulers.any { it is SystemJobScheduler })
            assertFalse(manager.schedulers.any { it is GreedyScheduler })
        } finally {
            manager.workDatabase.close()
        }
    }

    @Test @Config(sdk = [34])
    fun olderAndroidKeepsDefaultOpportunisticScheduling() {
        assertTrue(BackupApplication().workManagerConfiguration.isGreedySchedulerEnabled())
    }
}
