package app.openbacky.android

import android.Manifest
import android.content.ContentValues
import android.graphics.Bitmap
import android.net.Uri
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import app.openbacky.plugin.PhonePhotoDisplay
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.media.DeviceMediaSelection
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.SyncProfile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@RunWith(AndroidJUnit4::class)
@SdkSuppress(minSdkVersion = 33)
class PhonePhotoViewerTest {
    @Test fun webViewDecodesAnUnbackedMediaStoreFileOnlyForTheSelectedRevision() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val server = MockWebServer()
        val origin = server.url("/").toString().trimEnd('/')
        val enrolled = AtomicBoolean(true)
        val pauseCheck = AtomicBoolean(false)
        val checking = CountDownLatch(1)
        val resumeCheck = CountDownLatch(1)
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.path != "/api/device-sessions" || request.method != "GET") return MockResponse().setResponseCode(404)
                if (pauseCheck.getAndSet(false)) { checking.countDown(); resumeCheck.await(5, TimeUnit.SECONDS) }
                val id = when (request.getHeader("Cookie")) {
                    "test_session=viewer" -> if (enrolled.get()) "fixture-session" else null
                    "test_session=other" -> "another-device"
                    else -> return MockResponse().setResponseCode(401)
                }
                return MockResponse().setBody(if (id == null) """{"deviceSessions":[]}""" else """{"deviceSessions":[{"id":"$id"}]}""")
            }
        }
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.READ_MEDIA_IMAGES)
        val resolver = context.contentResolver
        val uri = requireNotNull(resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
            ContentValues().apply { put(MediaStore.Images.Media.DISPLAY_NAME, "viewer-fixture.jpg"); put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg") }))
        val env = SyncEnvironment.inMemory(context)
        val runtime = SyncRuntime(context, env.clock, env.credentials, env.scheduler, env.database, NativeOriginPolicy(origin, true))
        SyncRuntime.installForTests(runtime)
        var webView: WebView? = null
        try {
            val bitmap = Bitmap.createBitmap(2400, 1600, Bitmap.Config.RGB_565)
            requireNotNull(resolver.openOutputStream(uri)).use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it)) }
            bitmap.recycle()
            val selection = runBlocking {
                runtime.repository.upsertProfile(SyncProfile("fixture", origin, "fixture-session", true, 1, 1))
                runtime.repository.saveCredential(DeviceCredential("fixture-session", origin, "fixture-value", listOf("device.upload"), 1, "Test"))
                val id = "external_primary:" + uri.lastPathSegment
                val item = withTimeout(5000) {
                    var found = runtime.deviceLibrary.items(setOf(id)).singleOrNull()
                    while (found == null) { delay(100); found = runtime.deviceLibrary.items(setOf(id)).singleOrNull() }
                    found
                }
                assertTrue(item.backups.isEmpty())
                DeviceMediaSelection(id, item.revision)
            }
            var unlocked = true
            val display = PhonePhotoDisplay(context, origin) { unlocked }
            fun prepare(item: DeviceMediaSelection): String? {
                var ticket: String? = null
                instrumentation.runOnMainSync { ticket = display.prepare(item) }
                return ticket
            }
            fun browserSession(value: String) {
                val changed = CountDownLatch(1)
                instrumentation.runOnMainSync { CookieManager.getInstance().setCookie(origin, "test_session=$value; Path=/") { changed.countDown() } }
                assertTrue(changed.await(5, TimeUnit.SECONDS))
            }
            fun request(ticket: String, destination: String = "image") = object : WebResourceRequest {
                override fun getUrl() = Uri.parse("https://device-photos.openbacky.invalid/" + ticket)
                override fun getMethod() = "GET"
                override fun isForMainFrame() = false
                override fun hasGesture() = false
                override fun isRedirect() = false
                override fun getRequestHeaders() = mapOf("Sec-Fetch-Dest" to destination)
            }
            browserSession("; Max-Age=0")
            assertNull(prepare(selection))
            browserSession("other")
            assertEquals("a different browser account", 404, display.intercept(request(requireNotNull(prepare(selection))))?.statusCode)
            browserSession("expired")
            assertEquals("an expired browser session", 404, display.intercept(request(requireNotNull(prepare(selection))))?.statusCode)
            browserSession("viewer")
            val revoked = requireNotNull(prepare(selection))
            enrolled.set(false)
            assertEquals("a remote revocation with the same local cookie and credential", 404, display.intercept(request(revoked))?.statusCode)
            enrolled.set(true)
            assertEquals("the failed ticket is spent", 404, display.intercept(request(revoked))?.statusCode)
            val switching = requireNotNull(prepare(selection))
            pauseCheck.set(true)
            runBlocking {
                val reading = async(Dispatchers.IO) { display.intercept(request(switching)) }
                try {
                    assertTrue(checking.await(5, TimeUnit.SECONDS))
                    browserSession("other")
                } finally { resumeCheck.countDown() }
                assertEquals("the browser switched while checking enrollment", 404, reading.await()?.statusCode)
            }
            browserSession("viewer")
            val stale = requireNotNull(prepare(selection.copy(revision = "old-revision")))
            assertEquals(404, display.intercept(request(stale))?.statusCode)
            val paused = requireNotNull(prepare(selection))
            instrumentation.runOnMainSync { display.clear(); unlocked = false }
            assertNull(prepare(selection))
            assertEquals(404, display.intercept(request(paused))?.statusCode)
            instrumentation.runOnMainSync { unlocked = true }
            val valid = display.intercept(request(requireNotNull(prepare(selection))))!!
            assertEquals(200, valid.statusCode); assertEquals("image/jpeg", valid.mimeType)
            assertEquals("no-store", valid.responseHeaders["Cache-Control"])
            assertFalse(valid.responseHeaders.containsKey("Access-Control-Allow-Origin"))
            valid.data.use { assertEquals(0xff, it.read()) }
            val ticket = requireNotNull(prepare(selection))
            assertEquals(404, display.intercept(request(ticket, "empty"))?.statusCode)

            val finished = CountDownLatch(1)
            var result = ""
            instrumentation.runOnMainSync {
                val view = WebView(context); webView = view
                view.settings.javaScriptEnabled = true
                val html = """
                    <img src="https://device-photos.openbacky.invalid/$ticket" onerror="document.title='decode failed'"
                      onload="const ctx=document.createElement('canvas').getContext('2d');ctx.drawImage(this,0,0);
                        try {ctx.getImageData(0,0,1,1);document.title='readable';}
                        catch(e){document.title=this.naturalWidth+'x'+this.naturalHeight+' '+e.name;}">
                """.trimIndent()
                view.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) =
                        if (request.isForMainFrame && request.url.toString() == "$origin/photo") WebResourceResponse("text/html", "UTF-8", html.byteInputStream())
                        else display.intercept(request) ?: WebResourceResponse("text/plain", null, null)
                    override fun onPageFinished(view: WebView, url: String) {
                        view.evaluateJavascript("document.title") { title -> result = title; finished.countDown() }
                    }
                }
                view.loadUrl("$origin/photo")
            }
            assertTrue("WebView did not finish", finished.await(20, TimeUnit.SECONDS))
            assertEquals("\"2400x1600 SecurityError\"", result)
            assertEquals(404, display.intercept(request(ticket))?.statusCode)
            server.shutdown()
            assertEquals("the enrollment service is unreachable", 404, display.intercept(request(requireNotNull(prepare(selection))))?.statusCode)
        } finally {
            server.close()
            instrumentation.runOnMainSync { webView?.destroy() }
            resolver.delete(uri, null, null); SyncRuntime.resetForTests(); env.close()
        }
    }
}
