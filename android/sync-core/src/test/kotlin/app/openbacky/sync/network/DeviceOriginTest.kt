package app.openbacky.sync.network

import app.openbacky.sync.state.NativeErrorCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.net.URI

class DeviceOriginTest {
    @Test
    fun httpsOriginIsAcceptedAndStripsPath() {
        val origin: URI = DeviceOrigin.parse("https://app.openbacky.com/extra/", cleartextAllowed = false)
        assertEquals("https://app.openbacky.com", DeviceOrigin.headerValue(origin))
        assertEquals(
            "https://app.openbacky.com/api/uploads",
            DeviceOrigin.apiUrl(origin, "/api/uploads").toString(),
        )
    }

    @Test fun queryParametersRemainSeparateAndEncodedValuesArePreserved() {
        val origin=DeviceOrigin.parse("https://app.openbacky.com",false)
        val url=DeviceOrigin.apiUrl(origin,"/api/device-sync/matches?cursor=page%2Btwo%2Fthree%3D&limit=200")
        assertEquals("app.openbacky.com",url.host)
        assertEquals("/api/device-sync/matches",url.path)
        assertEquals("cursor=page%2Btwo%2Fthree%3D&limit=200",url.query)
    }

    @Test fun apiPathsCannotReplaceAuthorityAddFragmentsOrTraverse() {
        val origin=DeviceOrigin.parse("https://app.openbacky.com",false)
        for(path in listOf("//evil.test/api","/api/uploads#fragment","/api/%2e%2e/private","/api/../private","https://evil.test/api","/api/\\evil")) {
            try { DeviceOrigin.apiUrl(origin,path);fail("Expected invalid API path") }catch(_:IllegalArgumentException){}
        }
    }

    @Test
    fun productionHttpIsCleartextDenied() {
        try {
            DeviceOrigin.parse("http://127.0.0.1:8081", cleartextAllowed = false)
            fail("expected cleartext denial")
        } catch (error: ApiException) {
            assertEquals(NativeErrorCode.DEVICE_CLEARTEXT_DENIED, error.code)
            assertFalse(error.retryable)
        }
    }

    @Test
    fun debugLoopbackHttpIsAllowed() {
        val origin: URI = DeviceOrigin.parse("http://127.0.0.1:8081/", cleartextAllowed = true)
        assertEquals("http://127.0.0.1:8081", DeviceOrigin.headerValue(origin))
    }

    @Test
    fun debugHttpToPublicHostIsDenied() {
        try {
            DeviceOrigin.parse("http://example.com", cleartextAllowed = true)
            fail("expected cleartext denial")
        } catch (error: ApiException) {
            assertEquals(NativeErrorCode.DEVICE_CLEARTEXT_DENIED, error.code)
        }
    }

    @Test
    fun clientSourceKeepsSystemTlsValidation() {
        val source = readNearby("src/main/kotlin/app/openbacky/sync/network/DeviceApiClient.kt")
        assertFalse(source.contains("X509TrustManager"))
        assertFalse(source.contains("HostnameVerifier"))
        assertFalse(source.contains("SSLSocketFactory"))
        assertFalse(source.contains("trustAll"))
        // Self-hosted servers may use plain HTTP or a user-installed authority; hosted openBacky never may.
        val release = readNearby("app/src/main/res/xml/network_security_config.xml")
        val hosted = Regex("<domain-config cleartextTrafficPermitted=\"false\">([\\s\\S]*?)</domain-config>").find(release)?.groupValues?.get(1)
        assertNotNull(hosted)
        assertTrue(hosted!!.contains("<domain includeSubdomains=\"true\">openbacky.com</domain>"))
        assertTrue(hosted.contains("certificates src=\"system\""))
        assertFalse(hosted.contains("src=\"user\""))
        assertFalse(release.contains("overridePins"))
        // One policy for every build type: a debug-only override would test something users never run.
        assertTrue(runCatching { readNearby("app/src/debug/res/xml/network_security_config.xml") }.isFailure)
    }

    @Test
    fun rejectsUserInfoAndRelativeValues() {
        try {
            DeviceOrigin.parse("https://user:pass@app.openbacky.com", cleartextAllowed = false)
            fail("expected origin denial")
        } catch (error: ApiException) {
            assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, error.code)
        }
        try {
            DeviceOrigin.parse("/api/uploads", cleartextAllowed = true)
            fail("expected origin denial")
        } catch (error: ApiException) {
            assertEquals(NativeErrorCode.DEVICE_ORIGIN_DENIED, error.code)
        }
    }

    @Test
    fun uploadPathRequiresUuid() {
        assertEquals(
            "/api/uploads/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/complete",
            DeviceOrigin.uploadPath("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "/complete"),
        )
        try {
            DeviceOrigin.uploadPath("../etc/passwd")
            fail("expected invalid id")
        } catch (_: IllegalArgumentException) {
        }
        try {
            DeviceOrigin.apiUrl(DeviceOrigin.parse("https://app.openbacky.com", false), "https://evil.test")
            fail("expected invalid path")
        } catch (_: IllegalArgumentException) {
        }
    }

    @Test
    fun mapsNativeErrorCodesFromWireAndLegacyUploadMessages() {
        val revoked: ApiException = ApiException.from(
            401,
            """{"error":"This device is no longer connected.","code":"DEVICE_AUTH_REVOKED"}""",
        )
        assertEquals(NativeErrorCode.DEVICE_AUTH_REVOKED, revoked.code)
        assertFalse(revoked.retryable)
        assertEquals(
            NativeErrorCode.UPLOAD_SESSION_EXPIRED,
            ApiException.from(404, """{"error":"Upload session expired. Start again."}""").code,
        )
        assertEquals(
            NativeErrorCode.UPLOAD_CHECKSUM_MISMATCH,
            ApiException.from(422, """{"error":"Part checksum did not match. Retry this part."}""").code,
        )
        assertEquals(
            NativeErrorCode.UPLOAD_QUOTA_EXCEEDED,
            ApiException.from(413, """{"error":"Storage quota exceeded."}""").code,
        )
        assertTrue(ApiException.from(503, """{"error":"Temporary failure."}""").retryable)
        assertTrue(ApiException.from(409, """{"error":"Upload offset changed. Refresh the session and resume."}""").retryable)
    }
}

private fun readNearby(relative: String): String {
    val cwd = java.io.File(System.getProperty("user.dir") ?: ".").canonicalFile
    val roots = generateSequence(cwd) { it.parentFile }.take(6)
    val files = roots.flatMap { root ->
        sequenceOf(
            java.io.File(root, relative),
            java.io.File(root, "sync-core/$relative"),
            java.io.File(root, "android/$relative"),
            java.io.File(root, "android/sync-core/$relative"),
            java.io.File(root, "../$relative"),
        )
    }
    return files.firstOrNull { it.isFile }?.readText()
        ?: throw java.io.FileNotFoundException("$relative (cwd=$cwd)")
}
