package app.openbacky.sync.media

import app.openbacky.sync.state.*
import app.openbacky.sync.testContext
import app.openbacky.sync.upload.ContentPartReader
import app.openbacky.sync.upload.enroll
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.net.URI
import java.security.MessageDigest

@RunWith(RobolectricTestRunner::class)
class ViewerOriginalTest {
    private val id = "11111111-1111-4111-8111-111111111111"
    private val download = "/api/entries/$id/download"

    @Test fun restrictsLocalReadsToSameOriginPersonalAndAlbumOriginals() {
        val origin = URI("https://photos.example.test")
        fun accepts(path: String) = ViewerOriginalRequest.parse(origin.resolve(path), origin) != null
        assertTrue(accepts(download))
        assertTrue(accepts("/api/entries/$id/viewer-local-original"))
        assertTrue(accepts("/api/albums/$id/items/$id/download?space=$id"))
        for (path in listOf("$download?quality=preview", "/api/public/$id/download", "/api/received/$id/download",
            "/api/guest/$id/download", "/api/entries/$id/thumbnail", "https://other.example.test$download")) assertFalse(path, accepts(path))
    }

    @Test fun checksCurrentBrowserOwnershipWithoutFollowingRedirectsOrReusingPriorApproval() {
        MockWebServer().use { server ->
            val origin = URI(server.url("/").toString())
            fun owns(cookie: String = "fixture=viewer") = browserOwnsDeviceSession(origin, cookie, "this-device")
            assertFalse(owns(""))
            assertEquals(0, server.requestCount)
            server.enqueue(MockResponse().setBody("""{"deviceSessions":[{"id":"this-device"}]}"""))
            assertTrue(owns())
            val authorized = server.takeRequest()
            assertEquals("/api/device-sessions", authorized.path)
            assertEquals("fixture=viewer", authorized.getHeader("Cookie"))
            assertEquals("no-store", authorized.getHeader("Cache-Control"))
            MockWebServer().use { elsewhere ->
                server.enqueue(MockResponse().setResponseCode(302).addHeader("Location", elsewhere.url("/")))
                assertFalse(owns())
                assertEquals(0, elsewhere.requestCount)
            }
            for (response in listOf(MockResponse().setResponseCode(401), MockResponse().setBody("invalid"),
                MockResponse().setBody("""{"deviceSessions":[{"id":"another-device"}]}"""),
                MockResponse().setBody("""{"deviceSessions":[]}"""))) {
                server.enqueue(response)
                assertFalse(owns())
            }
        }
    }

    @Test fun deliversTheVerifiedLocalSnapshotWithoutAPhotoDownloadAndFallsBackOnAnyMismatch(): Unit = runBlocking {
        val chunk = 8 * 1024 * 1024
        val bytes = ByteArray(chunk + 19) { it.toByte() }
        fun digest(start: Int, length: Int) = MessageDigest.getInstance("SHA-256").let {
            it.update(bytes, start, length); ContentPartReader.hex(it.digest())
        }
        val proof = JSONObject().put("algorithm", "sha256-8m-v1").put("chunkSize", chunk)
            .put("size", bytes.size).put("digests", JSONArray(listOf(digest(0, chunk), digest(chunk, 19))))
        val source = DiscoveredMedia("external", "42", "content://media/external/images/media/42", 7, 1000, 2000,
            bytes.size.toLong(), "image/jpeg", "Camera", MediaKind.IMAGE, MediaObservedState.ACCESSIBLE)
        val catalog = FakeMediaCatalog(mutableListOf(source))
        val permissions = FakeMediaPermissionReader(MediaAccess.FULL)
        var connected = true
        var albumAllowed = true
        val requests = mutableListOf<Pair<String, String>>()
        MockWebServer().use { server ->
            val origin = URI(server.url("/").toString().trimEnd('/'))
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val path = request.path.orEmpty()
                    requests += request.method.orEmpty() to path
                    if (request.getHeader("Cookie") != "test=viewer") return MockResponse().setResponseCode(401)
                    return when {
                        path == "/api/device-sessions" -> MockResponse().setBody(if (connected) """{"deviceSessions":[{"id":"session-1"}]}""" else """{"deviceSessions":[]}""")
                        path.endsWith("/fingerprint") -> MockResponse().setBody(proof.toString())
                        request.method == "HEAD" -> MockResponse().setResponseCode(if (albumAllowed) 200 else 403)
                        else -> MockResponse().setResponseCode(404)
                    }
                }
            }
            SyncEnvironment.inMemory(testContext()).use { env ->
                enroll(env, origin.toString(), "fixture-secret")
                val library = DeviceLibrary(env.repository, catalog, permissions, env.clock)
                suspend fun load(path: String = download, active: suspend () -> Boolean = { true }) =
                    library.openViewerOriginal(env.repository, ViewerOriginalRequest.parse(origin.resolve(path), origin)!!,
                        "test=viewer", testContext().cacheDir, { bytes.inputStream() }, active)

                assertNull(load()) // No completed upload for this entry.
                assertTrue(requests.isEmpty())
                env.repository.recordVerifiedCopy(source.signature(), id, SyncDestination(null, null), "session-1")
                val original = requireNotNull(load())
                bytes[bytes.lastIndex] = 99 // The delivered snapshot is independent of later edits.
                val saved = original.bytes.use { it.readBytes() }
                assertEquals(source.size, saved.size.toLong())
                assertEquals(18.toByte(), saved.last())
                assertEquals(listOf("GET" to "/api/device-sessions", "GET" to "/api/entries/$id/fingerprint"), requests)
                assertNull(load()) // Same name, size and MediaStore revision, different second chunk.
                bytes[bytes.lastIndex] = 18

                connected = false
                assertNull(load())
                assertEquals("/api/device-sessions", requests.last().second)
                connected = true
                val album = "/api/albums/$id/items/$id/download"
                albumAllowed = false
                assertNull(load(album))
                assertEquals("HEAD" to album, requests.last())
                albumAllowed = true
                requireNotNull(load(album.replace("/download", "/viewer-local-original"))).bytes.close()
                assertTrue(requests.contains("HEAD" to album))
                var checks = 0
                assertNull(load { ++checks == 1 }) // Browser account or lock changed while reading.
                val requestsBefore = requests.size
                permissions.access = MediaAccess.NONE
                assertNull(load())
                permissions.access = MediaAccess.FULL
                catalog.replaceAll(listOf(source.copy(generation = 8)))
                assertNull(load())
                catalog.replaceAll(emptyList())
                assertNull(load())
                assertEquals(requestsBefore, requests.size)
                assertFalse(requests.any { it.first == "GET" && it.second.contains("/download") })
                assertTrue(testContext().cacheDir.list().orEmpty().none { it.startsWith("viewer-original-") })
            }
        }
    }
}
