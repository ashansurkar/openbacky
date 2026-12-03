package app.openbacky.sync.media

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.MediaObservedState
import app.openbacky.sync.upload.UploadNames
import java.security.MessageDigest

/** Only explicitly granted document trees are scanned. Never requests broad filesystem access. */
class DocumentMediaCatalog(private val resolver: ContentResolver) : MediaCatalog {
    data class Root(val uri: Uri, val volume: String, val name: String)
    fun roots(): List<Root> = resolver.persistedUriPermissions.filter { it.isReadPermission && DocumentsContract.isTreeUri(it.uri) }
        .sortedBy { it.uri.toString() }.mapNotNull { permission ->
            try {
                val uri = DocumentsContract.buildDocumentUriUsingTree(permission.uri, DocumentsContract.getTreeDocumentId(permission.uri))
                resolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { cursor ->
                    if (!cursor.moveToFirst()) null else Root(permission.uri, "documents-" + digest(permission.uri.toString()).take(24),
                        UploadNames.sourceName(cursor.getString(0), "Documents", null))
                }
            } catch (_: SecurityException) { null }
              catch (_: java.io.FileNotFoundException) { null }
        }

    override fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia> {
        if (MediaKind.DOCUMENT !in kinds) return emptyList()
        val result = mutableListOf<DiscoveredMedia>()
        val seenFiles = mutableSetOf<String>()
        for (root in roots()) {
            val pending = java.util.ArrayDeque<Pair<String, String>>()
            pending.add(DocumentsContract.getTreeDocumentId(root.uri) to root.name)
            val visited = mutableSetOf<String>()
            while (pending.isNotEmpty()) {
                val (parent, path) = pending.removeFirst()
                if (!visited.add(parent)) continue
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(root.uri, parent)
                try {
                    resolver.query(children, COLUMNS, null, null, null)?.use { cursor ->
                        while (cursor.moveToNext()) {
                            val id = cursor.getString(0) ?: continue
                            val name = UploadNames.sourceName(cursor.getString(1), digest(id).take(12), null)
                            val mime = cursor.getString(2) ?: "application/octet-stream"
                            if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                                require(path.length + name.length < 900) { "Choose a document folder closer to these files; this path is too long." }
                                pending.add(id to "$path/$name")
                                continue
                            }
                            if (!isDocumentMime(mime) || cursor.isNull(3)) continue
                            val identity = root.uri.authority + ":" + id
                            if (!seenFiles.add(identity)) continue
                            val size = cursor.getLong(3)
                            val modified = if (cursor.isNull(4)) 0 else cursor.getLong(4)
                            val uri = DocumentsContract.buildDocumentUriUsingTree(root.uri, id)
                            result += DiscoveredMedia(root.volume, digest(identity), uri.toString(), null,
                                modified, modified, size, mime, path.substringAfterLast('/'), MediaKind.DOCUMENT,
                                if (size > 0) MediaObservedState.ACCESSIBLE else MediaObservedState.ZERO_BYTE,
                                relativePath = path, displayName = name)
                        }
                    }
                } catch (_: SecurityException) { /* A revoked tree never exposes files. */ }
                  catch (_: java.io.FileNotFoundException) { /* A removed provider can be selected again. */ }
            }
        }
        return result
    }

    companion object {
        private val COLUMNS = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED)
        fun isDocumentMime(mime: String?): Boolean = mime != null && (mime.startsWith("application/") || mime.startsWith("text/")) && UploadNames.acceptablePickedMime(mime)
        fun digest(value: String): String = app.openbacky.sync.upload.ContentPartReader.hex(MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8)))
    }
}

class BackupMediaCatalog(resolver: ContentResolver) : MediaCatalog {
    private val media = MediaStoreCatalog(resolver)
    val documents = DocumentMediaCatalog(resolver)
    override fun find(access: MediaAccess, kinds: Set<MediaKind>, keys: Set<String>): List<DiscoveredMedia> =
        media.find(access, kinds, keys) + if (MediaKind.DOCUMENT in kinds) documents.find(access, kinds, keys) else emptyList()
    override fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia> = media.query(access, kinds) + documents.query(access, kinds)
}
