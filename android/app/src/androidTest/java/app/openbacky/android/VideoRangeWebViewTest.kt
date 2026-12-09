package app.openbacky.android

import android.webkit.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.filters.SdkSuppress
import androidx.test.platform.app.InstrumentationRegistry
import app.openbacky.sync.media.VIEWER_CHUNK_BYTES
import app.openbacky.sync.media.VideoRange
import app.openbacky.sync.media.VideoRangeStream
import app.openbacky.sync.upload.ContentPartReader
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * WebView skips a request's Range start on every intercepted stream itself, whatever status the response declares.
 * The phone video stream already starts at that byte, so a real WebView must still receive exactly the requested
 * bytes, with and without backup proof. A small clip read from byte 0 never exercises this; a camera video does.
 */
@RunWith(AndroidJUnit4::class)
@SdkSuppress(minSdkVersion = 33)
class VideoRangeWebViewTest {
    class Report(private val done: CountDownLatch) {
        @Volatile var value = ""
        @JavascriptInterface fun done(result: String) { value = result; done.countDown() }
    }

    @Test fun rangedReadsReturnTheRequestedBytes() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val bytes = ByteArray(VIEWER_CHUNK_BYTES + 4096) { ((it * 31 + it / 251) % 256).toByte() }
        val size = bytes.size.toLong()
        val file = File(context.cacheDir, "video-range.bin").apply { writeBytes(bytes) }
        fun sha(from: Long, to: Long) = ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(bytes.copyOfRange(from.toInt(), to.toInt())))
        val proof = listOf(sha(0, VIEWER_CHUNK_BYTES.toLong()), sha(VIEWER_CHUNK_BYTES.toLong(), size))
        val origin = "https://range.openbacky.invalid"
        val ranges = listOf("bytes=0-99", "bytes=100-4195", "bytes=5000-", "bytes=${VIEWER_CHUNK_BYTES - 10}-${VIEWER_CHUNK_BYTES + 9}",
            "bytes=${size - 50}-", "bytes=-30")
        val page = """<!doctype html><script>
            (async()=>{const out=[];for(const proof of [false,true])for(const range of ${JSONArray(ranges)}){
              try{
                const response=await fetch('/video'+(proof?'?proof':''),{cache:'no-store',headers:{Range:range}});
                const body=new Uint8Array(await response.arrayBuffer());
                const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',body))].map(b=>b.toString(16).padStart(2,'0')).join('');
                out.push([proof,range,response.status,response.headers.get('content-range'),body.length,hash]);
              }catch(error){out.push([proof,range,0,String(error),0,'']);}}
              Report.done(JSON.stringify(out));})().catch(error=>Report.done('error '+error));
            </script>""".trimIndent()
        val finished = CountDownLatch(1)
        val report = Report(finished)
        var webView: WebView? = null
        try {
            instrumentation.runOnMainSync {
                val view = WebView(context); webView = view
                view.settings.javaScriptEnabled = true
                view.addJavascriptInterface(report, "Report")
                view.webViewClient = object : WebViewClient() {
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        val url = request.url
                        if (request.isForMainFrame) return WebResourceResponse("text/html", "UTF-8", page.byteInputStream())
                        if (url.path != "/video") return null
                        val header = request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value
                        val range = VideoRange.parse(header, size) ?: return WebResourceResponse("text/plain", null, 416, "Range Not Satisfiable", emptyMap(), null)
                        // Built as PhoneVideoDisplay.serve builds a phone video response.
                        val stream = VideoRangeStream(FileInputStream(file), range, size, if (url.query == "proof") proof else null) { true }
                        return WebResourceResponse("application/octet-stream", null, 206, "Partial Content", mapOf("Cache-Control" to "no-store",
                            "Accept-Ranges" to "bytes", "Content-Length" to range.length.toString(), "Content-Range" to "bytes ${range.start}-${range.end}/$size"), stream)
                    }
                }
                view.loadUrl("$origin/")
            }
            assertTrue("WebView did not finish the ranged reads", finished.await(30, TimeUnit.SECONDS))
            val rows = JSONArray(report.value.takeUnless { it.startsWith("error") } ?: error(report.value))
            assertEquals(ranges.size * 2, rows.length())
            android.util.Log.i("VideoRangeWebViewTest", rows.toString())
            for (index in 0 until rows.length()) {
                val row = rows.getJSONArray(index)
                val range = requireNotNull(VideoRange.parse(row.getString(1), size))
                val label = "proof=${row.getBoolean(0)} ${row.getString(1)}"
                assertEquals(label, 206, row.getInt(2))
                assertEquals(label, "bytes ${range.start}-${range.end}/$size", row.getString(3))
                assertEquals(label, range.length, row.getLong(4))
                assertEquals(label, sha(range.start, range.end + 1), row.getString(5))
            }
        } finally {
            instrumentation.runOnMainSync { webView?.destroy() }
            file.delete()
        }
    }
}
