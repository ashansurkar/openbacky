package app.openbacky.sync.state

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DiagnosticsRedactionTest {
    @Test
    fun dropsSecretsSignedUrlsObjectKeysAndFilenames() {
        val dirty: Map<String, Any?> = mapOf(
            "state" to "UPLOADING_PARTS",
            "errorCode" to NativeErrorCode.UPLOAD_INCOMPLETE.name,
            "attempts" to 2,
            "confirmedOffset" to 8_388_608L,
            "androidStopReason" to "constraint",
            "secret" to "device-secret",
            "token" to "Bearer abc.def",
            "signedUrl" to "https://storage.example/object?X-Amz-Signature=abc",
            "objectKey" to "tenants/1/orig.bin",
            "filename" to "IMG_0001.jpg",
            "contentUri" to "content://media/external/images/media/10001",
        )
        val clean: Map<String, Any?> = DiagnosticSanitizer.sanitize(dirty)
        assertEquals(
            setOf("state", "errorCode", "attempts", "confirmedOffset", "androidStopReason"),
            clean.keys,
        )
        val encoded: String = DiagnosticSanitizer.encode(dirty)
        assertFalse(DiagnosticSanitizer.containsForbidden(encoded))
        assertFalse(encoded.contains("device-secret"))
        assertFalse(encoded.contains("Bearer"))
        assertFalse(encoded.contains("X-Amz-Signature"))
        assertFalse(encoded.contains("tenants/1"))
        assertFalse(encoded.contains("IMG_0001.jpg"))
        assertFalse(encoded.contains("content://"))
        assertTrue(encoded.contains("UPLOADING_PARTS"))
        assertTrue(encoded.contains("8388608"))
    }

    @Test
    fun redactsBearerAndContentUrisInsideAllowedStringValues() {
        val clean: Map<String, Any?> = DiagnosticSanitizer.sanitize(
            mapOf("state" to "Bearer leaked-token", "attempts" to 1),
        )
        assertEquals("[redacted]", clean["state"])
    }
}
