package app.openbacky.android

import android.Manifest
import android.content.ContentValues
import android.net.Uri
import android.provider.MediaStore
import android.webkit.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import app.openbacky.plugin.PhoneVideoDisplay
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.media.DeviceMediaSelection
import app.openbacky.sync.media.VIEWER_CHUNK_BYTES
import app.openbacky.sync.media.signature
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.SyncProfile
import app.openbacky.sync.upload.ContentPartReader
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

@RunWith(AndroidJUnit4::class)
@SdkSuppress(minSdkVersion = 33)
class PhoneVideoViewerTest {
    @Test fun playsAndSeeksCameraMp4() = verifyPlayback("phone-playback.mp4", "video/mp4")
    @Test fun playsAndSeeksWebm() = verifyPlayback("phone-playback.webm", "video/webm")

    private fun verifyPlayback(name: String, mime: String) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val bytes = instrumentation.context.assets.open(name).use { it.readBytes() }
        val digest = ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(bytes))
        val expected = AtomicReference(digest)
        val enrolled = AtomicBoolean(true)
        val albumAllowed = AtomicBoolean(false)
        val id = "11111111-1111-4111-8111-111111111111"
        val album = "/api/albums/$id/items/$id"
        val requests = CopyOnWriteArrayList<String>()
        val server = MockWebServer()
        val origin = server.url("/").toString().trimEnd('/')
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                requests += "${request.method} ${request.path}"
                if (request.getHeader("Cookie") != "test_session=viewer") return MockResponse().setResponseCode(403)
                return when {
                    request.path == "/api/device-sessions" -> MockResponse().setBody(if (enrolled.get()) """{"deviceSessions":[{"id":"video-session"}]}""" else """{"deviceSessions":[]}""")
                    request.path == "/api/entries/$id/fingerprint" && request.getHeader("X-Openbacky-Viewer") == "local" ->
                        MockResponse().setBody("""{"algorithm":"sha256-8m-v1","chunkSize":$VIEWER_CHUNK_BYTES,"size":${bytes.size},"digests":["${expected.get()}"]}""")
                    request.path == "$album/download" && request.method == "HEAD" && albumAllowed.get() -> MockResponse()
                    else -> MockResponse().setResponseCode(403)
                }
            }
        }
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.READ_MEDIA_VIDEO)
        val resolver = context.contentResolver
        val uri = requireNotNull(resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
            ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name); put(MediaStore.MediaColumns.MIME_TYPE, mime); put(MediaStore.MediaColumns.IS_PENDING, 1) }))
        val env = SyncEnvironment.inMemory(context)
        val runtime = SyncRuntime(context, env.clock, env.credentials, env.scheduler, env.database, NativeOriginPolicy(origin, true))
        SyncRuntime.installForTests(runtime)
        var webView: WebView? = null
        fun browserSession(value: String) {
            val changed = CountDownLatch(1)
            instrumentation.runOnMainSync { CookieManager.getInstance().setCookie(origin, "test_session=$value; Path=/") { changed.countDown() } }
            assertTrue(changed.await(5, TimeUnit.SECONDS))
        }
        try {
            requireNotNull(resolver.openOutputStream(uri)).use { it.write(bytes) }
            resolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            val media = runBlocking {
                runtime.repository.upsertProfile(SyncProfile("fixture", origin, "video-session", true, 1, 1))
                runtime.repository.saveCredential(DeviceCredential("video-session", origin, "fixture-value", listOf("device.upload"), 1, "Test"))
                val keys = setOf("external_primary:" + uri.lastPathSegment)
                withTimeout(5000) { while (runtime.deviceLibrary.items(keys).isEmpty()) delay(100) }
                runtime.deviceLibrary.items(keys).single()
            }
            val selected = DeviceMediaSelection(media.media.mediaKey(), media.revision)
            val display = PhoneVideoDisplay(context, origin) { true }
            browserSession("viewer")
            val route = "/api/entries/$id/viewer-local-original"
            assertNull(runBlocking { display.prepare(null, route) })
            val ticket = requireNotNull(runBlocking { display.prepare(selected, null) })
            val host = "https://device-videos.openbacky.invalid/"
            fun request(key: String, range: String, dest: String = "video") = object : WebResourceRequest {
                override fun getUrl() = Uri.parse(host + key)
                override fun getMethod() = "GET"
                override fun isForMainFrame() = false
                override fun hasGesture() = false
                override fun isRedirect() = false
                override fun getRequestHeaders() = mapOf("Range" to range, "Sec-Fetch-Dest" to dest)
            }
            assertEquals(404, display.intercept(request(ticket, "bytes=0-3", "empty"))?.statusCode)
            val ranges = CopyOnWriteArrayList<String>()
            val completed = CountDownLatch(1)
            var result = ""
            instrumentation.runOnMainSync {
                val view = WebView(context); webView = view
                view.settings.javaScriptEnabled = true
                view.settings.mediaPlaybackRequiresUserGesture = false
                view.webChromeClient = object : WebChromeClient() {
                    override fun onReceivedTitle(view: WebView, title: String) {
                        if (title.startsWith("result-")) { result = title; completed.countDown() }
                    }
                }
                val html = """
                    <video muted playsinline src="$host$ticket" onloadedmetadata="this.currentTime=4"
                        onseeked="this.play()" ontimeupdate="if(this.currentTime>4.1){document.title='result-'+this.videoWidth+'-'+this.duration;this.pause()}"
                        onerror="document.title='result-error-'+this.error.code"></video>
                """.trimIndent()
                view.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                        if (request.isForMainFrame && request.url.toString() == "$origin/video")
                            return WebResourceResponse("text/html", "UTF-8", html.byteInputStream())
                        val response = display.intercept(request) ?: return WebResourceResponse("text/plain", null, 404, "Not Found", emptyMap(), null)
                        ranges += "${request.requestHeaders["Range"]}:${response.statusCode}"
                        return response
                    }
                }
                view.loadUrl("$origin/video")
            }
            assertTrue("WebView did not play after seeking, requests=$ranges", completed.await(25, TimeUnit.SECONDS))
            assertEquals("requests=$ranges", "result-96-6", result)
            assertTrue(ranges.isNotEmpty())
            runBlocking { runtime.repository.recordVerifiedCopy(media.media.signature(), id, SyncDestination(null, null), "video-session") }
            val backed = requireNotNull(runBlocking { display.prepare(null, route) })
            assertEquals(404, display.intercept(request(ticket, "bytes=0-1"))?.statusCode)
            val response = requireNotNull(display.intercept(request(backed, "bytes=100-104")))
            assertEquals(206, response.statusCode)
            assertEquals(mime, response.mimeType)
            assertEquals("bytes 100-104/${bytes.size}", response.responseHeaders["Content-Range"])
            assertFalse(response.responseHeaders.containsKey("Access-Control-Allow-Origin"))
            response.data.use { assertArrayEquals(bytes.copyOfRange(100, 105), it.readBytes()) }
            fun openReader(key: String) = requireNotNull(display.intercept(request(key, "bytes=100-200"))).let {
                assertEquals(206, it.statusCode)
                it.data.apply { assertEquals(bytes[100].toInt() and 255, read()) }
            }
            // A detected denial invalidates every open reader of this ticket, even if access later returns.
            fun checkRevocation(key: String, deny: () -> Unit, restore: () -> Unit) {
                openReader(key).use { reader ->
                    deny()
                    assertEquals(404, display.intercept(request(key, "bytes=-5"))?.statusCode)
                    restore()
                    assertThrows(IOException::class.java) { reader.read() }
                    assertEquals(404, display.intercept(request(key, "bytes=0-3"))?.statusCode)
                }
            }
            openReader(backed).use {
                assertEquals(416, display.intercept(request(backed, "bytes=${bytes.size}-"))?.statusCode)
                assertEquals(404, display.intercept(request(ticket, "bytes=0-1"))?.statusCode)
                assertEquals(404, display.intercept(request(backed, "bytes=0-1", "empty"))?.statusCode)
                assertEquals(bytes[101].toInt() and 255, it.read())
            }
            checkRevocation(backed, { expected.set("0".repeat(64)) }, { expected.set(digest) })
            expected.set("0".repeat(64))
            val mismatch = requireNotNull(runBlocking { display.prepare(null, route) })
            assertEquals(404, display.intercept(request(mismatch, "bytes=0-1"))?.statusCode)
            expected.set(digest)

            assertNull(runBlocking { display.prepare(null, "$album/viewer-local-original") })
            assertTrue(requests.contains("HEAD $album/download"))
            albumAllowed.set(true)
            val shared = requireNotNull(runBlocking { display.prepare(null, "$album/viewer-local-original") })
            checkRevocation(shared, { albumAllowed.set(false) }, { albumAllowed.set(true) })
            val owned = requireNotNull(runBlocking { display.prepare(null, route) })
            checkRevocation(owned, { browserSession("other") }, { browserSession("viewer") })
            browserSession("other")
            assertNull(runBlocking { display.prepare(null, route) })
            assertNull(runBlocking { display.prepare(selected, null) })
            browserSession("viewer")

            val local = requireNotNull(runBlocking { display.prepare(selected, null) })
            checkRevocation(local, { enrolled.set(false) }, { enrolled.set(true) })
            val current = requireNotNull(runBlocking { display.prepare(selected, null) })
            openReader(current).use {
                instrumentation.runOnMainSync { display.clear() }
                assertThrows(IOException::class.java) { it.read() }
            }
            assertEquals(404, display.intercept(request(current, "bytes=0-1"))?.statusCode)
            assertTrue("unexpected network request $requests", requests.all { it in listOf("GET /api/device-sessions", "GET /api/entries/$id/fingerprint", "HEAD $album/download") })
        } finally {
            instrumentation.runOnMainSync { webView?.destroy() }
            browserSession("; Max-Age=0")
            resolver.delete(uri, null, null); server.close(); SyncRuntime.resetForTests(); env.close()
        }
    }
}
