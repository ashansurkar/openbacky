package app.openbacky.sync.upload

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.util.concurrent.ConcurrentHashMap

class FakeMediaContentProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?,
    ): Cursor {
        val file: File = fileFor(uri)
        val columns: Array<String> =
            projection?.map { it }?.toTypedArray() ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val cursor = MatrixCursor(columns)
        val values: Array<Any?> = Array(columns.size) { index ->
            when (columns[index]) {
                OpenableColumns.DISPLAY_NAME -> file.name
                OpenableColumns.SIZE -> file.length()
                android.provider.MediaStore.MediaColumns.DATE_MODIFIED -> file.lastModified() / 1000
                android.provider.DocumentsContract.Document.COLUMN_LAST_MODIFIED -> file.lastModified()
                "generation_modified" -> generations[uri.lastPathSegment] ?: 7L
                "is_favorite" -> favourites[uri.lastPathSegment].also {
                    if (it == -1) throw android.database.sqlite.SQLiteException("unsupported column")
                }
                else -> null
            }
        }
        cursor.addRow(values)
        return cursor
    }

    override fun getType(uri: Uri): String = types[uri.lastPathSegment] ?: "application/octet-stream"

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
        ParcelFileDescriptor.open(fileFor(uri), ParcelFileDescriptor.MODE_READ_ONLY)

    private fun fileFor(uri: Uri): File =
        if (uri.lastPathSegment in denied) throw SecurityException("media access denied")
        else files[uri.lastPathSegment] ?: error("missing fake media ${uri.lastPathSegment}")

    companion object {
        const val AUTHORITY: String = "app.openbacky.sync.test.media"
        val favourites: ConcurrentHashMap<String, Int> = ConcurrentHashMap()
        val generations: ConcurrentHashMap<String, Long> = ConcurrentHashMap()
        val files: ConcurrentHashMap<String, File> = ConcurrentHashMap()
        val types: ConcurrentHashMap<String, String> = ConcurrentHashMap()
        val denied: MutableSet<String> = ConcurrentHashMap.newKeySet()

        fun uri(id: String): Uri = Uri.parse("content://$AUTHORITY/$id")

        fun put(dir: File, id: String, bytes: ByteArray): Uri {
            val file = File(dir, "fake-media-$id.bin")
            file.writeBytes(bytes)
            files[id] = file
            return uri(id)
        }

        fun replace(id: String, bytes: ByteArray) {
            val file: File = files[id] ?: error("missing fake media $id")
            file.writeBytes(bytes)
        }
    }
}
