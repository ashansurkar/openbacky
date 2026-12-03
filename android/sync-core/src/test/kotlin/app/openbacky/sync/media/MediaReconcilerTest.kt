package app.openbacky.sync.media

import app.openbacky.sync.state.DefaultSyncSettings
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.state.NewUploadJob
import app.openbacky.sync.state.PICKED_VOLUME
import app.openbacky.sync.state.SourceSignature
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.UUID
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
class MediaReconcilerTest {
    private val ids = AtomicInteger(0)

    private fun newId(): String = "00000000-0000-4000-8000-${ids.incrementAndGet().toString().padStart(12, '0')}"

    @Test fun unchangedScansPreserveRecordTimestampButEditsAndLostAccessUpdateIt() = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enable(env,true)
            val catalog=FakeMediaCatalog(mutableListOf(photo()))
            val reconciler=MediaReconciler(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            reconciler.reconcile("first")
            val first=env.repository.getMediaRecord("external","10001")!!
            env.clock.advance(1000);reconciler.reconcile("unchanged")
            assertEquals(first,env.repository.getMediaRecord("external","10001"))
            catalog.remove("external:10001");catalog.add(photo(generation=8))
            reconciler.reconcile("edited")
            assertEquals(env.clock.nowMillis(),env.repository.getMediaRecord("external","10001")!!.updatedAt)
            env.clock.advance(1000);catalog.remove("external:10001");reconciler.reconcile("lost")
            val lost=env.repository.getMediaRecord("external","10001")!!
            assertEquals(MediaObservedState.UNAVAILABLE,lost.observedState)
            env.clock.advance(1000);reconciler.reconcile("still-lost")
            assertEquals(lost,env.repository.getMediaRecord("external","10001"))
        }
    }

    @Test
    fun reconciliationPreservesAndRefreshesOriginalFilename() {
        val item = photo(mediaId = "1").copy(displayName = "IMG_20261018.jpg")
        val catalog = FakeMediaCatalog(mutableListOf(item))
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = true)
            val reconciler = MediaReconciler(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId)
            reconciler.reconcile("first")
            assertEquals(item.displayName, env.repository.listJobs().jobs.single().name)
            reconciler.reconcile("again")
            assertEquals(item.displayName, env.repository.getMediaRecord(item.volume, item.mediaId)?.displayName)
        } }
    }

    @Test
    fun selectedFoldersFreezeOrganizationAndDoNotRedirectQueuedJobs() {
        val camera = photo(mediaId = "1").copy(relativePath = "DCIM/Camera/", folderId = "10")
        val screenshots = photo(mediaId = "2").copy(relativePath = "Pictures/Screenshots/", folderId = "11")
        val catalog = FakeMediaCatalog(mutableListOf(camera, screenshots))
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = true)
            val original = env.repository.getSettings().copy(sourceFolders = listOf(camera.folderKey()), preserveFolders = true, createAlbums = true)
            env.repository.updateSettings(original)
            val reconciler = MediaReconciler(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId)
            reconciler.reconcile("selected")
            val first = env.repository.getJob(env.repository.listJobs().jobs.single().id)!!
            assertEquals("external:1", first.mediaKey)
            val organization = org.json.JSONObject(first.organization!!)
            assertEquals("external:DCIM/Camera", organization.getString("sourceKey"))
            assertEquals("DCIM/Camera", organization.getString("path"))
            assertTrue(organization.getBoolean("createAlbums"))
            env.repository.updateSettings(original.copy(sourceFolders = null, preserveFolders = false, createAlbums = false, destination = SyncDestination(null, null), constraints = emptyList()))
            reconciler.reconcile("all")
            assertEquals(2, env.repository.listJobs().jobs.size)
            assertEquals(first, env.repository.getJob(first.id))
            val second = env.repository.listJobs().jobs.first { it.mediaKey == "external:2" }
            assertEquals(SyncDestination(null, null), second.destination)
            assertTrue(env.repository.getSettings().constraints.isEmpty())
            val flat = org.json.JSONObject(env.repository.getJob(second.id)?.organization!!)
            assertEquals(screenshots.folderKey(), flat.getString("sourceKey"))
            assertFalse(flat.getBoolean("preserveFolders"))
            assertFalse(flat.getBoolean("createAlbums"))
        } }
    }

    @Test
    fun deselectingFolderStopsPendingJobsButKeepsCompletedAndPickedUploads() {
        val camera = photo(mediaId = "1").copy(relativePath = "DCIM/Camera/", folderId = "10")
        val screenshot = photo(mediaId = "2").copy(relativePath = "Pictures/Screenshots/", folderId = "11")
        val retry = photo(mediaId = "3").copy(relativePath = "Pictures/Screenshots/", folderId = "11")
        val catalog = FakeMediaCatalog(mutableListOf(camera, screenshot, retry))
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = true)
            val reconciler = MediaReconciler(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId)
            reconciler.reconcile("all")
            val jobs = env.repository.listJobs().jobs.associateBy { it.mediaKey }
            val completed = jobs.getValue("external:1")
            env.repository.transition(completed.id, UploadJobState.CREATING_SESSION)
            env.repository.transition(completed.id, UploadJobState.UPLOADING_PARTS)
            env.repository.transition(completed.id, UploadJobState.COMPLETING)
            env.repository.transition(completed.id, UploadJobState.COMPLETE, entryId = "remote-file")
            val retryJob = jobs.getValue("external:3")
            env.repository.transition(retryJob.id, UploadJobState.CREATING_SESSION)
            env.repository.transition(retryJob.id, UploadJobState.FAILED_RETRYABLE)
            val picked = env.repository.enqueue(NewUploadJob(
                id = newId(),
                source = SourceSignature(PICKED_VOLUME, "manual", null, 10, env.clock.nowMillis(), "image/jpeg"),
                destination = SyncDestination(null, null),
                initialState = UploadJobState.QUEUED,
            ))

            env.repository.updateSettings(env.repository.getSettings().copy(sourceFolders = listOf(camera.folderKey())))
            assertEquals(UploadJobState.COMPLETE, env.repository.getJob(completed.id)?.state)
            assertEquals(UploadJobState.CANCELLED, env.repository.getJob(jobs.getValue("external:2").id)?.state)
            assertEquals(UploadJobState.CANCELLED, env.repository.getJob(retryJob.id)?.state)
            assertEquals(UploadJobState.QUEUED, env.repository.getJob(picked.id)?.state)
            reconciler.reconcile("selected")
            assertTrue(env.repository.listActiveJobsForMedia("external:2").isEmpty())
            val stale = env.repository.enqueueAutomatic(NewUploadJob(
                id = newId(),
                source = SourceSignature(screenshot.volume, screenshot.mediaId, screenshot.generation,
                    screenshot.size, screenshot.dateModified, screenshot.mime),
                destination = SyncDestination(null, null),
                initialState = UploadJobState.QUEUED,
            ), screenshot.folderKey())
            assertNull(stale)
            env.repository.updateSettings(env.repository.getSettings().copy(sourceFolders = null))
            reconciler.reconcile("reselected")
            assertEquals(1, env.repository.listActiveJobsForMedia("external:2").size)
        } }
    }

    @Test
    fun deselectingFolderCancelsUncommittedCompletion() {
        val item = photo().copy(relativePath = "DCIM/Camera/")
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = true)
            MediaReconciler(env.repository, FakeMediaCatalog(mutableListOf(item)),
                FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId).reconcile("all")
            val job = env.repository.listJobs().jobs.single()
            env.repository.transition(job.id, UploadJobState.CREATING_SESSION)
            env.repository.transition(job.id, UploadJobState.UPLOADING_PARTS)
            env.repository.transition(job.id, UploadJobState.COMPLETING)
            env.repository.updateSettings(env.repository.getSettings().copy(sourceFolders = listOf("external:Other")))
            assertEquals(UploadJobState.CANCELLED, env.repository.getJob(job.id)?.state)
        } }
    }

    @Test
    fun legacyJobsAreClassifiedBeforeFolderSelectionCancelsThem() {
        val kept = photo(mediaId = "21", dateAdded = 1L).copy(relativePath = "DCIM/Camera/")
        val removed = photo(mediaId = "22", dateAdded = 1L).copy(relativePath = "Pictures/Screenshots/")
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = false)
            val catalog = FakeMediaCatalog(mutableListOf(kept, removed))
            val reconciler = MediaReconciler(env.repository, catalog,
                FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId)
            for (item in listOf(kept, removed)) {
                env.repository.enqueue(NewUploadJob(id = newId(),
                    source = SourceSignature(item.volume, item.mediaId, item.generation,
                        item.size, item.dateModified, item.mime),
                    destination = env.repository.getSettings().destination,
                    initialState = UploadJobState.QUEUED))
            }
            env.repository.updateSettings(env.repository.getSettings().copy(sourceFolders = listOf(kept.folderKey())))
            val before = env.repository.listJobs().jobs.associateBy { it.mediaKey }
            assertEquals(UploadJobState.QUEUED, before.getValue(kept.mediaKey()).state)
            assertEquals(UploadJobState.QUEUED, before.getValue(removed.mediaKey()).state)
            reconciler.reconcile("classify")
            val after = env.repository.listJobs().jobs.associateBy { it.mediaKey }
            assertEquals(UploadJobState.QUEUED, after.getValue(kept.mediaKey()).state)
            assertEquals(kept.folderKey(), org.json.JSONObject(
                env.repository.getJob(after.getValue(kept.mediaKey()).id)!!.organization!!).getString("sourceKey"))
            assertEquals(UploadJobState.CANCELLED, after.getValue(removed.mediaKey()).state)
        } }
    }

    @Test
    fun newMediaBaselineIsSavedAtEnablementBeforeAnyScan() {
        SyncEnvironment.inMemory(testContext()).use { env -> runBlocking {
            enable(env, includeExisting = false)
            assertEquals(env.clock.nowMillis(), env.repository.getSettings().baselineAt)
            assertTrue(env.repository.listMediaRecords().isEmpty())
        } }
    }

    @Test
    fun duplicateDisplayNamesHaveDifferentFolderIdentity() {
        val first = photo().copy(relativePath = "DCIM/Camera/", volume = "external_primary")
        assertTrue(first.folderKey() != first.copy(volume = "sdcard").folderKey())
        assertTrue(first.folderKey() != first.copy(relativePath = "Pictures/Camera/").folderKey())
        assertTrue(first.copy(relativePath = null, folderId = "10").folderKey() != first.copy(relativePath = null, folderId = "11").folderKey())
    }

    @Test
    fun duplicateScanDoesNotCreateDuplicateJobs() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo(dateAdded = 1_789_718_100_000L))
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                val reconciler = MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId)
                reconciler.reconcile("enable")
                reconciler.reconcile("foreground")
                assertEquals(1, env.repository.listJobs().jobs.size)
                assertEquals(1, env.repository.listMediaRecords().size)
            }
        }
    }

    @Test
    fun defaultBaselineSkipsExistingAndQueuesNewMedia() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        val existing = photo(mediaId = "10001", dateAdded = 1_789_717_000_000L)
        val fresh = photo(mediaId = "10002", dateAdded = 1_789_718_100_000L)
        catalog.replaceAll(listOf(existing, fresh))
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = false)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("enable")
                val jobs = env.repository.listJobs().jobs
                assertEquals(listOf("external:10002"), jobs.map { it.mediaKey })
                assertEquals(2, env.repository.listMediaRecords().size)
            }
        }
    }

    @Test
    fun includeExistingQueuesAccessibleLibrary() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo(dateAdded = 1_789_717_000_000L))
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("existing")
                assertEquals(1, env.repository.listJobs().jobs.size)
            }
        }
    }

    @Test
    fun editedGenerationCancelsOldStreamAndEnqueuesNewRevision() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo(generation = 7, size = 100, dateModified = 1_789_718_000_000L))
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                val reconciler = MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId)
                reconciler.reconcile("first")
                catalog.replaceAll(listOf(photo(generation = 8, size = 200, dateModified = 1_789_718_200_000L)))
                reconciler.reconcile("edited")
                val jobs = env.repository.listJobs().jobs
                assertEquals(2, jobs.size)
                assertEquals(1, jobs.count { it.state == UploadJobState.CANCELLED })
                assertEquals(1, jobs.count { it.state == UploadJobState.QUEUED })
                val queued = jobs.single { it.state == UploadJobState.QUEUED }
                assertEquals(200, queued.size)
            }
        }
    }

    @Test
    fun deniedAccessMarksPermissionLostWithoutDeletingConfirmedWork() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo())
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                val reconciler = MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId)
                reconciler.reconcile("full")
                permissions.access = MediaAccess.NONE
                catalog.replaceAll(emptyList())
                reconciler.reconcile("revoked")
                val record = env.repository.listMediaRecords().single()
                assertEquals(MediaObservedState.PERMISSION_LOST, record.observedState)
                assertEquals(1, env.repository.listJobs().jobs.size)
                assertEquals(UploadJobState.QUEUED, env.repository.listJobs().jobs.single().state)
            }
        }
    }

    @Test
    fun fullAccessMissingItemIsUnavailableNotUserDeletion() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo())
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                val reconciler = MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId)
                reconciler.reconcile("full")
                catalog.replaceAll(emptyList())
                reconciler.reconcile("removed")
                assertEquals(MediaObservedState.UNAVAILABLE, env.repository.listMediaRecords().single().observedState)
                assertEquals(1, env.repository.listJobs().jobs.size)
            }
        }
    }

    @Test
    fun pendingTrashedZeroByteAndPlaceholderAreNotQueued() {
        val catalog = FakeMediaCatalog(
            mutableListOf(
                photo(mediaId = "1", observed = MediaObservedState.PENDING),
                photo(mediaId = "2", observed = MediaObservedState.TRASHED),
                photo(mediaId = "3", size = 0, observed = MediaObservedState.ZERO_BYTE),
                photo(mediaId = "4", observed = MediaObservedState.CLOUD_PLACEHOLDER),
            ),
        )
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("scan")
                assertEquals(0, env.repository.listJobs().jobs.size)
                assertEquals(4, env.repository.listMediaRecords().size)
            }
        }
    }

    @Test
    fun imageOnlyAccessIgnoresVideos() {
        val catalog = FakeMediaCatalog(
            mutableListOf(
                photo(mediaId = "1"),
                photo(mediaId = "2", kind = MediaKind.VIDEO, mime = "video/mp4"),
            ),
        )
        val permissions = FakeMediaPermissionReader(MediaAccess.IMAGES_ONLY)
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("images")
                assertEquals(listOf("external:1"), env.repository.listJobs().jobs.map { it.mediaKey })
            }
        }
    }

    @Test
    fun missingDestinationBlocksWithoutQueuingTransfer() {
        val catalog = FakeMediaCatalog()
        catalog.add(photo())
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                env.repository.updateSettings(
                    DefaultSyncSettings.VALUE.copy(enabled = true, includeExisting = true, destination = null),
                )
                MediaReconciler(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock, ::newId)
                    .reconcile("no-dest")
                assertEquals(UploadJobState.NEEDS_DESTINATION, env.repository.listJobs().jobs.single().state)
            }
        }
    }

    @Test
    fun processDeathBetweenDiscoveryAndEnqueueIsIdempotent() {
        val name = "openbacky-media-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        val catalog = FakeMediaCatalog()
        catalog.add(photo())
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        SyncEnvironment.onFile(testContext(), name).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("scan")
            }
        }
        SyncEnvironment.onFile(testContext(), name).use { restored ->
            runBlocking {
                MediaReconciler(restored.repository, catalog, permissions, restored.clock, ::newId).reconcile("resume")
                assertEquals(1, restored.repository.listJobs().jobs.size)
                assertEquals(1, restored.repository.listMediaRecords().size)
            }
        }
    }

    @Test
    fun identityNeverUsesFilesystemPath() {
        val item = photo()
        assertTrue(item.uri.startsWith("content://"))
        assertFalse(item.uri.contains("/storage/"))
        assertFalse(item.mediaId.contains("/"))
    }

    @Test
    fun hostileMimeIsNotQueued() {
        val catalog = FakeMediaCatalog()
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        catalog.add(photo(mime = "image/jpeg; filename=\"../../etc/passwd\""))
        catalog.add(photo(mediaId = "10002", mime = "text/html"))
        SyncEnvironment.inMemory(testContext()).use { env ->
            runBlocking {
                enable(env, includeExisting = true)
                MediaReconciler(env.repository, catalog, permissions, env.clock, ::newId).reconcile("scan")
                assertEquals(0, env.repository.listJobs().jobs.size)
                assertEquals(2, env.repository.listMediaRecords().size)
            }
        }
    }
}

private suspend fun enable(env: SyncEnvironment, includeExisting: Boolean) {
    env.repository.updateSettings(
            DefaultSyncSettings.VALUE.copy(
                enabled = true,
                includeExisting = includeExisting,
                destination = SyncDestination(null, "33333333-3333-4333-8333-333333333333"),
            ),
        )
}

private fun photo(
    mediaId: String = "10001",
    generation: Long? = 7,
    size: Long = 12_582_912,
    dateAdded: Long = 1_789_718_100_000L,
    dateModified: Long = 1_789_718_000_000L,
    mime: String? = "image/jpeg",
    kind: MediaKind = MediaKind.IMAGE,
    observed: MediaObservedState = MediaObservedState.ACCESSIBLE,
): DiscoveredMedia = DiscoveredMedia(
    volume = "external",
    mediaId = mediaId,
    uri = "content://media/external/images/media/$mediaId",
    generation = generation,
    dateAdded = dateAdded,
    dateModified = dateModified,
    size = size,
    mime = mime,
    bucket = "Camera",
    kind = kind,
    observedState = observed,
)
