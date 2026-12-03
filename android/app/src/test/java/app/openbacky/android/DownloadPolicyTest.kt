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
    }
}
