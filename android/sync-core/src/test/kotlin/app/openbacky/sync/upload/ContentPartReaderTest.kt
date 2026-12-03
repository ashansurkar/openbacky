package app.openbacky.sync.upload

import android.net.Uri
import app.openbacky.sync.testContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.ByteArrayOutputStream
import java.security.MessageDigest

@RunWith(RobolectricTestRunner::class)
class ContentPartReaderTest {
    @Before
    fun install() { installFakeMediaProvider() }

    @Test fun preparedChunkRetainsTheBytesWhoseChecksumWasCalculated() {
        val original = ByteArray(12000) { (it % 251).toByte() }
        val uri = FakeMediaContentProvider.put(testContext().cacheDir, "prepared", original)
        val part = ContentPartReader.preparePart(testContext().contentResolver, uri, 1000, 8000)
        val expected = original.copyOfRange(1000, 9000)
        assertTrue(expected.contentEquals(part.bytes!!))
        assertEquals(ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(expected)), part.digest)
        FakeMediaContentProvider.files["prepared"]!!.writeBytes(ByteArray(12000))
        assertTrue(expected.contentEquals(part.bytes!!))
    }

    @Test
    fun hashesAndCopiesABoundedRangeWithoutReadingTheWholeFileAsOneArray() {
        val payload = ByteArray(200_000) { i -> (i % 251).toByte() }
        val uri: Uri = FakeMediaContentProvider.put(testContext().cacheDir, "range", payload)
        val offset = 50_000L
        val length = 8_000
        val hashed: HashedPart = ContentPartReader.hashPart(testContext().contentResolver, uri, offset, length)
        val expected: String = MessageDigest.getInstance("SHA-256")
            .digest(payload.copyOfRange(offset.toInt(), offset.toInt() + length))
            .joinToString("") { "%02x".format(it) }
        assertEquals(expected, hashed.digest)
        assertEquals(length, hashed.size)
        val out = ByteArrayOutputStream()
        ContentPartReader.copyPart(testContext().contentResolver, uri, offset, length, out)
        assertTrue(payload.copyOfRange(offset.toInt(), offset.toInt() + length).contentEquals(out.toByteArray()))
        assertEquals(200_000L, ContentPartReader.snapshot(testContext().contentResolver, uri).size)
        assertEquals(64 * 1024, ContentPartReader.STREAM_BUFFER_BYTES)
    }
}
