package app.openbacky.sync.upload

import app.openbacky.sync.media.DiscoveredMedia
import app.openbacky.sync.media.FakeMediaCatalog
import app.openbacky.sync.media.FakeMediaPermissionReader
import app.openbacky.sync.media.MediaAccess
import app.openbacky.sync.media.MediaReconciler
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.network.RetryPolicy
import app.openbacky.sync.state.DiagnosticSanitizer
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.fixture
import app.openbacky.sync.testContext
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class NativeUploadEngineTest {
    @Before
    fun install() { installFakeMediaProvider() }

    @Test fun twoUploadsOverlapAndAThirdWaitsForCapacity(): Unit = runBlocking {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, server.origin(), server.secret)
            repeat(3) {
                val id = java.util.UUID.randomUUID().toString()
                val (uri, bytes) = seedBytes(id = id)
                enqueueMediaJob(env, uri, bytes.size.toLong(), id = id, mediaId = id)
            }
            val uploader = engine(env)
            val entered = java.util.concurrent.atomic.AtomicInteger()
            val both = kotlinx.coroutines.CompletableDeferred<Unit>()
            val release = kotlinx.coroutines.CompletableDeferred<Unit>()
            val tasks = (0 until 3).map { lane -> async {
                uploader.processNext("lane-$lane") { confirmed, _ ->
                    if (confirmed == 0L) {
                        if (entered.incrementAndGet() == 2) both.complete(Unit)
                        release.await()
                    }
                }
            } }
            try {
                kotlinx.coroutines.withTimeout(10000) { both.await() }
                assertEquals(2, entered.get())
            } finally { release.complete(Unit) }
            val results = tasks.map { it.await()!! }
            assertEquals(3, results.map { it.id }.toSet().size)
            assertTrue(results.all { it.state == UploadJobState.COMPLETE })
        } } finally { server.stop() }
    }

    @Test fun cancellingOneConcurrentJobDoesNotCancelTheOther(): Unit = runBlocking {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, server.origin(), server.secret)
            val ids = (0 until 2).map {
                val id = java.util.UUID.randomUUID().toString()
                val (uri, bytes) = seedBytes(id = id)
                enqueueMediaJob(env, uri, bytes.size.toLong(), id = id, mediaId = id)
                id
            }
            val uploader = engine(env)
            val entered = java.util.concurrent.atomic.AtomicInteger()
            val both = kotlinx.coroutines.CompletableDeferred<Unit>()
            val release = kotlinx.coroutines.CompletableDeferred<Unit>()
            val tasks = (0 until 2).map { lane -> async {
                uploader.processNext("cancel-lane-$lane") { confirmed, _ ->
                    if (confirmed == 0L) {
                        if (entered.incrementAndGet() == 2) both.complete(Unit)
                        release.await()
                    }
                }
            } }
            try {
                kotlinx.coroutines.withTimeout(10000) { both.await() }
                env.repository.transition(ids.first(), UploadJobState.CANCELLED)
            } finally { release.complete(Unit) }
            val results = tasks.map { it.await()!! }.associateBy { it.id }
            assertEquals(UploadJobState.CANCELLED, results[ids.first()]!!.state)
            assertEquals(UploadJobState.COMPLETE, results[ids.last()]!!.state)
            assertFalse(server.calls.any { it.path == "/api/uploads/${ids.first()}/complete" })
        } } finally { server.stop() }
    }

    @Test fun documentBackupStreamsToCompletionAndRejectsSameSizeEdits(): Unit = runBlocking {
        val server=FakeOpenBackyServer().start()
        try { for(edited in listOf(false,true)) SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,server.origin(),server.secret)
            val id=java.util.UUID.randomUUID().toString()
            val (uri,bytes)=seedBytes(id=id)
            val file=FakeMediaContentProvider.files[id]!!
            file.setLastModified(1_789_718_000_000L)
            val source=app.openbacky.sync.state.SourceSignature("documents-test",id,null,bytes.size.toLong(),file.lastModified(),"application/pdf")
            env.repository.upsertMediaRecord(app.openbacky.sync.state.MediaRecord(source.volume,id,uri.toString(),null,source.dateModified,source.size,source.mime,"Documents",app.openbacky.sync.state.MediaObservedState.ACCESSIBLE,env.clock.nowMillis(),"report.pdf"))
            env.repository.enqueue(app.openbacky.sync.state.NewUploadJob(id,source,app.openbacky.sync.state.SyncDestination(null,TEST_PARENT),UploadJobState.QUEUED))
            if(edited)file.setLastModified(source.dateModified+2000)
            val result=engine(env).processNext("documents")!!
            assertEquals(if(edited)UploadJobState.FAILED_PERMANENT else UploadJobState.COMPLETE,result.state)
            if(edited)assertEquals(NativeErrorCode.UPLOAD_SOURCE_CHANGED,result.errorCode)
            else {assertEquals("report.pdf",server.session(id)!!.name);assertEquals(bytes.size.toLong(),result.confirmedOffset)}
        } } finally { server.stop() }
    }

    @Test
    @org.robolectric.annotation.Config(sdk = [29, 30])
    fun phoneFavouriteIsSentWithCompletionAndUnknownMetadataIsOptional() {
        val server = FakeOpenBackyServer().start()
        try {
            for (flag in listOf(1, 0, null, -1)) {
                SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
                    enroll(env, server.origin(), server.secret)
                    val id = java.util.UUID.randomUUID().toString()
                    val (uri, bytes) = seedBytes(id = id)
                    if (flag == null) FakeMediaContentProvider.favourites.remove(id)
                    else FakeMediaContentProvider.favourites[id] = flag
                    enqueueMediaJob(env, uri, bytes.size.toLong(), id = id, mediaId = id)
                    assertEquals(UploadJobState.COMPLETE, engine(env).processNext("favourites")!!.state)
                    val request = server.calls.last { it.path == "/api/uploads/$id/complete" }
                    val body = JSONObject(request.body)
                    val expected = flag == 1 && android.os.Build.VERSION.SDK_INT >= 30
                    assertEquals(expected, body.optBoolean("favourite"))
                    if (!expected) assertFalse(body.has("favourite"))
                } }
            }
        } finally { FakeMediaContentProvider.favourites.clear(); server.stop() }
    }

    @Test
    fun favouriteTogglesReuseCompletedBackupButSameSizeEditUploads() {
        val server = FakeOpenBackyServer(partSize = 8L * 1024 * 1024).start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            env.repository.updateSettings(env.repository.getSettings().copy(
                enabled = true, includeExisting = true, destination = SyncDestination(null, TEST_PARENT)))
            val (uri, bytes) = seedBytes()
            val file = FakeMediaContentProvider.files.getValue(TEST_MEDIA_ID)
            val modified = file.lastModified() / 1000 * 1000
            val photo = DiscoveredMedia("external", TEST_MEDIA_ID, uri.toString(), 7, modified, modified,
                bytes.size.toLong(), "image/jpeg", "Camera", MediaKind.IMAGE, MediaObservedState.ACCESSIBLE)
            val catalog = FakeMediaCatalog()
            val scanner = MediaReconciler(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            suspend fun scan(generation: Long, favourite: Int): String? {
                FakeMediaContentProvider.favourites[TEST_MEDIA_ID] = favourite
                FakeMediaContentProvider.generations[TEST_MEDIA_ID] = generation
                catalog.replaceAll(listOf(photo.copy(generation = generation)))
                scanner.reconcile("test")
                return engine(env).processNext("worker")?.entryId
            }

            val original = scan(7, 0)
            assertNotNull(original)
            assertEquals(original, scan(8, 1))
            assertEquals(original, scan(9, 0))
            assertEquals(1, server.createBodies.size)
            assertEquals(1, server.patchCount)
            assertEquals(1, server.completeCount)
            assertNull(scan(9, 0))
            assertEquals(9L, env.repository.localUploadHistory().single().source.generation)

            bytes[bytes.lastIndex] = (bytes.last() + 1).toByte()
            FakeMediaContentProvider.replace(TEST_MEDIA_ID, bytes)
            assertTrue(file.setLastModified(modified))
            val edited = scan(10, 1)
            assertNotNull(edited)
            assertFalse(original == edited)
            assertEquals(2, server.createBodies.size)
            assertEquals(2, server.completeCount)

            server.failPathContains = "/fingerprint"
            server.failStatus = 404
            server.failTimes = 1
            val replacement = scan(11, 0)
            assertNotNull(replacement)
            assertFalse(edited == replacement)
            assertEquals(3, server.completeCount)
        } } } finally {
            FakeMediaContentProvider.favourites.remove(TEST_MEDIA_ID)
            FakeMediaContentProvider.generations.remove(TEST_MEDIA_ID)
            server.stop()
        }
    }

    @Test
    fun automaticBackupKeepsOriginalNameAndNumbersConflicts() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(displayName = "IMG_20261019_102200.jpg"))
            server.takenNames += setOf("IMG_20261019_102200.jpg", "IMG_20261019_102200 (2).jpg")
            assertEquals(UploadJobState.COMPLETE, engine(env).processNext("backup")!!.state)
            assertEquals("IMG_20261019_102200 (3).jpg", server.session(TEST_JOB_ID)?.name)
            assertEquals(listOf("IMG_20261019_102200.jpg", "IMG_20261019_102200 (2).jpg", "IMG_20261019_102200 (3).jpg"),
                server.createBodies.map { it.getString("name") })
            assertTrue(server.createBodies.all { it.getString("id") == TEST_JOB_ID })
        } } } finally { server.stop() }
    }

    @Test
    fun automaticBackupUsesStableUniqueNameAfterNumberedNamesAreTaken() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(displayName = "Photo.jpg"))
            server.takenNames += (1..UploadNames.MAX_NAME_ATTEMPTS).map { UploadNames.numbered("Photo.jpg", it) }
            assertEquals(UploadJobState.COMPLETE, engine(env).processNext("backup")!!.state)
            assertEquals("Photo ($TEST_JOB_ID).jpg", server.session(TEST_JOB_ID)?.name)
            assertEquals(UploadNames.MAX_NAME_ATTEMPTS + 1, server.createBodies.size)
            assertTrue(server.createBodies.all { it.getString("id") == TEST_JOB_ID && !it.has("overwrite") })
        } } } finally { server.stop() }
    }

    @Test
    fun automaticBackupStopsAfterUniqueFallbackAlsoConflicts() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(displayName = "Photo.jpg"))
            server.takenNames += (1..UploadNames.MAX_NAME_ATTEMPTS).map { UploadNames.numbered("Photo.jpg", it) }
            server.takenNames += "Photo ($TEST_JOB_ID).jpg"
            val failed = engine(env).processNext("backup")!!
            assertTrue(failed.state == UploadJobState.FAILED_RETRYABLE || failed.state == UploadJobState.FAILED_PERMANENT)
            assertEquals(UploadNames.MAX_NAME_ATTEMPTS + 1, server.createBodies.size)
            assertNull(server.session(TEST_JOB_ID))
        } } } finally { server.stop() }
    }

    @Test
    fun automaticBackupSanitizesOriginalName() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(displayName = "  Camera/Trip\\photo\u0000.jpg  "))
            assertEquals(UploadJobState.COMPLETE, engine(env).processNext("backup")!!.state)
            assertEquals("Camera_Trip_photo_.jpg", server.session(TEST_JOB_ID)?.name)
        } } } finally { server.stop() }
    }

    @Test
    fun automaticBackupResumesExistingUuidNamedSessionWithoutRenamingOrDuplicating() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val kill = BoundaryKill(TransferBoundary.CREATE_AFTER)
            runCatching { engine(env, hook = kill).processNext("old-backup") }
            assertEquals(1, kill.hits)
            assertEquals("$TEST_JOB_ID.jpg", server.session(TEST_JOB_ID)?.name)
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(displayName = "Original.jpg"))
            assertEquals(UploadJobState.COMPLETE, engine(env).processNext("resumed-backup")!!.state)
            assertEquals("$TEST_JOB_ID.jpg", server.session(TEST_JOB_ID)?.name)
            assertEquals(1, server.createBodies.size)
        } } } finally { server.stop() }
    }

    @Test
    fun stagingRuntimeStopsRetainedForeignOriginBeforeSendingAnyUpload() {
        val oldServer = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, oldServer.origin(), oldServer.secret)
            val (uri, bytes) = seedBytes(size = 2500)
            enqueueMediaJob(env, uri, bytes.size.toLong())
            val runtime = app.openbacky.sync.SyncRuntime(testContext(), env.clock, env.credentials, env.scheduler, env.database)
            runCatching { runtime.engine.processNext("background-after-update") }
            assertEquals("No request may reach the previous server", 0, oldServer.calls.size)
            val status = runtime.repository.snapshot()
            assertTrue(status.stopped)
            assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, status.lastErrorCode)
            assertEquals(1, env.database.jobs().listAll().size)
        } } } finally { oldServer.stop() }
    }

    @Test
    fun missingPhotoFailsItsJobAndDoesNotStopTheRemainingQueue() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (missingUri, bytes) = seedBytes()
            enqueueMediaJob(env, missingUri, bytes.size.toLong())
            FakeMediaContentProvider.files[TEST_MEDIA_ID]!!.delete()
            val (nextUri, nextBytes) = seedBytes(id = "next-photo")
            val nextId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
            enqueueMediaJob(env, nextUri, nextBytes.size.toLong(), id = nextId, mediaId = "next-photo")
            val uploader = engine(env)
            val processed = app.openbacky.sync.scheduler.TransferWorker.drain("worker", { false }, { uploader.processNext(it) })
            assertEquals(2, processed)
            val failed = env.repository.getJob(TEST_JOB_ID)!!
            assertEquals(UploadJobState.FAILED_PERMANENT, failed.state)
            assertEquals(NativeErrorCode.MEDIA_UNAVAILABLE, failed.errorCode)
            assertEquals(UploadJobState.COMPLETE, env.repository.getJob(nextId)?.state)
            assertEquals(0, env.repository.snapshot().counts.active)
        } } } finally { server.stop() }
    }

    @Test
    fun lostPhotoPermissionFailsTheJobInsteadOfCrashingTheWorker() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes()
            enqueueMediaJob(env, uri, bytes.size.toLong())
            FakeMediaContentProvider.denied.add(TEST_MEDIA_ID)
            val blocked = engine(env).processNext("worker")!!
            assertEquals(UploadJobState.FAILED_PERMANENT, blocked.state)
            assertEquals(NativeErrorCode.PERMISSION_REQUIRED, blocked.errorCode)
            assertEquals(0, env.repository.snapshot().counts.active)
        } } } finally { FakeMediaContentProvider.denied.clear(); server.stop() }
    }

    @Test
    fun relayUploadCreatesSessionThenConfirmsPartsAndEntry() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                val queued: UploadJob = enqueueMediaJob(env, uri, bytes.size.toLong())
                assertEquals(TEST_JOB_ID, queued.id)
                val tracer = RecordingTracer()
                val done: UploadJob = engine(env, tracer).processNext("w1")!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertEquals(bytes.size.toLong(), done.confirmedOffset)
                assertEquals(TEST_JOB_ID, done.entryId)
                val session = checkNotNull(server.session(TEST_JOB_ID))
                assertEquals(3, session.parts.size)
                assertEquals(bytes.size.toLong(), session.offset)
                assertTrue(server.calls.any { it.method == "POST" && it.path == "/api/uploads" })
                assertTrue(server.calls.any { it.method == "PATCH" })
                assertFalse(tracer.rendered().contains("exampleDeviceSecret"))
                assertFalse(DiagnosticSanitizer.containsForbidden(tracer.rendered()))
                assertFalse(JSONObject(session.toJson().toString()).has("objectKey"))
            }
        }
        server.stop()
    }

    @Test
    fun deselectingFolderDuringTransferStopsBeforeSendingParts() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes(size = 2_500)
            val organization = JSONObject().put("sourceKey", "external:DCIM/Camera")
                .put("volume", "external").put("path", "DCIM/Camera")
                .put("preserveFolders", false).put("createAlbums", false).toString()
            val queued = enqueueMediaJob(env, uri, bytes.size.toLong(), organization = organization)
            var changed = false
            val hook = TransferHook { boundary ->
                if (boundary == TransferBoundary.PATCH_BEFORE && !changed) {
                    changed = true
                    runBlocking {
                        env.repository.updateSettings(env.repository.getSettings().copy(
                            sourceFolders = listOf("external:Pictures/Screenshots"),
                        ))
                    }
                }
            }
            val stopped = engine(env, hook = hook).processNext("w1")!!
            assertTrue(changed)
            assertEquals(UploadJobState.CANCELLED, stopped.state)
            assertEquals(UploadJobState.CANCELLED, env.repository.getJob(queued.id)?.state)
            assertEquals(0, server.patchCount)
        } } } finally { server.stop() }
    }

    @Test
    fun deselectingFolderBeforeCompletionDoesNotCommitUpload() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes(size = 2_500)
            val organization = JSONObject().put("sourceKey", "external:DCIM/Camera")
                .put("preserveFolders", false).put("createAlbums", false).toString()
            val queued = enqueueMediaJob(env, uri, bytes.size.toLong(), organization = organization)
            var changed = false
            val hook = TransferHook { boundary ->
                if (boundary == TransferBoundary.COMPLETE_BEFORE && !changed) {
                    changed = true
                    runBlocking { env.repository.updateSettings(env.repository.getSettings().copy(
                        sourceFolders = listOf("external:Pictures/Screenshots"))) }
                }
            }
            val stopped = engine(env, hook = hook).processNext("w1")!!
            assertTrue(changed)
            assertEquals(UploadJobState.CANCELLED, stopped.state)
            assertEquals(UploadJobState.CANCELLED, env.repository.getJob(queued.id)?.state)
            assertFalse(server.calls.any { it.method == "POST" && it.path.endsWith("/complete") })
        } } } finally { server.stop() }
    }

    @Test
    fun folderTargetAndAlbumRetryUseQueuedSettingsWithoutReuploadingBytes() {
        val server = FakeOpenBackyServer().start()
        try { SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enroll(env, server.origin(), server.secret)
            val (uri, bytes) = seedBytes(size = 2500)
            val organization = JSONObject().put("sourceKey", "external:DCIM/Camera").put("volume", "external").put("path", "DCIM/Camera").put("preserveFolders", true).put("createAlbums", true).toString()
            enqueueMediaJob(env, uri, bytes.size.toLong(), organization = organization)
            env.repository.updateSettings(env.repository.getSettings().copy(destination = app.openbacky.sync.state.SyncDestination(null, "new-destination")))
            server.failStatus = 503; server.failPathContains = "/album-item"; server.failTimes = 100
            val failed = engine(env).processNext("first")!!
            assertEquals(UploadJobState.FAILED_RETRYABLE, failed.state)
            assertEquals("complete", server.session(TEST_JOB_ID)?.status)
            assertEquals("44444444-4444-4444-8444-444444444444", server.session(TEST_JOB_ID)?.parent)
            val patches = server.patchCount
            server.failTimes = 0
            server.expireSessions = true
            assertEquals(TEST_JOB_ID, env.repository.getJob(TEST_JOB_ID)?.entryId)
            val record = env.repository.getMediaRecord("external", TEST_MEDIA_ID)!!
            env.repository.upsertMediaRecord(record.copy(size = 999, generation = 99))
            env.repository.transition(TEST_JOB_ID, UploadJobState.QUEUED)
            assertEquals(UploadJobState.COMPLETE, engine(env).processNext("retry")?.state)
            assertEquals(patches, server.patchCount)
            assertEquals(setOf(TEST_JOB_ID), server.albumEntries)
            assertTrue(server.backupRequests.all { it.getJSONObject("destination").getString("parentId") == TEST_PARENT })
        } } } finally { server.stop() }
    }

    @Test
    fun confirmedPartsReportProgressBeforeTheJobFinishes() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val seen = mutableListOf<Long>()
                val done: UploadJob = engine(env).processNext("w1") { confirmed, total ->
                    assertEquals(bytes.size.toLong(), total)
                    seen += confirmed
                }!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertTrue(seen.size >= 2)
                assertEquals(bytes.size.toLong(), seen.last())
                assertTrue(seen.zipWithNext().all { (previous, next) -> next > previous })
            }
        }
        server.stop()
    }

    @Test
    fun matchingRelayReplayDoesNotDuplicateAPart() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val firstKill = BoundaryKill(TransferBoundary.PATCH_AFTER)
                try {
                    engine(env, hook = firstKill).processNext("w1")
                    fail("expected interrupt after first confirmed-looking PATCH")
                } catch (_: InterruptedTransferException) {
                }
                val stored = env.repository.listJobs().jobs.single()
                assertEquals(UploadJobState.UPLOADING_PARTS, stored.state)
                assertEquals(0L, stored.confirmedOffset)
                assertEquals(1, server.session(TEST_JOB_ID)!!.parts.size)
                val resumed: UploadJob = engine(env).processNext("w2")!!
                assertEquals(UploadJobState.COMPLETE, resumed.state)
                assertEquals(1, server.session(TEST_JOB_ID)!!.parts.count { it.offset == 0L })
                assertEquals(3, server.session(TEST_JOB_ID)!!.parts.size)
            }
        }
        server.stop()
    }

    @Test
    fun processKillAfterDirectPutBeforeConfirmDoesNotDuplicatePart() {
        val server = FakeOpenBackyServer().start()
        server.defaultTransport = "direct"
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                try {
                    engine(env, hook = BoundaryKill(TransferBoundary.PUT_AFTER)).processNext("w1")
                    fail("expected interrupt after provider PUT")
                } catch (_: InterruptedTransferException) {
                }
                assertEquals(0, server.confirmCount)
                assertEquals(1, server.putCount)
                assertEquals(0, server.session(TEST_JOB_ID)!!.parts.size)
                val resumed: UploadJob = engine(env).processNext("w2")!!
                assertEquals(UploadJobState.COMPLETE, resumed.state)
                assertEquals(3, server.session(TEST_JOB_ID)!!.parts.size)
                assertEquals(1, server.session(TEST_JOB_ID)!!.parts.count { it.offset == 0L })
                assertTrue(server.putCount >= 2)
                assertEquals(3, server.confirmCount)
            }
        }
        server.stop()
    }

    @Test
    fun lostCompletionResponseStillCommitsFromIdempotentRetry() {
        val server = FakeOpenBackyServer().start()
        server.dropCompleteResponse = true
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 1_024)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertEquals(TEST_JOB_ID, done.entryId)
                assertTrue(server.completeCount >= 2)
            }
        }
        server.stop()
    }

    @Test
    fun expiredSessionIsPermanent() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 1_024)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                server.expireSessions = true
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.FAILED_PERMANENT, done.state)
                assertEquals(NativeErrorCode.UPLOAD_SESSION_EXPIRED, done.errorCode)
            }
        }
        server.stop()
    }

    @Test
    fun changedSourceSizeStopsTheRevision() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                FakeMediaContentProvider.replace(TEST_MEDIA_ID, ByteArray(80) { 1 })
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.FAILED_PERMANENT, done.state)
                assertEquals(NativeErrorCode.UPLOAD_SOURCE_CHANGED, done.errorCode)
                assertNull(server.session(TEST_JOB_ID))
            }
        }
        server.stop()
    }

    @Test
    fun checksumMismatchIsPermanent() {
        val server = FakeOpenBackyServer().start()
        server.checksumMismatch = true
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 1_024)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.FAILED_PERMANENT, done.state)
                assertEquals(NativeErrorCode.UPLOAD_CHECKSUM_MISMATCH, done.errorCode)
            }
        }
        server.stop()
    }

    @Test
    fun quotaExceededIsPermanent() {
        val server = FakeOpenBackyServer().start()
        server.quotaExceeded = true
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 1_024)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val done: UploadJob = engine(env).processNext("w1")!!
                assertEquals(UploadJobState.FAILED_PERMANENT, done.state)
                assertEquals(NativeErrorCode.UPLOAD_QUOTA_EXCEEDED, done.errorCode)
            }
        }
        server.stop()
    }

    @Test
    fun progressIsServerConfirmedOffsetOnly() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 2_500)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                val tracer = RecordingTracer()
                try {
                    engine(env, tracer, BoundaryKill(TransferBoundary.PATCH_BEFORE)).processNext("w1")
                    fail("expected interrupt before first PATCH")
                } catch (_: InterruptedTransferException) {
                }
                val stored = env.repository.listJobs().jobs.single()
                assertEquals(0L, stored.confirmedOffset)
                assertFalse(tracer.events.any { it.first == "part_confirmed" })
            }
        }
        server.stop()
    }

    @Test
    fun serializesActiveTransfers() {
        val server = FakeOpenBackyServer().start()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val first = seedBytes(id = "10001", size = 1_024, fill = 3)
                val second = seedBytes(id = "10002", size = 1_024, fill = 9)
                enqueueMediaJob(env, first.first, 1_024, id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", mediaId = "10001")
                enqueueMediaJob(env, second.first, 1_024, id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", mediaId = "10002")
                val worker = engine(env)
                coroutineScope {
                    val a = async { worker.processNext("w1") }
                    val b = async { worker.processNext("w2") }
                    val results: List<UploadJob?> = listOf(a.await(), b.await())
                    assertEquals(2, results.count { it?.state == UploadJobState.COMPLETE })
                }
            }
        }
        server.stop()
    }

    @Test
    fun interruptionAtEachBoundaryThenResumesWithoutDuplicateParts() {
        val boundaries: List<TransferBoundary> = listOf(
            TransferBoundary.GET_BEFORE,
            TransferBoundary.CREATE_BEFORE,
            TransferBoundary.CREATE_AFTER,
            TransferBoundary.PATCH_BEFORE,
            TransferBoundary.PATCH_AFTER,
            TransferBoundary.COMPLETE_BEFORE,
            TransferBoundary.COMPLETE_AFTER,
        )
        for (boundary in boundaries) {
            val server = FakeOpenBackyServer().start()
            SyncEnvironment.inMemory(testContext()).use { env ->
                runBlocking {
                    enroll(env, server.origin(), server.secret)
                    val (uri, bytes) = seedBytes(id = "b-${boundary.name}", size = 2_500)
                    enqueueMediaJob(env, uri, bytes.size.toLong(), mediaId = "b-${boundary.name}")
                    try {
                        engine(env, hook = BoundaryKill(boundary)).processNext("w1")
                    } catch (_: InterruptedTransferException) {
                    }
                    val resumed: UploadJob = engine(env).processNext("w2") ?: env.repository.listJobs().jobs.single().let { summary ->
                        fail("resume returned null after $boundary state=${summary.state}")
                        error("unreachable")
                    }
                    if (resumed.state != UploadJobState.COMPLETE && resumed.state != UploadJobState.FAILED_PERMANENT) {
                        // CREATE_BEFORE may leave CREATING_SESSION; claimNext still picks it up.
                        val again: UploadJob? = engine(env).processNext("w3")
                        assertEquals("after $boundary", UploadJobState.COMPLETE, (again ?: resumed).state)
                    } else {
                        assertEquals("after $boundary", UploadJobState.COMPLETE, resumed.state)
                    }
                    val session = server.session(TEST_JOB_ID)
                    if (session != null) {
                        assertEquals("after $boundary", session.parts.size, session.parts.distinctBy { it.offset }.size)
                    }
                }
            }
            server.stop()
        }
    }

    @Test
    fun logsDoNotContainTokensSignedUrlsObjectKeysOrFilenames() {
        val server = FakeOpenBackyServer().start()
        server.defaultTransport = "direct"
        val tracer = RecordingTracer()
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = seedBytes(size = 1_024)
                enqueueMediaJob(env, uri, bytes.size.toLong())
                engine(env, tracer).processNext("w1")
            }
        }
        val text: String = tracer.rendered() + server.calls.joinToString { "${it.method} ${it.path}" }
        assertFalse(text.contains(server.secret))
        assertFalse(text.contains("signed"))
        assertFalse(text.contains("objectKey"))
        assertFalse(text.contains("IMG_"))
        assertFalse(text.contains("Bearer "))
        assertFalse(DiagnosticSanitizer.containsForbidden(text))
        server.stop()
    }

    @Test
    fun fixtureSessionEnvelopeIsAccepted() {
            val raw = JSONObject(fixture("upload-session.json"))
        val created = raw.getJSONObject("createResponse").getJSONObject("body")
        val session: RemoteUploadSession = parseSessionObject(created)
        assertEquals(8_388_608L, session.partSize)
        assertEquals("relay", session.transport)
        assertEquals(0L, session.offset)
        val selfHostedConnector = parseSessionObject(
            JSONObject().put("id", session.id).put("offset", 0).put("size", 1).put("connectorId", "c1"),
        )
        assertEquals("relay", selfHostedConnector.transport)
        assertFalse(selfHostedConnector.direct)
        val grant = raw.getJSONObject("directPartGrant")
        assertTrue(grant.getString("url").startsWith("https://"))
        val replay = raw.getJSONObject("directPartReplay")
        assertTrue(replay.getBoolean("replay"))
    }

    private fun engine(
        env: SyncEnvironment,
        tracer: UploadTracer = UploadTracer.NONE,
        hook: TransferHook = TransferHook.NONE,
    ): NativeUploadEngine = NativeUploadEngine(
        repository = env.repository,
        resolver = testContext().contentResolver,
        cleartextAllowed = true,
        retry = RetryPolicy(maxAttempts = 3, baseDelayMs = 1, jitter = 0.0),
        sleeper = {},
        tracer = tracer,
        hook = hook,
    )
}
