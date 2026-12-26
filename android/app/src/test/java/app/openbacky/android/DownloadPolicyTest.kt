package app.openbacky.android

import org.junit.Assert.*
import org.junit.Test

class DownloadPolicyTest {
    private val origin = "https://app.openbacky.com"
    @Test fun sameOriginDownloadsOnly() {
        assertTrue(DownloadPolicy.allowed("$origin/api/entries/id/download?quality=preview", origin))
        assertTrue(DownloadPolicy.allowed("$origin/api/public/token/download?entry=id", origin))
        for (url in listOf("https://evil.test/api/entries/id/download", "http://app.openbacky.com/api/entries/id/download", "$origin:444/api/entries/id/download", "https://user@app.openbacky.com/api/entries/id/download", "$origin/api/../download", "$origin/api/%2e%2e/download", "$origin/api/entries/id/thumbnail", "blob:$origin/id")) {
            assertFalse(url, DownloadPolicy.allowed(url, origin))
        }
    }
    @Test fun fileNamesCannotEscapeDownloadDirectory() {
        assertEquals(".._private_file", DownloadPolicy.filename("../private/file"))
        assertEquals("download", DownloadPolicy.filename(".."))
        assertEquals("line_break", DownloadPolicy.filename("line\nbreak"))
        assertEquals(180, DownloadPolicy.filename("x".repeat(300)).length)
        // Shared storage rejects these, and a bidi override can disguise an extension.
        assertEquals("Meeting 10_30_.jpg", DownloadPolicy.filename("Meeting 10:30?.jpg"))
        assertEquals("a_b_c_d_e_.txt", DownloadPolicy.filename("a*b\"c<d>e|.txt"))
        assertEquals("photo_gpj.apk", DownloadPolicy.filename("photo\u202Egpj.apk"))
        // Long names keep their extension and stay within the filesystem's byte limit, whole characters only.
        val long = DownloadPolicy.filename("very long name ".repeat(20) + ".jpg")
        assertTrue(long.endsWith(".jpg") && long.toByteArray().size <= 180)
        val emoji = DownloadPolicy.filename("\uD83D\uDE00".repeat(120) + ".png")
        assertTrue(emoji.endsWith(".png") && emoji.toByteArray().size <= 180)
        assertEquals(0, emoji.removeSuffix(".png").length % 2)
        assertEquals("\uD83D\uDE00", emoji.substring(0, 2))
    }
    @Test fun serverNamesSurviveOldAndroidParsers() {
        assertEquals("Été.jpg", DownloadPolicy.dispositionName("attachment; filename=\"_t_.jpg\"; filename*=UTF-8''%C3%89t%C3%A9.jpg"))
        assertEquals("IMG_1234.jpg", DownloadPolicy.dispositionName("attachment; filename=\"IMG_1234.jpg\""))
        assertEquals("plain name.jpg", DownloadPolicy.dispositionName("attachment; filename=plain name.jpg"))
        assertEquals("a \"quoted\" name.jpg", DownloadPolicy.dispositionName("attachment; filename=\"a \\\"quoted\\\" name.jpg\""))
        assertEquals("1+1.txt", DownloadPolicy.dispositionName("attachment; filename*=UTF-8''1+1.txt"))
        assertEquals("fallback.jpg", DownloadPolicy.dispositionName("attachment; filename=\"fallback.jpg\"; filename*=bogus''%E9.jpg"))
        assertEquals("fallback.jpg", DownloadPolicy.dispositionName("attachment; filename=\"fallback.jpg\"; filename*=UTF-8''%ZZ.jpg"))
        assertNull(DownloadPolicy.dispositionName("attachment"))
        assertNull(DownloadPolicy.dispositionName(null))
        assertEquals(".._private_file", DownloadPolicy.filename(DownloadPolicy.dispositionName("attachment; filename*=UTF-8''..%2Fprivate%2Ffile")!!))
        // Text inside a quoted name cannot pose as another parameter.
        val spoof = "attachment; filename=\"x; filename*=UTF-8''evil.apk; .jpg\""
        assertEquals("x; filename*=UTF-8''evil.apk; .jpg", DownloadPolicy.dispositionName(spoof))
        assertEquals("x; filename_=UTF-8''evil.apk; .jpg", DownloadPolicy.filename(DownloadPolicy.dispositionName(spoof)!!))
        assertEquals("€ rates.pdf", DownloadPolicy.dispositionName("attachment; filename*=UTF-8'en'%E2%82%AC%20rates.pdf"))
        assertNull(DownloadPolicy.dispositionName("attachment; filename"))
    }
    @Test fun genericTypesFollowTheExtension() {
        val android = mapOf("jpg" to "image/jpeg", "html" to "text/html", "svg" to "image/svg+xml", "apk" to "application/vnd.android.package-archive", "mp4" to "video/mp4")
        assertEquals("image/jpeg", DownloadPolicy.mimeType("IMG.JPG", "application/octet-stream", android::get))
        // Active content the server left generic stays generic.
        assertEquals("application/octet-stream", DownloadPolicy.mimeType("page.html", "application/octet-stream", android::get))
        assertEquals("image/png", DownloadPolicy.mimeType("IMG.jpg", "image/png; q=1", android::get))
        assertEquals("application/octet-stream", DownloadPolicy.mimeType("README", null, android::get))
        assertEquals("application/octet-stream", DownloadPolicy.mimeType("archive.xyz", "binary/octet-stream", android::get))
        assertEquals("application/octet-stream", DownloadPolicy.mimeType("logo.svg", "application/octet-stream", android::get))
        assertEquals("application/octet-stream", DownloadPolicy.mimeType("app.apk", null, android::get))
        assertEquals("video/mp4", DownloadPolicy.mimeType("clip.MP4", "application/octet-stream", android::get))
    }
}
