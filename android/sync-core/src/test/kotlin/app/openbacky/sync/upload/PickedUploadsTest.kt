package app.openbacky.sync.upload

import android.net.Uri
import app.openbacky.sync.network.RetryPolicy
import app.openbacky.sync.scheduler.ScheduleKind
import app.openbacky.sync.state.ClaimScope
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.isPickedMediaKey
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class PickedUploadsTest {
    @Before
    fun install() { installFakeMediaProvider() }

    @Test
    fun pickedFileUploadsWithOriginalNameToManagedRootWithoutBackupEnabled() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(id = "p1", size = 2_500)
                val released = mutableListOf<Uri>()
                val result = picked(env).enqueue(listOf(uri), SyncDestination(null, null))
                assertEquals(PickedEnqueueResult(accepted = 1, skipped = 0), result)
                assertEquals(false, env.repository.getSettings().enabled)
                assertEquals(ScheduleKind.PICKED_TRANSFER, env.scheduler.scheduled.single().kind)
                assertTrue(env.scheduler.scheduled.single().userInitiated)

                val done: UploadJob = engine(env, released).processNext("picked-worker", ClaimScope.PICKED)!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertTrue(isPickedMediaKey(done.mediaKey))
                val session = checkNotNull(server.session(done.id))
                assertEquals("fake-media-p1.bin", session.name)
                assertNull(session.parent)
                assertNull(session.connectorId)
                assertEquals(bytes.size.toLong(), session.offset)
                assertEquals(listOf(uri), released)
            }
        }
        server.stop()
    }

    @Test
    fun albumShareUploadRunsInBackgroundAndKeepsItsAlbumTarget() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(id = "album-video", size = 2_500)
                FakeMediaContentProvider.types["album-video"] = "video/mp4"
                try {
                    val target = SyncDestination(null, null, albumShareId = ALBUM_SHARE)
                    assertEquals(PickedEnqueueResult(accepted = 1, skipped = 0), picked(env).enqueue(listOf(uri), target, alsoSaveToMyStorage = true))
                    val queued = env.repository.listJobs().jobs.single()
                    assertEquals(target, env.repository.getJob(queued.id)?.destination)

                    val done: UploadJob = engine(env).processNext("picked-worker", ClaimScope.PICKED)!!
                    assertEquals(UploadJobState.COMPLETE, done.state)
                    val body = server.createBodies.single()
                    assertEquals(ALBUM_SHARE, body.getString("albumShareId"))
                    assertTrue(body.getBoolean("alsoSaveToMyStorage"))
                    assertEquals("video/mp4", body.getString("mime"))
                    for (key in listOf("albumId", "parent", "connectorId")) assertFalse(body.has(key))
                    assertEquals(bytes.size.toLong(), server.session(done.id)?.offset)
                    assertEquals(1, server.completeCount)
                } finally {
                    FakeMediaContentProvider.types.remove("album-video")
                }
            }
        }
        server.stop()
    }

    @Test
    fun onePickerSelectionPersistsOneNotificationBatchThroughUpload() {
        val server = FakeOpenBackyServer().start()
        try {
            SyncEnvironment.inMemory(testContext()).use { env ->
                runBlocking {
                    enroll(env, server.origin(), server.secret)
                    val uris = listOf("batch-one", "batch-two", "batch-three").map { id ->
                        FakeMediaContentProvider.types[id] = "image/jpeg"
                        seedBytes(id = id, size = 200).first
                    }
                    val target = SyncDestination(null, null, albumShareId = ALBUM_SHARE)
                    assertEquals(2, picked(env).enqueue(uris.take(2), target).accepted)
                    assertEquals(1, picked(env).enqueue(uris.drop(2), target).accepted)
                    val batches = env.repository.listJobs().jobs.map { summary ->
                        org.json.JSONObject(env.repository.getJob(summary.id)!!.organization!!).getString("notificationBatchId")
                    }
                    assertEquals(2, batches.distinct().size)
                    repeat(3) { assertEquals(UploadJobState.COMPLETE, engine(env).processNext("picked-worker", ClaimScope.PICKED)!!.state) }
                    assertTrue(server.createBodies.none { it.has("alsoSaveToMyStorage") })
                    val sent = server.createBodies.map { it.getString("notificationBatchId") }
                    assertEquals(2, sent.distinct().size)
                    assertEquals(listOf(1, 2), sent.groupingBy { it }.eachCount().values.sorted())
                    listOf("batch-one", "batch-two", "batch-three").forEach { FakeMediaContentProvider.types.remove(it) }
                }
            }
        } finally {
            server.stop()
        }
    }

    @Test
    fun albumPicksSkipFilesThatAreNotPhotosOrVideos() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val (uri, _) = seedBytes(id = "album-notes", size = 100)
                val result = picked(env).enqueue(listOf(uri), SyncDestination(null, null, albumId = ALBUM_SHARE))
                assertEquals(PickedEnqueueResult(accepted = 0, skipped = 1), result)
                assertTrue(env.repository.listJobs().jobs.isEmpty())
            }
        }
    }

    @Test
    fun lostAlbumAccessIsAGrantProblemNotADeviceSignIn() {
        val server = FakeOpenBackyServer().start()
        server.albumError = "This album is shared for viewing only."
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, _) = seedBytes(id = "album-view-only", size = 300)
                FakeMediaContentProvider.types["album-view-only"] = "image/jpeg"
                try {
                    picked(env).enqueue(listOf(uri), SyncDestination(null, null, albumShareId = ALBUM_SHARE))
                    val failed: UploadJob = engine(env).processNext("picked-worker", ClaimScope.PICKED)!!
                    assertEquals(UploadJobState.FAILED_PERMANENT, failed.state)
                    assertEquals(NativeErrorCode.GRANT_REVOKED, failed.errorCode)
                    assertEquals(0, server.completeCount)
                } finally {
                    FakeMediaContentProvider.types.remove("album-view-only")
                }
            }
        }
        server.stop()
    }

    @Test
    fun pickerBatchSchedulesOneUserInitiatedRequestThenOrdinaryWork() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val (first, _) = seedBytes(id = "picker-first", size = 100)
                val (second, _) = seedBytes(id = "picker-second", size = 100)
                assertEquals(2, picked(env).enqueue(listOf(first, second), SyncDestination(null, null)).accepted)
                assertEquals(listOf(true, false), env.scheduler.scheduled.map { it.userInitiated })
            }
        }
    }

    @Test
    fun pickedScopeNeverClaimsConstrainedBackupJobs() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (backupUri, backupBytes) = seedBytes(size = 1_200)
                enqueueMediaJob(env, backupUri, backupBytes.size.toLong())
                assertNull(engine(env).processNext("picked-worker", ClaimScope.PICKED))
                assertEquals(UploadJobState.QUEUED, env.repository.listJobs().jobs.single().state)

                val (pickedUri, _) = seedBytes(id = "p2", size = 900)
                picked(env).enqueue(listOf(pickedUri), SyncDestination(null, TEST_PARENT))
                val done: UploadJob = engine(env).processNext("picked-worker", ClaimScope.PICKED)!!
                assertTrue(isPickedMediaKey(done.mediaKey))
                assertEquals(TEST_PARENT, server.session(done.id)?.parent)
                assertEquals(
                    UploadJobState.QUEUED,
                    env.repository.listJobs().jobs.single { !isPickedMediaKey(it.mediaKey) }.state,
                )
            }
        }
        server.stop()
    }

    @Test
    fun nameConflictRetriesWithNumberedNameInsteadOfFailing() {
        val server = FakeOpenBackyServer().start()
        server.takenNames += setOf("fake-media-p3.bin", "fake-media-p3 (2).bin")
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, _) = seedBytes(id = "p3", size = 300)
                picked(env).enqueue(listOf(uri), SyncDestination(null, null))
                val done: UploadJob = engine(env).processNext("w1", ClaimScope.PICKED)!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertEquals("fake-media-p3 (3).bin", server.session(done.id)?.name)
            }
        }
        server.stop()
    }

    @Test
    fun backupJobsWithoutOriginalNamesUseUuidAndNumberConflicts() {
        val server = FakeOpenBackyServer().start()
        server.takenNames += "$TEST_JOB_ID.jpg"
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 300)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertEquals("$TEST_JOB_ID (2).jpg", server.session(done.id)?.name)
                assertEquals(2, server.calls.count { it.method == "POST" && it.path == "/api/uploads" })
            }
        }
        server.stop()
    }

    @Test
    fun unpersistableOrNonContentSourcesAreSkippedNotQueued() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                val (uri, _) = seedBytes(id = "p4", size = 10)
                val denied = PickedUploads(env.repository, testContext().contentResolver, env.clock, persistGrant = { false })
                assertEquals(PickedEnqueueResult(0, 1), denied.enqueue(listOf(uri), SyncDestination(null, null)))
                val file = Uri.parse("file:///sdcard/secret.txt")
                assertEquals(PickedEnqueueResult(0, 1), picked(env).enqueue(listOf(file), SyncDestination(null, null)))
                assertTrue(env.repository.listJobs().jobs.isEmpty())
            }
        }
    }

    @Test
    fun retryablePickedFailureReschedulesOnPickedWorker() {
        val server = FakeOpenBackyServer().start()
        server.failStatus = 503
        server.failPathContains = "/api/uploads"
        server.failTimes = 50
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, _) = seedBytes(id = "p5", size = 200)
                picked(env).enqueue(listOf(uri), SyncDestination(null, null))
                env.scheduler.scheduled.clear()
                val failed: UploadJob = engine(env).processNext("w1", ClaimScope.PICKED)!!
                assertEquals(UploadJobState.FAILED_RETRYABLE, failed.state)
                val retry = env.scheduler.scheduled.single()
                assertEquals(ScheduleKind.PICKED_TRANSFER, retry.kind)
                assertTrue(retry.delayMs > 0)
            }
        }
        server.stop()
    }

    @Test
    fun namesAreSanitizedToServerRules() {
        assertEquals("a_b_c.txt", UploadNames.sourceName("a/b\\c.txt", TEST_JOB_ID, null))
        assertEquals("$TEST_JOB_ID.bin", UploadNames.sourceName("  ", TEST_JOB_ID, null))
        assertEquals("$TEST_JOB_ID.jpg", UploadNames.sourceName("..", TEST_JOB_ID, "image/jpeg"))
        val long: String = UploadNames.sourceName("é".repeat(300) + ".pdf", TEST_JOB_ID, null)
        assertTrue(long.endsWith(".pdf"))
        assertTrue(long.toByteArray(Charsets.UTF_8).size <= 200)
        assertEquals("Trip (4).pdf", UploadNames.numbered("Trip.pdf", 4))
        assertEquals("README (2)", UploadNames.numbered("README", 2))
        assertTrue(UploadNames.acceptablePickedMime("application/pdf"))
        assertTrue(UploadNames.acceptablePickedMime(null))
        assertEquals(false, UploadNames.acceptableMime("application/pdf"))
    }

    private fun picked(env: SyncEnvironment): PickedUploads =
        PickedUploads(env.repository, testContext().contentResolver, env.clock, persistGrant = { true })

    private fun engine(env: SyncEnvironment, released: MutableList<Uri> = mutableListOf()): NativeUploadEngine =
        NativeUploadEngine(
            repository = env.repository,
            resolver = testContext().contentResolver,
            cleartextAllowed = true,
            retry = RetryPolicy(maxAttempts = 1, baseDelayMs = 1, jitter = 0.0),
            sleeper = {},
            releaseGrant = { released += it },
        )
}

private const val ALBUM_SHARE: String = "44444444-4444-4444-8444-444444444444"
