package app.openbacky.sync.media

import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import app.openbacky.sync.upload.enroll
import app.openbacky.sync.scheduler.ScheduleKind
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class DeviceLibraryTest {
    private fun checksum(bytes: ByteArray) = app.openbacky.sync.upload.ContentPartReader.hex(java.security.MessageDigest.getInstance("SHA-256").digest(bytes))
    private val media = DiscoveredMedia("external", "42", "content://media/external/images/media/42", 7, 1_000, 2_000, 20, "image/jpeg", "Camera", MediaKind.IMAGE, MediaObservedState.ACCESSIBLE, relativePath = "DCIM/Camera", displayName = "photo.jpg")
    private val destination = SyncDestination(null, null)
    private val selection get() = listOf(DeviceMediaSelection(media.mediaKey(), media.signature().encode()))

    @Test fun traversalLoadsOnceAndRejectsExpiredOrForeignCursors(): Unit = runBlocking {
        var now = 0L
        val pages = DeviceMediaPages { now }
        var loads = 0
        val load: suspend () -> List<DeviceMediaItem> = {
            loads++
            (0 until 250).map { val m=media.copy(mediaId="$it");DeviceMediaItem(m,m.signature().encode(),emptyList()) }
        }
        val first=pages.page("owner",MediaAccess.FULL,null,"",null,100,load=load)
        val second=pages.page("owner",MediaAccess.FULL,null,"",first.next,100,load=load)
        assertEquals(1,loads);assertEquals(100,second.items.size)
        assertEquals(first.snapshot,second.snapshot)
        assertTrue(first.items.map { it.media.mediaKey() }.intersect(second.items.map { it.media.mediaKey() }.toSet()).isEmpty())
        try { pages.page("other",MediaAccess.FULL,null,"",second.next,100,load=load);fail("Foreign cursor") } catch (_: IllegalArgumentException) {}
        val fresh=pages.page("owner",MediaAccess.FULL,null,"",null,100,load=load)
        now=300001
        try { pages.page("owner",MediaAccess.FULL,null,"",fresh.next,100,load=load);fail("Expired cursor") } catch (_: IllegalArgumentException) {}
        val selected=pages.page("owner",MediaAccess.SELECTED,null,"",null,100,load=load)
        assertEquals("100",selected.next)
        pages.page("owner",MediaAccess.SELECTED,null,"",selected.next,100,load=load)
        assertEquals(4,loads)
    }

    @Test fun photosPageUsesCaptureTimeBeforeLimitingResults(): Unit = runBlocking {
        val pages = DeviceMediaPages { 0L }
        fun item(id: String, taken: Long?, added: Long): DeviceMediaItem {
            val source = media.copy(mediaId=id, dateTaken=taken, dateAdded=added)
            return DeviceMediaItem(source, source.signature().encode(), emptyList())
        }
        val items = listOf(item("morning", 8_000, 30_000), item("fallback", null, 12_000), item("afternoon", 16_000, 10_000))
        val sort = DeviceMediaPages.Sort.fromWire("content")
        val first = pages.page("owner", MediaAccess.FULL, null, "", null, 1, sort) { items }
        assertEquals("afternoon", first.items.single().media.mediaId)
        val second = pages.page("owner", MediaAccess.FULL, null, "", first.next, 2, sort) { error("Reused snapshot") }
        assertEquals(listOf("fallback","morning"),second.items.map { it.media.mediaId })
        val range = DeviceMediaPages.TakenRange(8_000,16_000)
        val ranged = pages.page("owner", MediaAccess.FULL, null, "", null, 1, sort, range) { items }
        assertEquals("fallback",ranged.items.single().media.mediaId)
        assertEquals(2,ranged.total)
        val last = pages.page("owner", MediaAccess.FULL, null, "", ranged.next, 1, sort, range) { error("Reused snapshot") }
        assertEquals("morning",last.items.single().media.mediaId)
        assertNull(last.next)
        try {
            pages.page("owner", MediaAccess.FULL, null, "", ranged.next, 1, sort) { items }
            fail("A filtered cursor cannot continue outside its date range")
        } catch (_: IllegalArgumentException) {}
    }

    @Test fun fileSizeSortUsesTheWholeFilteredCatalogAndPreservesNewestFirstTies(): Unit = runBlocking {
        val pages = DeviceMediaPages { 0L }
        fun item(id: String, size: Long, name: String = "photo.jpg", path: String = "DCIM/Camera"): DeviceMediaItem {
            val source = media.copy(mediaId = id, size = size, relativePath = path, displayName = name)
            return DeviceMediaItem(source, source.signature().encode(), emptyList())
        }
        val entries = listOf(item("newer", 100), item("older", 100), item("small", 0),
            item("large", 500), item("other-folder", 2_000, path = "DCIM/Screenshots"), item("other-name", 1_000, name = "movie.mp4"))
        val folder = media.folderKey()
        val largest = DeviceMediaPages.Sort.LARGEST
        val smallest = DeviceMediaPages.Sort.SMALLEST
        val first = pages.page("owner", MediaAccess.FULL, folder, "photo", null, 2, largest) { entries }
        assertEquals(listOf("large", "newer"), first.items.map { it.media.mediaId })
        assertEquals(4, first.total)
        assertEquals(6, first.deviceTotal)
        val second = pages.page("owner", MediaAccess.FULL, folder, "photo", first.next, 2, largest) { error("Reused snapshot") }
        assertEquals(listOf("older", "small"), second.items.map { it.media.mediaId })
        assertNull(second.next)
        try {
            pages.page("owner", MediaAccess.FULL, folder, "photo", first.next, 2, smallest) { entries }
            fail("A cursor must stay bound to its sort order")
        } catch (_: IllegalArgumentException) {}
        val ascending = pages.page("owner", MediaAccess.SELECTED, folder, "photo", null, 2, smallest) { entries }
        assertEquals(listOf("small", "newer"), ascending.items.map { it.media.mediaId })
        val next = pages.page("owner", MediaAccess.SELECTED, folder, "photo", ascending.next, 2, smallest) { entries }
        assertEquals(listOf("older", "large"), next.items.map { it.media.mediaId })
    }

    @Test fun displayCachePersistsAcrossReopenAndIsIsolatedFromAccountRevisionHistoryAndCleanup(): Unit = runBlocking {
        val name = "openbacky-display-cache-${java.util.UUID.randomUUID()}.db"
        val credentials = InMemoryDeviceCredentialStore()
        val clock = FakeSyncClock(1_789_718_000_000L)
        val catalog = FakeMediaCatalog(mutableListOf(media))
        fun library(env: SyncEnvironment) = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),clock)
        val hint = DeviceLibrary.StatusHint(selection.single(),"backed-up","entry")
        SyncEnvironment.onFile(testContext(),name,clock,credentials).use { env ->
            enroll(env,"https://example.com","secret")
            env.repository.recordVerifiedCopy(media.signature(),"entry",destination,"session-1")
            library(env).cacheStatuses("account","https://example.com","session-1",listOf(hint))
        }
        SyncEnvironment.onFile(testContext(),name,clock,credentials).use { env ->
            val lib = library(env)
            assertEquals("entry",lib.cachedStatuses(lib.items(),"account")[media.mediaKey()]?.entryId)
            assertTrue(lib.cachedStatuses(lib.items(),"other-account").isEmpty())
            assertEquals(1,lib.cachedFolderUploads(lib.accessible(),"account","session-1").getValue(media.folderKey()).images)
            assertTrue(lib.cachedFolderUploads(lib.accessible(),"other-account","session-1").isEmpty())
            try { lib.cacheStatuses("account","https://other.example","session-1",listOf(hint)); fail("Other servers must fail") } catch (_: IllegalArgumentException) {}
            try { lib.cacheStatuses("account","https://example.com","other-session",listOf(hint)); fail("Other sessions must fail") } catch (_: IllegalArgumentException) {}
            catalog.remove(media.mediaKey()); catalog.add(media.copy(generation=8))
            assertTrue(lib.cachedFolderUploads(lib.accessible(),"account","session-1").isEmpty())
            assertTrue(lib.cachedStatuses(lib.items(),"account").isEmpty())
            try { lib.cacheStatuses("account","https://example.com","session-1",listOf(hint)); fail("Edited revisions must fail") } catch (_: IllegalArgumentException) {}
            catalog.remove(media.mediaKey()); catalog.add(media)
            env.repository.recordVerifiedCopy(media.signature(),"another-entry",destination,"session-1")
            assertTrue(lib.cachedStatuses(lib.items(),"account").isEmpty())
            lib.cacheStatuses("account","https://example.com","session-1",listOf(hint))
            clock.advance(86_400_001)
            assertTrue(lib.cachedStatuses(lib.items(),"account").isEmpty())
            lib.cacheStatuses("account","https://example.com","session-1",listOf(hint))
            env.repository.clearControlledState()
            assertTrue(env.database.deviceStatuses().get("account","https://example.com","session-1",listOf(media.mediaKey()),0,0,Long.MAX_VALUE).isEmpty())
        }
        testContext().deleteDatabase(name)
    }

    @Test fun negativeCacheNeedsNoReceiptButCannotBecomeAnUploadedClaim(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","secret")
            val lib = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            lib.cacheStatuses("account","https://example.com","session-1",listOf(DeviceLibrary.StatusHint(selection.single(),"not-backed-up",null)))
            assertEquals("not-backed-up",lib.cachedStatuses(lib.items(),"account")[media.mediaKey()]?.state)
            // A miss outlives the daily match window so Upload can skip a library search for a week.
            env.clock.advance(BackupMatchEngine.MAX_AGE_MS+1)
            assertEquals("not-backed-up",lib.cachedStatuses(lib.items(),"account")[media.mediaKey()]?.state)
            env.clock.advance(BackupMatchEngine.MISSING_MAX_AGE_MS-BackupMatchEngine.MAX_AGE_MS)
            assertTrue(lib.cachedStatuses(lib.items(),"account").isEmpty())
            lib.cacheStatuses("account","https://example.com","session-1",listOf(DeviceLibrary.StatusHint(selection.single(),"not-backed-up",null)))
            try { lib.cacheStatuses("account","https://example.com","session-1",listOf(DeviceLibrary.StatusHint(selection.single(),"backed-up","missing"))); fail("No receipt must fail") } catch (_: IllegalArgumentException) {}
            assertTrue(env.repository.localUploadHistory().isEmpty())
            val profile = env.repository.getProfile()!!
            env.repository.upsertProfile(profile.copy(deviceSessionId="new-session"))
            assertTrue(env.database.deviceStatuses().get("account","https://example.com","session-1",listOf(media.mediaKey()),0,0,Long.MAX_VALUE).isEmpty())
            env.repository.markStopped()
            assertEquals(1,lib.items().size)
            assertTrue(lib.cachedStatuses(lib.items(),"account").isEmpty())
        }
    }

    @Test fun selectedMediaUsesIndexedLookupWithFreshRevisionAndPermissionChecks() {
        SyncEnvironment.inMemory(testContext()).use { env ->
            var current = media
            var fullScans = 0
            val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
            val catalog = object : MediaCatalog {
                override fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia> { fullScans++; return listOf(current) }
                override fun find(access: MediaAccess, kinds: Set<MediaKind>, keys: Set<String>): List<DiscoveredMedia> {
                    assertEquals(setOf(media.mediaKey()), keys)
                    return if (access.allows(current.kind)) listOf(current) else emptyList()
                }
            }
            val library = DeviceLibrary(env.repository, catalog, permissions, env.clock)
            repeat(20) { assertEquals(media, library.resolve(selection).single()) }
            runBlocking { assertEquals(media, library.items(setOf(media.mediaKey())).single().media) }
            assertEquals(0, fullScans)
            current = media.copy(generation = 8)
            try { library.resolve(selection); fail("Edited media must be rejected") } catch (_: IllegalArgumentException) {}
            current = media.copy(observedState = MediaObservedState.TRASHED)
            try { library.resolve(selection); fail("Trashed media must be rejected") } catch (_: IllegalArgumentException) {}
            current = media
            permissions.access = MediaAccess.NONE
            try { library.resolve(selection); fail("Revoked media must be rejected") } catch (_: IllegalArgumentException) {}
        }
    }

    @Test fun folderCountsMatchCurrentRevisionDestinationTypesAndSessionWithoutCountingDuplicateReceipts(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, "https://example.com", "device-secret-test")
            val video = media.copy(mediaId="43",kind=MediaKind.VIDEO,mime="video/mp4")
            val doc = media.copy(mediaId="44",volume="documents-test",kind=MediaKind.DOCUMENT,mime="application/pdf",relativePath="Documents")
            val catalog = FakeMediaCatalog(mutableListOf(media,video,doc))
            val library = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            env.repository.recordVerifiedCopy(media.signature(),"one",destination,"session-1")
            env.repository.recordVerifiedCopy(media.signature(),"duplicate",destination,"session-1")
            env.repository.recordVerifiedCopy(video.signature(),"video",SyncDestination(null,"other"),"session-1")
            env.repository.recordVerifiedCopy(doc.signature(),"document",destination,"session-1")
            library.enqueue(listOf(DeviceMediaSelection(video.mediaKey(),video.signature().encode())),destination,false,false,"session-1")
            val before = library.folderUploads(destination,"session-1")
            assertEquals(DeviceLibrary.FolderUploads(1,0,0),before[media.folderKey()])
            assertEquals(DeviceLibrary.FolderUploads(0,0,1),before[doc.folderKey()])
            assertEquals(DeviceLibrary.FolderUploads(0,1,0),library.folderUploads(SyncDestination(null,"other"),"session-1")[media.folderKey()])
            catalog.remove(media.mediaKey()); catalog.add(media.copy(generation=8))
            assertEquals(0,library.folderUploads(destination,"session-1")[media.folderKey()]!!.images)
            try { library.folderUploads(destination,"different-session"); fail("Other sessions must be rejected") } catch (_: IllegalArgumentException) {}
        }
    }

    @Test fun folderUploadValidatesTheConfirmedSnapshotAndWorksAbovePickerLimit(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, "https://example.com", "device-secret-test")
            val files = (1..125).map { media.copy(mediaId=it.toString()) }
            val catalog = FakeMediaCatalog(files.toMutableList())
            val library = DeviceLibrary(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            val before = library.previewFolder(media.folderKey(), setOf(MediaKind.IMAGE))
            assertEquals(125, before.count); assertEquals(2500L, before.size)
            catalog.add(media.copy(mediaId="126"))
            try { library.enqueueFolder(media.folderKey(), setOf(MediaKind.IMAGE), before.revision, destination,true,false,"session-1"); fail("Stale folder must fail") } catch (_: IllegalArgumentException) {}
            assertTrue(env.repository.localUploadHistory().isEmpty())
            val current = library.previewFolder(media.folderKey(), setOf(MediaKind.IMAGE))
            val result = library.enqueueFolder(media.folderKey(), setOf(MediaKind.IMAGE), current.revision,destination,true,false,"session-1")
            assertEquals(126, result.jobs.size); assertFalse(env.repository.getSettings().enabled)
            assertEquals(result.jobs.map { it.id },library.enqueueFolder(media.folderKey(),setOf(MediaKind.IMAGE),current.revision,destination,true,false,"session-1").jobs.map { it.id })
            for (job in result.jobs) {
                for (state in listOf(UploadJobState.CREATING_SESSION,UploadJobState.UPLOADING_PARTS,UploadJobState.COMPLETING)) env.repository.transition(job.id,state)
                env.repository.transition(job.id,UploadJobState.COMPLETE,entryId="remote-"+job.id)
            }
            assertTrue(library.enqueueFolder(media.folderKey(),setOf(MediaKind.IMAGE),current.revision,destination,true,false,"session-1").jobs.all { it.state == UploadJobState.COMPLETE })
            assertEquals(126,env.repository.localUploadHistory().size)
        }
    }

    @Test fun folderUploadsRejectAnotherDeviceSessionAndDoNotLeakDocumentsIntoPhotoBrowsing(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, "https://example.com", "device-secret-test")
            val doc = media.copy(volume="documents-test",kind=MediaKind.DOCUMENT,mime="application/pdf",relativePath="Documents",displayName="report.pdf")
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(doc)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            assertTrue(library.accessible().isEmpty())
            val preview = library.previewFolder(doc.folderKey(),setOf(MediaKind.DOCUMENT))
            try { library.enqueueFolder(doc.folderKey(),setOf(MediaKind.DOCUMENT),preview.revision,destination,true,true,"different-session"); fail("Other session must fail") } catch (_: IllegalArgumentException) {}
            assertTrue(env.repository.localUploadHistory().isEmpty())
            val job = library.enqueueFolder(doc.folderKey(),setOf(MediaKind.DOCUMENT),preview.revision,destination,true,true,"session-1").jobs.single()
            assertEquals("report.pdf",env.repository.listMediaRecords().single().displayName)
            assertFalse(org.json.JSONObject(job.organization!!).getBoolean("createAlbums"))
        }
    }

    @Test fun clearedAutomaticRevisionStaysClearedUntilExplicitlyRequestedAgain(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(enabled=true,destination=destination,includeExisting=true))
            val catalog=FakeMediaCatalog(mutableListOf(media))
            val reconciler=MediaReconciler(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            reconciler.reconcile("initial")
            val original=env.repository.localUploadHistory().single()
            env.repository.transition(original.id,UploadJobState.CANCELLED)
            env.repository.updateSettings(env.repository.getSettings().copy(includeExisting=false,baselineAt=0))
            assertEquals(0,reconciler.reconcile("background").queued)
            assertEquals(1,env.repository.localUploadHistory().size)
            assertEquals(1,reconciler.reconcile("explicit-existing",includeExisting=true).queued)
            assertFalse(env.repository.getSettings().includeExisting)
            assertEquals(2,env.repository.localUploadHistory().size)
        }
    }

    @Test fun deselectingAFileTypeCancelsOnlyItsAutomaticJobs(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(enabled=true,destination=destination,includeExisting=true))
            val video=media.copy(mediaId="43",kind=MediaKind.VIDEO,mime="video/mp4")
            MediaReconciler(env.repository,FakeMediaCatalog(mutableListOf(media,video)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock).reconcile("initial")
            val library=DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val manual=library.enqueue(selection,SyncDestination(null,"other-folder"),false,false,"session-1").jobs.single()
            env.repository.updateSettings(env.repository.getSettings().copy(mediaTypes=listOf(MediaKind.VIDEO)))
            assertEquals(UploadJobState.CANCELLED,env.repository.localUploadHistory().first { it.source == media.signature() }.state)
            assertEquals(UploadJobState.QUEUED,env.repository.localUploadHistory().first { it.source == video.signature() }.state)
            assertEquals(UploadJobState.QUEUED,env.repository.getJob(manual.id)!!.state)
        }
    }

    @Test fun existingPhotoSubsetPreservesVideoJobsRecordsAndSavedSelection(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(enabled=true,destination=destination,baselineAt=0))
            val video=media.copy(mediaId="43",kind=MediaKind.VIDEO,mime="video/mp4")
            val reconciler=MediaReconciler(env.repository,FakeMediaCatalog(mutableListOf(media,video)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            reconciler.reconcile("initial")
            val original=env.repository.localUploadHistory().associateBy { it.source.mime }
            env.repository.transition(original.getValue("image/jpeg").id,UploadJobState.CANCELLED)
            val saved=env.repository.getSettings()
            assertEquals(1,reconciler.reconcile("photos-only-existing",includeExisting=true,mediaTypes=setOf(MediaKind.IMAGE)).queued)
            assertEquals(saved,env.repository.getSettings())
            assertEquals(UploadJobState.QUEUED,env.repository.getJob(original.getValue("video/mp4").id)!!.state)
            assertEquals(MediaObservedState.ACCESSIBLE,env.repository.getMediaRecord(video.volume,video.mediaId)!!.observedState)
            assertEquals(3,env.repository.localUploadHistory().size)
        }
    }

    @Test fun localBrowsingWorksBeforeEnrollmentAndExcludesTrash(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val catalog = FakeMediaCatalog(mutableListOf(media, media.copy(mediaId="43", observedState=MediaObservedState.TRASHED)))
            val library = DeviceLibrary(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            assertEquals(listOf("photo.jpg"), library.items().map { it.media.displayName })
            assertTrue(library.items().single().backups.isEmpty())
        }
    }

    @Test fun editedSameSizeFilesRejectStaleTrashAndUploadSelections(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val catalog = FakeMediaCatalog(mutableListOf(media.copy(generation=8)))
            val library = DeviceLibrary(env.repository, catalog, FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            assertThrows(IllegalArgumentException::class.java) { library.resolve(selection) }
            assertTrue(env.repository.localUploadHistory().isEmpty())
        }
    }

    @Test fun manualUploadRetainsLocalIdentityAndDoesNotEnableBackup(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, "https://example.com", "device-secret-test")
            val library = DeviceLibrary(env.repository, FakeMediaCatalog(mutableListOf(media)), FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            val job = library.enqueue(selection, destination, true, true,"session-1").jobs.single()
            assertEquals(media.signature(), job.localSource())
            assertTrue(isPickedMediaKey(job.mediaKey))
            assertFalse(env.repository.getSettings().enabled)
            assertEquals(ScheduleKind.PICKED_TRANSFER, env.scheduler.scheduled.single().kind)
            assertEquals(job.id, library.enqueue(selection, destination, true, true,"session-1").jobs.single().id)
            assertEquals(1, env.repository.localUploadHistory().size)
            assertEquals(1, env.repository.listMediaRecords().size)
        }
    }

    @Test fun simultaneousAutomaticDiscoveryReusesManualUploadAndCompletedRevisionLinks(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env, "https://example.com", "device-secret-test")
            env.repository.updateSettings(DefaultSyncSettings.VALUE.copy(enabled=true, destination=destination))
            val library = DeviceLibrary(env.repository, FakeMediaCatalog(mutableListOf(media)), FakeMediaPermissionReader(MediaAccess.FULL), env.clock)
            val manual = library.enqueue(selection, destination, true, false,"session-1").jobs.single()
            val automatic = env.repository.enqueueAutomatic(NewUploadJob("automatic", media.signature(), destination, UploadJobState.QUEUED), media.folderKey())
            assertEquals(manual.id, automatic?.id)
            for (state in listOf(UploadJobState.CREATING_SESSION,UploadJobState.UPLOADING_PARTS,UploadJobState.COMPLETING)) env.repository.transition(manual.id,state)
            env.repository.transition(manual.id,UploadJobState.COMPLETE,entryId="remote-entry")
            assertEquals("remote-entry",library.items().single().backups.single().entryId)
            val edited = media.copy(generation=8)
            val changed = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(edited)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            assertTrue(changed.items().single().backups.isEmpty())
        }
    }

    @Test fun manualImportsUploadBytesAndRejectSameSizeEditsAtTransferTime(): Unit = runBlocking {
        app.openbacky.sync.upload.installFakeMediaProvider()
        val server = app.openbacky.sync.upload.FakeOpenBackyServer().start()
        try {
            SyncEnvironment.inMemory(testContext()).use { env ->
                enroll(env, server.origin(), server.secret)
                val (uri, bytes) = app.openbacky.sync.upload.seedBytes(id="local-library-transfer",size=1200)
                val file = app.openbacky.sync.upload.FakeMediaContentProvider.files[uri.lastPathSegment]!!
                val item = media.copy(uri=uri.toString(), mediaId="transfer", size=bytes.size.toLong(), dateModified=file.lastModified()/1000*1000)
                val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(item)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
                val selected = listOf(DeviceMediaSelection(item.mediaKey(),item.signature().encode()))
                library.enqueue(selected,destination,false,false,"session-1")
                val engine = app.openbacky.sync.upload.NativeUploadEngine(env.repository,testContext().contentResolver,true,sleeper={})
                val done = engine.processNext("local-worker",ClaimScope.PICKED)!!
                assertEquals(UploadJobState.COMPLETE,done.state)
                assertEquals(bytes.size.toLong(),server.session(done.id)?.offset)
                assertEquals(item.signature(),done.localSource())
                library.enqueue(selected,destination,false,false,"session-1")
                app.openbacky.sync.upload.FakeMediaContentProvider.generations[uri.lastPathSegment!!] = 8L
                val failed = engine.processNext("edited-worker",ClaimScope.PICKED)!!
                assertEquals(UploadJobState.FAILED_PERMANENT,failed.state)
                assertEquals(NativeErrorCode.UPLOAD_SOURCE_CHANGED,failed.errorCode)
            }
        } finally { server.stop() }
    }

    @Test fun revokedPermissionsAndDuplicateSelectionsNeverResolveDeviceUris(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            val permissions = FakeMediaPermissionReader(MediaAccess.NONE)
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),permissions,env.clock)
            assertThrows(IllegalArgumentException::class.java) { library.resolve(selection) }
            permissions.access = MediaAccess.FULL
            assertThrows(IllegalArgumentException::class.java) { library.resolve(selection + selection) }
        }
    }

    @Test fun fullContentComparisonRecordsReceiptWithoutSchedulingOrChangingAutoBackup(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val bytes = ByteArray(8*1024*1024+17) { (it%127).toByte() }
            val item = media.copy(size=bytes.size.toLong())
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(item)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val selected = DeviceMediaSelection(item.mediaKey(),item.signature().encode())
            val digests = listOf(checksum(bytes.copyOfRange(0,8*1024*1024)),checksum(bytes.copyOfRange(8*1024*1024,bytes.size)))
            assertTrue(library.verifyCopy(selected,"verified-entry",destination,"session-1",digests) { bytes.inputStream() })
            val receipt = library.items().single().backups.single()
            assertEquals(UploadJobState.COMPLETE,receipt.state)
            assertEquals("verified-entry",receipt.entryId)
            assertEquals(item.signature(),receipt.localSource())
            assertTrue(env.scheduler.scheduled.isEmpty())
            assertTrue(env.repository.listMediaRecords().isEmpty())
            assertFalse(env.repository.getSettings().enabled)
        }
    }

    @Test fun mismatchedMalformedAndChangedLengthComparisonsNeverRecordReceipts(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val selected = selection.single()
            val bytes = ByteArray(media.size.toInt()) { 42 }
            assertFalse(library.verifyCopy(selected,"entry",destination,"session-1",listOf(checksum(ByteArray(bytes.size)))) { bytes.inputStream() })
            try { library.verifyCopy(selected,"entry",destination,"session-1",listOf("bad")) { bytes.inputStream() }; fail("Malformed digest accepted") } catch (_: IllegalArgumentException) {}
            for (size in listOf(bytes.size-1,bytes.size+1)) {
                try { library.verifyCopy(selected,"entry",destination,"session-1",listOf(checksum(bytes))) { ByteArray(size) { 42 }.inputStream() }; fail("Changed size accepted") } catch (_: IllegalArgumentException) {}
            }
            assertTrue(env.repository.localUploadHistory().isEmpty())
        }
    }

    @Test fun sourceEditAndSessionChangeDuringVerificationNeverBecomeConfirmed(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val catalog = FakeMediaCatalog(mutableListOf(media))
            val library = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            val bytes = ByteArray(media.size.toInt()) { 42 }
            try { library.verifyCopy(selection.single(),"entry",destination,"session-1",listOf(checksum(bytes))) { catalog.replaceAll(listOf(media.copy(generation=8))); bytes.inputStream() }; fail("Changed source accepted") } catch (_: IllegalArgumentException) {}
            catalog.replaceAll(listOf(media))
            try { library.verifyCopy(selection.single(),"entry",destination,"another-session",listOf(checksum(bytes))) { bytes.inputStream() }; fail("Changed session accepted") } catch (_: IllegalArgumentException) {}
            assertTrue(env.repository.localUploadHistory().isEmpty())
        }
    }

    @Test fun blankAndStaleSessionsNeverInsertOrReuseDeviceUploads(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            for (session in listOf("","another-session")) {
                try { library.enqueue(selection,destination,true,false,session); fail("Stale session accepted") } catch (_: IllegalArgumentException) {}
            }
            assertTrue(env.repository.localUploadHistory().isEmpty())
            assertTrue(env.repository.listMediaRecords().isEmpty())
            assertTrue(env.scheduler.scheduled.isEmpty())
            val first = library.enqueue(selection,destination,true,false,"session-1").jobs.single()
            env.repository.saveCredential(env.repository.loadCredential()!!.copy(deviceSessionId="session-2"))
            try { library.enqueue(selection,destination,true,false,"session-1"); fail("Stale session reused active upload") } catch (_: IllegalArgumentException) {}
            assertEquals(listOf(first.id),env.repository.localUploadHistory().map { it.id })
            assertEquals(1,env.repository.listMediaRecords().size)
        }
    }

    @Test fun reEnrollmentBetweenSelectionAndInsertionRejectsOldSessionWithoutOrphanSources(): Unit = runBlocking {
        SyncEnvironment.inMemory(testContext()).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val previous = env.repository.getProfile()!!
            val credential = env.repository.loadCredential()!!
            val catalog = MediaCatalog { _,_ ->
                runBlocking {
                    env.repository.clearControlledState()
                    env.repository.saveCredential(credential.copy(deviceSessionId="session-2"))
                    env.repository.upsertProfile(previous.copy(id="profile-2",deviceSessionId="session-2"))
                }
                listOf(media)
            }
            val library = DeviceLibrary(env.repository,catalog,FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            try { library.enqueue(selection,destination,true,false,"session-1"); fail("Old-account selection queued") } catch (_: IllegalArgumentException) {}
            assertEquals("session-2",env.repository.getProfile()?.deviceSessionId)
            assertTrue(env.repository.localUploadHistory().isEmpty())
            assertTrue(env.repository.listMediaRecords().isEmpty())
            assertTrue(env.scheduler.scheduled.isEmpty())
        }
    }

    @Test fun logoutAndEnrollmentSerializeWithCheckedQueueInsertion(): Unit = runBlocking {
        val delegate = InMemoryDeviceCredentialStore()
        val blocked = java.util.concurrent.atomic.AtomicBoolean(false)
        val reading = CompletableDeferred<Unit>(); val release = CompletableDeferred<Unit>()
        val credentials = object : DeviceCredentialStore {
            override suspend fun save(credential: DeviceCredential) = delegate.save(credential)
            override suspend fun clear() = delegate.clear()
            override suspend fun load(): DeviceCredential? {
                if (blocked.compareAndSet(true,false)) { reading.complete(Unit); release.await() }
                return delegate.load()
            }
        }
        SyncEnvironment.inMemory(testContext(),credentials=credentials).use { env ->
            enroll(env,"https://example.com","device-secret-test")
            val previous = env.repository.getProfile()!!; val credential = env.repository.loadCredential()!!
            val library = DeviceLibrary(env.repository,FakeMediaCatalog(mutableListOf(media)),FakeMediaPermissionReader(MediaAccess.FULL),env.clock)
            blocked.set(true)
            withTimeout(5000) {
                val upload = async { library.enqueue(selection,destination,true,false,"session-1") }
                reading.await()
                val switching = CompletableDeferred<Unit>()
                val logout = async {
                    switching.complete(Unit)
                    env.repository.clearControlledState()
                    env.repository.saveCredential(credential.copy(deviceSessionId="session-2"))
                    env.repository.upsertProfile(previous.copy(id="profile-2",deviceSessionId="session-2"))
                }
                switching.await(); assertFalse(logout.isCompleted)
                release.complete(Unit); upload.await(); logout.await()
            }
            assertEquals("session-2",env.repository.getProfile()?.deviceSessionId)
            assertTrue(env.repository.localUploadHistory().isEmpty())
            assertTrue(env.repository.listMediaRecords().isEmpty())
            assertTrue(env.scheduler.scheduled.isEmpty())
            try { library.enqueue(selection,destination,true,false,"session-1"); fail("Old session queued after logout") } catch (_: IllegalArgumentException) {}
        }
    }
}
