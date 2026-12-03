package app.openbacky.sync.media

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.testContext
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadows.ShadowContentResolver

@RunWith(RobolectricTestRunner::class)
class MediaStoreLookupTest {
    @Test fun lookupUsesBoundIdsAndCurrentMetadataWithoutScanningCollections() {
        val queries = mutableListOf<Pair<String?, List<String>>>()
        val provider = object : ContentProvider() {
            override fun onCreate() = true
            override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, sort: String?): Cursor {
                queries += selection to args.orEmpty().toList()
                val columns = projection!!.map { it }.toTypedArray()
                return MatrixCursor(columns).apply { addRow(columns.map<String, Any?> { column -> when (column) {
                    "_id" -> 42L; "mime_type" -> "image/jpeg"; "_size" -> 200L
                    "date_added", "date_modified" -> 1000L; "datetaken" -> 1000000L
                    "volume_name" -> "external_primary"; "generation_modified" -> 7L
                    "is_pending", "is_trashed" -> 0; "_display_name" -> "photo.jpg"
                    "bucket_id" -> "camera"; "bucket_display_name" -> "Camera"; "relative_path" -> "DCIM/Camera/"
                    else -> null
                } }.toTypedArray()) }
            }
            override fun getType(uri: Uri): String? = null
            override fun insert(uri: Uri, values: ContentValues?): Uri? = null
            override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
            override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0
        }
        ShadowContentResolver.registerProviderInternal("media", provider)
        val catalog = MediaStoreCatalog(testContext().contentResolver)
        val selected = catalog.find(MediaAccess.FULL, setOf(MediaKind.IMAGE), setOf("external_primary:42")).single()
        assertEquals(listOf("_id IN (?)" to listOf("42")), queries)
        assertEquals(200L, selected.size)
        assertEquals("photo.jpg", selected.displayName)
        queries.clear()
        assertTrue(catalog.find(MediaAccess.NONE, setOf(MediaKind.IMAGE), setOf("external_primary:42")).isEmpty())
        assertTrue(catalog.find(MediaAccess.FULL, setOf(MediaKind.IMAGE), setOf("external_primary:42 OR 1=1")).isEmpty())
        assertTrue(queries.isEmpty())
        assertTrue(catalog.find(MediaAccess.FULL, setOf(MediaKind.IMAGE), setOf("other_volume:42")).isEmpty())
    }
}
