package app.openbacky.sync.scheduler

import androidx.work.NetworkType
import app.openbacky.sync.state.BackupConstraint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BackupConstraintsTest {
    @Test
    fun unmeteredMapsToNetworkTypeUnmeteredNotWifi() {
        val constraints = BackupConstraints.workConstraints(listOf(BackupConstraint.UNMETERED))
        assertEquals(NetworkType.UNMETERED, constraints.requiredNetworkType)
        assertFalse(constraints.requiresCharging())
        assertNotEquals("wifi", BackupConstraint.UNMETERED.wire)
        assertEquals("unmetered", BackupConstraint.UNMETERED.wire)
    }

    @Test
    fun mapsChargingBatteryAndStorage() {
        val constraints = BackupConstraints.workConstraints(
            listOf(
                BackupConstraint.UNMETERED,
                BackupConstraint.CHARGING,
                BackupConstraint.BATTERY_NOT_LOW,
                BackupConstraint.STORAGE_NOT_LOW,
            ),
        )
        assertEquals(NetworkType.UNMETERED, constraints.requiredNetworkType)
        assertTrue(constraints.requiresCharging())
        assertTrue(constraints.requiresBatteryNotLow())
        assertTrue(constraints.requiresStorageNotLow())
    }

    @Test
    fun emptyConstraintsDoNotRequireUnmetered() {
        val constraints = BackupConstraints.workConstraints(emptyList())
        assertEquals(NetworkType.NOT_REQUIRED, constraints.requiredNetworkType)
        assertFalse(constraints.requiresCharging())
    }

    @Test
    fun scanKeepsLocalResourceConstraintsWithoutRequiringNetwork() {
        val constraints = BackupConstraints.scanConstraints(
            listOf(BackupConstraint.UNMETERED, BackupConstraint.CHARGING, BackupConstraint.BATTERY_NOT_LOW),
        )
        assertEquals(NetworkType.NOT_REQUIRED, constraints.requiredNetworkType)
        assertTrue(constraints.requiresCharging())
        assertTrue(constraints.requiresBatteryNotLow())
    }
}
