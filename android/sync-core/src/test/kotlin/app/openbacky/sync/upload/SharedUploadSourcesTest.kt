package app.openbacky.sync.upload

import android.content.pm.ProviderInfo
import android.net.Uri
import app.openbacky.sync.testContext
import app.openbacky.sync.state.ClaimScope
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJobState
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowContentResolver

@RunWith(RobolectricTestRunner::class)
class SharedUploadSourcesTest {
    @Before fun install() {
        installFakeMediaProvider()
        val context = testContext()
        val gallery = context.packageManager.resolveContentProvider(FakeMediaContentProvider.AUTHORITY, 0)!!
        val packages = org.robolectric.Shadows.shadowOf(context.packageManager)
        packages.removeProvider(android.content.ComponentName(gallery.packageName, gallery.name))
        gallery.packageName = "test.gallery"
        gallery.applicationInfo = android.content.pm.ApplicationInfo(gallery.applicationInfo).apply {
            uid = android.os.Process.myUid() + 1
            packageName = gallery.packageName
        }
        packages.installPackage(android.content.pm.PackageInfo().apply {
            packageName = gallery.packageName
            applicationInfo = gallery.applicationInfo
            providers = arrayOf(gallery)
        })
        val authority = "${context.packageName}.sharedfiles"
        val provider = SharedUploadProvider()
        provider.attachInfo(context, ProviderInfo().apply {
            this.authority = authority
            exported = false
            grantUriPermissions = true
        })
        ShadowContentResolver.registerProviderInternal(authority, provider)
    }

