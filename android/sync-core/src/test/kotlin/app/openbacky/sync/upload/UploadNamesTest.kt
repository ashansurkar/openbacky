package app.openbacky.sync.upload

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class UploadNamesTest {
    @Test
    fun fallbackBackupNameUsesJobIdAndSafeExtension() {
        val id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        assertEquals("$id.jpg", UploadNames.backupName(id, "image/jpeg"))
        assertEquals("$id.mp4", UploadNames.backupName(id, "video/mp4"))
        assertEquals("$id.bin", UploadNames.backupName(id, "application/x-msdownload"))
        assertFalse(UploadNames.backupName(id, "image/jpeg").contains("IMG_"))
        assertFalse(UploadNames.backupName(id, "image/jpeg").contains(".."))
    }

    @Test
    fun sourceNamesPreserveOriginalUnicodeNamesAndFallbackWhenMissing() {
        assertEquals("IMG_20261019_102200.jpg", UploadNames.sourceName("IMG_20261019_102200.jpg", "job", "image/jpeg"))
        assertEquals("家族 여행.heic", UploadNames.sourceName("家族 여행.heic", "job", "image/heic"))
        assertEquals("job.jpg", UploadNames.sourceName(null, "job", "image/jpeg"))
    }

    @Test
    fun uniqueBackupNamePreservesExtensionWithinServerByteLimit() {
        val id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        assertEquals("Photo ($id).jpg", UploadNames.uniqueBackupName("Photo.jpg", id))
        assertEquals("README ($id)", UploadNames.uniqueBackupName("README", id))
        val long = UploadNames.sourceName("家族".repeat(100) + ".heic", id, "image/heic")
        val unique = UploadNames.uniqueBackupName(long, id)
        assertTrue(unique.endsWith(" ($id).heic"))
        assertTrue(unique.toByteArray(Charsets.UTF_8).size <= 240)
    }

    @Test
    fun rejectsHostileMime() {
        assertTrue(UploadNames.acceptableMime("image/jpeg"))
        assertTrue(UploadNames.acceptableMime("video/mp4"))
        assertFalse(UploadNames.acceptableMime("image/jpeg; filename=\"../../etc/passwd\""))
        assertFalse(UploadNames.acceptableMime("text/html"))
        assertFalse(UploadNames.acceptableMime("image/jpeg\n"))
        assertFalse(UploadNames.acceptableMime(null))
    }
}
