package app.openbacky.sync.state

import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.route.MemorySecurePreferences
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * A plain sign-out keeps Auto Backup for the account the server named at activation, and only the app-open
 * reconnect of that same account on the same server brings it back. Every other path forgets it.
 */
@RunWith(RobolectricTestRunner::class)
class BackupResumeTest {
    private val origin = "https://app.openbacky.com"
    private fun credential(session: String, at: Long) = DeviceCredential(session, origin, "test-secret", listOf("device.upload"), at, null)

    /** Activates session "first" for `owner` (null: an older server named none) with Auto Backup on. */
    private fun withBackup(owner: String? = "account-a", block: suspend (SyncEnvironment, BackupResume) -> Unit) = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val resume = BackupResume(MemorySecurePreferences(), env.repository, env.clock)
            env.repository.enroll(credential("first", 1))
            resume.enrolled("first", origin, owner)
            env.repository.updateSettings(env.repository.getSettings().copy(
                enabled = true, destination = SyncDestination(null, "folder-1"), sourceFolders = listOf("camera", "screenshots"),
                constraints = listOf(BackupConstraint.UNMETERED), preserveFolders = true, createAlbums = true,
            ))
            block(env, resume)
        }
    }

    /** What NativeSignOut.run does: keep (or forget) the choices, then wipe native state. */
    private suspend fun signOut(env: SyncEnvironment, resume: BackupResume, keep: Boolean) {
        resume.signOut(keep)
        env.repository.clearControlledState()
        assertFalse(env.repository.getSettings().enabled)
    }

    /** What completeEnrollment does after the server activates `session` for `owner`. */
    private suspend fun activate(env: SyncEnvironment, resume: BackupResume, session: String, owner: String?, reconnect: Boolean = true, at: String = origin): Boolean {
        env.repository.enroll(credential(session, 2))
        resume.enrolled(session, at, owner)
        return resume.restore(at, owner, reconnect)
    }

    @Test fun sameAccountOnTheSameServerCarriesOnFromTheSignOut() = withBackup { env, resume ->
        val firstBaseline = env.repository.getSettings().baselineAt!!
        env.clock.advance(60_000)
        val signedOut = env.clock.nowMillis()
        signOut(env, resume, keep = true)
        assertEquals("account-a", resume.kept()?.accountId)
        env.clock.advance(3_600_000)
        env.scheduler.cancelPeriodicScan()

        assertTrue(activate(env, resume, "second", "account-a"))
        val restored = env.repository.getSettings()
        assertTrue(restored.enabled)
        assertFalse(restored.paused)
        assertEquals(SyncDestination(null, "folder-1"), restored.destination)
        assertEquals(listOf("camera", "screenshots"), restored.sourceFolders)
        assertEquals(listOf(BackupConstraint.UNMETERED), restored.constraints)
        assertTrue(restored.preserveFolders && restored.createAlbums)
        // Photos taken while signed out are included; earlier ones, already uploaded, are not sent twice.
        assertEquals(signedOut, restored.baselineAt)
        assertTrue(restored.baselineAt!! > firstBaseline)
        assertFalse(restored.includeExisting)
        assertTrue(env.scheduler.periodicScanScheduled)
        assertNull(resume.kept())
        assertFalse(resume.restore(origin, "account-a", true))
    }

    @Test fun theSetupScreensOwnConnectUsesTheChoicesUpWithoutRestoring() = withBackup { env, resume ->
        signOut(env, resume, keep = true)
        assertFalse(activate(env, resume, "second", "account-a", reconnect = false))
        assertFalse(env.repository.getSettings().enabled)
        assertNull(resume.kept())
    }

    @Test fun anotherAccountStartsWithAutoBackupOff() = withBackup { env, resume ->
        signOut(env, resume, keep = true)
        assertFalse(activate(env, resume, "second", "account-b"))
        assertFalse(env.repository.getSettings().enabled)
        assertNull(env.repository.getSettings().destination)
        // Used up either way: the first account cannot pick it up after someone else signed in.
        assertNull(resume.kept())
        assertFalse(resume.restore(origin, "account-a", true))
    }

    @Test fun choicesBelongToTheServerNamedOwnerNotWhoeverSignsOut() = withBackup { env, resume ->
        // The phone still acts for account A while someone else uses the app: what is kept stays A's.
        signOut(env, resume, keep = true)
        assertEquals("account-a", resume.kept()?.accountId)
        assertFalse(activate(env, resume, "second", "account-b"))
        assertFalse(env.repository.getSettings().enabled)
    }

    @Test fun revokeForgetsTheChoices() = withBackup { env, resume ->
        signOut(env, resume, keep = false)
        assertNull(resume.kept())
        assertFalse(activate(env, resume, "second", "account-a"))
        assertFalse(env.repository.getSettings().enabled)
    }

    @Test fun switchingServersForgetsTheChoices() = withBackup { env, resume ->
        signOut(env, resume, keep = true)
        assertEquals("account-a", resume.kept()?.accountId)
        // The server picker signs out without keeping, which forgets the kept choices.
        resume.signOut(keep = false)
        assertNull(resume.kept())
        assertFalse(activate(env, resume, "second", "account-a"))
        assertFalse(env.repository.getSettings().enabled)
    }

    @Test fun anotherServerWithTheSameAccountIdStartsWithAutoBackupOff() = withBackup { env, resume ->
        signOut(env, resume, keep = true)
        env.repository.clearControlledState()
        assertFalse(resume.restore("https://other.example", "account-a", true))
        assertFalse(env.repository.getSettings().enabled)
        assertNull(resume.kept())
    }

    @Test fun aSessionWithNoServerNamedOwnerKeepsNothing() = withBackup(owner = null) { env, resume ->
        signOut(env, resume, keep = true)
        assertNull(resume.kept())
    }

    @Test fun anOwnerRecordForAnotherSessionKeepsNothing() = withBackup { env, resume ->
        resume.enrolled("stale-session", origin, "account-a")
        signOut(env, resume, keep = true)
        assertNull(resume.kept())
    }

    @Test fun backupThatWasOffIsNotKept() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val resume = BackupResume(MemorySecurePreferences(), env.repository, env.clock)
            env.repository.enroll(credential("first", 1))
            resume.enrolled("first", origin, "account-a")
            resume.signOut(keep = true)
            assertNull(resume.kept())
        }
    }

    @Test fun pausedBackupComesBackPaused() = withBackup { env, resume ->
        env.repository.updateSettings(env.repository.getSettings().copy(paused = true))
        signOut(env, resume, keep = true)
        assertTrue(activate(env, resume, "second", "account-a"))
        assertTrue(env.repository.getSettings().enabled && env.repository.getSettings().paused)
        assertFalse(env.scheduler.periodicScanScheduled)
    }

    private fun source(id: String) = SourceSignature("external_primary", id, 1, 100, 1, "image/jpeg")
    private fun waiting(id: String, destination: SyncDestination?) =
        NewUploadJob("job-$id", source(id), destination, UploadJobState.QUEUED, """{"sourceKey":"camera"}""")

    @Test fun uploadsStillWaitingAtSignOutAreQueuedAgain() = withBackup { env, resume ->
        env.repository.enqueueAutomatic(waiting("1", SyncDestination(null, "folder-1")), "camera")
        env.repository.enqueueAutomatic(waiting("2", null), "camera")
        // Another destination's upload is not Auto Backup's to carry.
        env.repository.enqueueAutomatic(waiting("3", SyncDestination(null, "elsewhere")), "camera")
        signOut(env, resume, keep = true)
        assertEquals(2, resume.kept()?.pending?.size)
        assertTrue(env.repository.actionableQueue().isEmpty())
        assertTrue(activate(env, resume, "second", "account-a"))
        val queued = env.repository.actionableQueue()
        assertEquals(setOf(source("1").encode(), source("2").encode()), queued.map { it.source.encode() }.toSet())
        assertTrue(queued.all { it.destination == SyncDestination(null, "folder-1") && it.state == UploadJobState.QUEUED })
    }

    @Test fun aStoppedPhoneStillKeepsItsChoices() = withBackup { env, resume ->
        env.repository.markStopped()
        signOut(env, resume, keep = true)
        assertEquals("account-a", resume.kept()?.accountId)
        assertTrue(activate(env, resume, "second", "account-a"))
    }

    @Test fun aRestoreThatFailsKeepsTheChoicesForTheNextActivation() = withBackup { env, resume ->
        signOut(env, resume, keep = true)
        env.repository.enroll(credential("second", 2))
        resume.enrolled("second", origin, "account-a")
        env.repository.markStopped()
        assertTrue(runCatching { resume.restore(origin, "account-a", true) }.isFailure)
        assertEquals("account-a", resume.kept()?.accountId)
        env.repository.clearControlledState()
        assertTrue(activate(env, resume, "third", "account-a"))
        assertTrue(env.repository.getSettings().enabled)
    }

    @Test fun unreadableChoicesAreDropped() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val prefs = MemorySecurePreferences()
            prefs.write(mapOf("kept" to "{not json"))
            val resume = BackupResume(prefs, env.repository, env.clock)
            env.repository.enroll(credential("first", 1))
            assertFalse(resume.restore(origin, "account-a", true))
            assertNull(prefs.read("kept"))
            assertFalse(env.repository.getSettings().enabled)
        }
    }
}
