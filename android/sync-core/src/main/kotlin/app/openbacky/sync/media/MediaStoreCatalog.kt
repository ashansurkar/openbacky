package app.openbacky.sync.media

import android.content.ContentResolver
import android.content.ContentUris
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.MediaObservedState

/** Queries MediaStore without using filesystem paths as identity. */
class MediaStoreCatalog(private val resolver: ContentResolver) : MediaCatalog {
    override fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia> {
        if (access.level == MediaAccessLevel.NONE) return emptyList()
        val out: MutableList<DiscoveredMedia> = mutableListOf()
        if (MediaKind.IMAGE in kinds && access.images) {
            out += queryCollection(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaKind.IMAGE)
        }
        if (MediaKind.VIDEO in kinds && access.videos) {
            out += queryCollection(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, MediaKind.VIDEO)
        }
        return out
    }

    /** Indexed ID lookup still reads current permission, revision and visibility metadata. */
    override fun find(access: MediaAccess, kinds: Set<MediaKind>, keys: Set<String>): List<DiscoveredMedia> {
        if (access.level == MediaAccessLevel.NONE || keys.isEmpty()) return emptyList()
        require(keys.size <= 100)
        val ids = keys.mapNotNull { it.substringAfterLast(':').toLongOrNull()?.takeIf { id -> id >= 0 } }.distinct()
        if (ids.isEmpty()) return emptyList()
        val where = "${MediaStore.MediaColumns._ID} IN (${ids.joinToString(",") { "?" }})"
        val args = ids.map { it.toString() }.toTypedArray()
        val rows = mutableListOf<DiscoveredMedia>()
        if (MediaKind.IMAGE in kinds && access.images) rows += queryCollection(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaKind.IMAGE, where, args)
        if (MediaKind.VIDEO in kinds && access.videos) rows += queryCollection(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, MediaKind.VIDEO, where, args)
        return rows.filter { it.mediaKey() in keys }
    }

    private fun queryCollection(collection: Uri, kind: MediaKind, selection: String? = null, args: Array<String>? = null): List<DiscoveredMedia> {
        val projection: Array<String> = projection()
        val rows: MutableList<DiscoveredMedia> = mutableListOf()
        resolver.query(collection, projection, selection, args, null)?.use { cursor ->
            val idIdx: Int = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
            val mimeIdx: Int = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE)
            val sizeIdx: Int = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
            val addedIdx: Int = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_ADDED)
            val takenIdx = cursor.getColumnIndex("datetaken")
            val modifiedIdx: Int = cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DATE_MODIFIED)
            val bucketIdx: Int = cursor.getColumnIndex(MediaStore.MediaColumns.BUCKET_DISPLAY_NAME)
            val folderIdx: Int = cursor.getColumnIndex("bucket_id")
            val pathIdx: Int = cursor.getColumnIndex("relative_path")
            val volumeIdx: Int = cursor.getColumnIndex(VOLUME_NAME)
            val pendingIdx: Int = cursor.getColumnIndex(IS_PENDING)
            val trashedIdx: Int = cursor.getColumnIndex(IS_TRASHED)
            val generationIdx: Int = cursor.getColumnIndex(GENERATION_MODIFIED)
            while (cursor.moveToNext()) {
                val mediaId: String = cursor.getLong(idIdx).toString()
                val uri: Uri = ContentUris.withAppendedId(collection, cursor.getLong(idIdx))
                val size: Long = cursor.getLong(sizeIdx)
                val pending: Boolean = pendingIdx >= 0 && cursor.getInt(pendingIdx) != 0
                val trashed: Boolean = trashedIdx >= 0 && cursor.getInt(trashedIdx) != 0
                val observed: MediaObservedState = when {
                    pending -> MediaObservedState.PENDING
                    trashed -> MediaObservedState.TRASHED
                    size <= 0L -> MediaObservedState.ZERO_BYTE
                    else -> MediaObservedState.ACCESSIBLE
                }
                rows += DiscoveredMedia(
                    volume = volumeName(cursor, volumeIdx),
                    mediaId = mediaId,
                    uri = uri.toString(),
                    generation = if (generationIdx >= 0 && !cursor.isNull(generationIdx)) cursor.getLong(generationIdx) else null,
                    dateTaken = if (takenIdx >= 0 && !cursor.isNull(takenIdx)) cursor.getLong(takenIdx).takeIf { it > 0 } else null,
                    dateAdded = epochToMillis(cursor.getLong(addedIdx)),
                    dateModified = epochToMillis(cursor.getLong(modifiedIdx)),
                    size = size,
                    mime = cursor.getString(mimeIdx),
                    bucket = if (bucketIdx >= 0) cursor.getString(bucketIdx) else null,
                    kind = kind,
                    observedState = observed,
                    folderId = if (folderIdx >= 0) cursor.getString(folderIdx) else null,
                    relativePath = if (pathIdx >= 0) cursor.getString(pathIdx) else null,
                    displayName = cursor.getString(cursor.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)),
                )
            }
        }
        return rows
    }

    private fun projection(): Array<String> {
        val cols: MutableList<String> = mutableListOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.MIME_TYPE,
            MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_ADDED,
            "datetaken",
            MediaStore.MediaColumns.DATE_MODIFIED,
            MediaStore.MediaColumns.BUCKET_DISPLAY_NAME,
            "bucket_id",
        )
        if (Build.VERSION.SDK_INT >= 29) {
            cols += "relative_path"
            cols += VOLUME_NAME
            cols += IS_PENDING
        }
        if (Build.VERSION.SDK_INT >= 30) {
            cols += GENERATION_MODIFIED
            cols += IS_TRASHED
        }
        return cols.toTypedArray()
    }

    private fun volumeName(cursor: Cursor, volumeIdx: Int): String {
        if (volumeIdx >= 0) {
            val value: String? = cursor.getString(volumeIdx)
            if (!value.isNullOrBlank()) return value
        }
        return "external"
    }

    companion object {
        private const val VOLUME_NAME: String = "volume_name"
        private const val IS_PENDING: String = "is_pending"
        private const val IS_TRASHED: String = "is_trashed"
        private const val GENERATION_MODIFIED: String = "generation_modified"

        fun epochToMillis(value: Long): Long = if (value > 10_000_000_000L) value else value * 1000L
    }
}