    private fun sharedBytes(id: String, size: Int): Pair<Uri, ByteArray> = seedBytes(id, size).also {
        testContext().grantUriPermission(testContext().packageName, it.first, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    @Test fun userQualifiedAndUnresolvedAuthoritiesAreRejected() {
        val context = testContext()
        val sources = SharedUploadSources(context)
        for (authority in listOf("0@${context.packageName}.sharedfiles", "0%40${context.packageName}.fileprovider", "missing.gallery")) {
            val uri = Uri.parse("content://$authority/shared/photo.jpg")
            context.grantUriPermission(context.packageName, uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
            assertTrue(runCatching { sources.stage(uri) }.isFailure)
        }
    }

    @Test fun ambientMediaPermissionDoesNotReplaceAnExplicitUriGrant() {
        val context = testContext()
        // Robolectric's ActivityManager stub grants URI checks by default; model the OS grant result explicitly.
        var explicitGrant = false
        val grantContext = object : android.content.ContextWrapper(context) {
            override fun checkUriPermission(uri: Uri, pid: Int, uid: Int, modeFlags: Int): Int =
                if (explicitGrant) android.content.pm.PackageManager.PERMISSION_GRANTED else android.content.pm.PackageManager.PERMISSION_DENIED
        }
        val sources = SharedUploadSources(grantContext)
        val (uri, _) = seedBytes(id = "ungranted-photo", size = 50)
        FakeMediaContentProvider.types["ungranted-photo"] = "image/jpeg"
        org.robolectric.Shadows.shadowOf(context as android.app.Application).grantPermissions(android.Manifest.permission.READ_MEDIA_IMAGES)
        assertArrayEquals(ByteArray(50) { 7 }, context.contentResolver.openInputStream(uri)!!.use { it.readBytes() })
        assertTrue(runCatching { sources.stage(uri) }.isFailure)
        explicitGrant = true
        val staged = sources.stage(uri)
        assertTrue(sources.release(staged))
    }

    @Test fun temporaryGalleryGrantBecomesDurableCopyAndUploadsAfterOriginalAccessIsLost() = runBlocking {
        val context = testContext()
        val sources = SharedUploadSources(context)
        val (original, bytes) = sharedBytes(id = "shared-photo", size = 2500)
        FakeMediaContentProvider.types["shared-photo"] = "image/jpeg"
        val staged = sources.stage(original)
        FakeMediaContentProvider.denied += "shared-photo"
        try {
            assertArrayEquals(bytes, context.contentResolver.openInputStream(staged)!!.use { it.readBytes() })
            assertEquals("image/jpeg", context.contentResolver.getType(staged))
            val server = FakeOpenBackyServer().start()
            try {
                SyncEnvironment.inMemory(context).use { env ->
                    enroll(env, server.origin(), server.secret)
                    val picked = PickedUploads(env.repository, context.contentResolver, env.clock,
                        releaseSource = { sources.release(it) }, persistGrant = sources::owns)
                    assertEquals(1, picked.enqueue(listOf(staged), SyncDestination(null, TEST_PARENT), "session-1").accepted)
                    val done = NativeUploadEngine(env.repository, context.contentResolver, true,
                        releaseGrant = { sources.release(it) }).processNext("shared-worker", ClaimScope.PICKED)!!
                    assertEquals(UploadJobState.COMPLETE, done.state)
                    assertEquals(TEST_PARENT, server.session(done.id)?.parent)
                    assertEquals(bytes.size.toLong(), server.session(done.id)?.offset)
                    assertEquals("fake-media-shared-photo.bin", server.session(done.id)?.name)
                    assertFalse(runCatching { context.contentResolver.openInputStream(staged)!!.close() }.isSuccess)
                }
            } finally { server.stop() }
        } finally {
            FakeMediaContentProvider.denied -= "shared-photo"
            sources.release(staged)
        }
    }

    @Test fun sharedMediaKeepsItsSelectedAlbumThroughBackgroundUpload() = runBlocking {
        val context = testContext()
        val sources = SharedUploadSources(context)
        val (original, bytes) = sharedBytes(id = "shared-album", size = 100)
        FakeMediaContentProvider.types["shared-album"] = "video/mp4"
        val staged = sources.stage(original)
        val server = FakeOpenBackyServer().start()
        try {
            SyncEnvironment.inMemory(context).use { env ->
                enroll(env, server.origin(), server.secret)
                val picked = PickedUploads(env.repository, context.contentResolver, env.clock,
                    releaseSource = { sources.release(it) }, persistGrant = sources::owns)
                val album = "44444444-4444-4444-8444-444444444444"
                val destination = SyncDestination(null, null, albumId = album)
                assertEquals(1, picked.enqueue(listOf(staged), destination, "session-1").accepted)
                assertEquals(destination, env.repository.getJob(env.repository.listJobs().jobs.single().id)?.destination)
                val done = NativeUploadEngine(env.repository, context.contentResolver, true,
                    releaseGrant = { sources.release(it) }).processNext("shared-album", ClaimScope.PICKED)!!
                assertEquals(UploadJobState.COMPLETE, done.state)
                assertEquals(album, server.createBodies.single().getString("albumId"))
                assertEquals(bytes.size.toLong(), server.session(done.id)?.offset)
            }
        } finally { sources.release(staged); server.stop() }
    }

    @Test fun accountChangeRejectsImportAndReleasesUnqueuedCopy() = runBlocking {
        val context = testContext()
        val sources = SharedUploadSources(context)
        val (original, _) = sharedBytes(id = "shared-other-owner", size = 50)
        FakeMediaContentProvider.types["shared-other-owner"] = "image/jpeg"
        val staged = sources.stage(original)
        SyncEnvironment.inMemory(context).use { env ->
            enroll(env, "http://127.0.0.1", "test-secret")
            val picked = PickedUploads(env.repository, context.contentResolver, env.clock,
                releaseSource = { sources.release(it) }, persistGrant = sources::owns)
            assertEquals(PickedEnqueueResult(0, 1), picked.enqueue(listOf(staged), SyncDestination(null, null), "previous-session"))
            assertTrue(env.repository.listJobs().jobs.isEmpty())
            assertFalse(runCatching { context.contentResolver.openInputStream(staged)!!.close() }.isSuccess)
        }
    }

    @Test fun cancellationReleasesPrivateCopyAndPruningKeepsQueuedSources() = runBlocking {
        val context = testContext()
        val sources = SharedUploadSources(context)
        val (original, _) = sharedBytes(id = "shared-cancel", size = 50)
        FakeMediaContentProvider.types["shared-cancel"] = "image/jpeg"
        val staged = sources.stage(original)
        assertTrue(runCatching { sources.stage(staged) }.isFailure)
        SyncEnvironment.inMemory(context).use { env ->
            enroll(env, "http://127.0.0.1", "test-secret")
            val picked = PickedUploads(env.repository, context.contentResolver, env.clock,
                releaseSource = { sources.release(it) }, persistGrant = sources::owns)
            picked.enqueue(listOf(staged), SyncDestination(null, null), "session-1")
            val future = System.currentTimeMillis() + 48L * 60 * 60 * 1000
            sources.pruneUnused(setOf(staged.toString()), future)
            assertNotNull(context.contentResolver.openInputStream(staged)?.use { it.read() })
            val job = env.repository.listJobs().jobs.single()
            env.repository.transition(job.id, UploadJobState.CANCELLED)
            picked.releaseForJob(job.id)
            assertFalse(runCatching { context.contentResolver.openInputStream(staged)!!.close() }.isSuccess)
            val abandoned = sources.stage(original)
            sources.pruneUnused(emptySet(), future)
            assertFalse(runCatching { context.contentResolver.openInputStream(abandoned)!!.close() }.isSuccess)
        }
    }

    @Test fun oversizedSourcesLeaveNoPartialCopyAndDoNotChangeTheOriginal() {
        val context = testContext()
        val (original, bytes) = sharedBytes(id = "shared-too-large", size = 50)
        FakeMediaContentProvider.types["shared-too-large"] = "image/jpeg"
        val directory = java.io.File(context.filesDir, "shared-uploads")
        val before = directory.list()?.toSet().orEmpty()
        assertTrue(runCatching { SharedUploadSources(context, maxBytes = 10).stage(original) }.isFailure)
        assertEquals(before, directory.list()?.toSet().orEmpty())
        assertArrayEquals(bytes, context.contentResolver.openInputStream(original)!!.use { it.readBytes() })
    }

    @Test fun nonMediaAndPrivateUrisAreRejectedAndCleanupCannotEscapeItsDirectory() {
        val sources = SharedUploadSources(testContext())
        val (text, _) = sharedBytes(id = "shared-document", size = 50)
        assertTrue(runCatching { sources.stage(text) }.isFailure)
        assertTrue(runCatching { sources.stage(Uri.parse("file:///data/private.jpg")) }.isFailure)
        val attack = Uri.parse("content://${testContext().packageName}.sharedfiles/shared/${"a".repeat(36)}/%2e%2e%2fprivate")
        assertFalse(sources.owns(attack))
        assertFalse(sources.release(attack))
    }
}
