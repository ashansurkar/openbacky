package app.openbacky.android

import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import org.json.JSONObject
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Android's own download naming against the headers both servers send (download-names.json, also checked by
 * tests/download-headers.test.ts). Older app builds name files with URLUtil alone, so the server must suffice.
 */
@RunWith(RobolectricTestRunner::class)
class DownloadNamesTest {
    // Read in place (the test runs from android/app) so the shared fixture needs no Gradle change.
    private val fixture = JSONObject(generateSequence(File("").absoluteFile) { it.parentFile }
        .map { File(it, "tests/fixtures/android-native/download-names.json") }.first { it.isFile }.readText())
    private val url = fixture.getString("url")
    private val typeFor: (String) -> String? = { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it) }

    @Test @Config(sdk = [34]) fun android14KeepsTheServersNamesAndTypes() {
        val before = fixture.getJSONObject("before")
        assertEquals(before.getString("legacy"), URLUtil.guessFileName(url, before.getString("header"), before.getString("type")))
        val downloads = fixture.getJSONArray("downloads")
        for (index in 0 until downloads.length()) {
            val item = downloads.getJSONObject(index)
            val header = item.getString("header")
            val type = item.getString("type")
            assertEquals(item.getString("name"), item.getString("legacy"), URLUtil.guessFileName(url, header, type))
            val saved = DownloadPolicy.filename(DownloadPolicy.dispositionName(header) ?: URLUtil.guessFileName(url, header, type))
            assertEquals(item.getString("name"), item.getString("app"), saved)
            // A download the server left generic (active content) stays generic in the app too.
            assertEquals(item.getString("name"), type, DownloadPolicy.mimeType(saved, type, typeFor))
        }
        assertTypesMatchAndroid()
    }

    @Test @Config(sdk = [35]) fun android15AgreesOnEveryLabelledType() = assertTypesMatchAndroid()

    private fun assertTypesMatchAndroid() {
        val types = fixture.getJSONObject("types")
        for (extension in types.keys()) assertEquals(extension, types.getString(extension), typeFor(extension))
    }
}
