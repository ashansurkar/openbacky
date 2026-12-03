package app.openbacky.sync.media

import app.openbacky.sync.state.MediaKind

enum class MediaAccessLevel {
    NONE,
    SELECTED,
    IMAGES_ONLY,
    VIDEOS_ONLY,
    FULL,
}

data class MediaAccess(
    val level: MediaAccessLevel,
    val images: Boolean,
    val videos: Boolean,
) {
    fun allows(kind: MediaKind): Boolean = when (kind) {
        MediaKind.IMAGE -> images
        MediaKind.VIDEO -> videos
        MediaKind.DOCUMENT -> true // Actual access is enforced by persisted document-tree grants.
    }

    fun missingItemsMean(): LostMediaReason = when (level) {
        MediaAccessLevel.FULL -> LostMediaReason.UNAVAILABLE
        else -> LostMediaReason.PERMISSION_LOST
    }

    companion object {
        val NONE: MediaAccess = MediaAccess(MediaAccessLevel.NONE, images = false, videos = false)
        val FULL: MediaAccess = MediaAccess(MediaAccessLevel.FULL, images = true, videos = true)
        val SELECTED: MediaAccess = MediaAccess(MediaAccessLevel.SELECTED, images = true, videos = true)
        val IMAGES_ONLY: MediaAccess = MediaAccess(MediaAccessLevel.IMAGES_ONLY, images = true, videos = false)
        val VIDEOS_ONLY: MediaAccess = MediaAccess(MediaAccessLevel.VIDEOS_ONLY, images = false, videos = true)
    }
}

enum class LostMediaReason { PERMISSION_LOST, UNAVAILABLE }

data class DiscoveredMedia(
    val volume: String,
    val mediaId: String,
    val uri: String,
    val generation: Long?,
    val dateAdded: Long,
    val dateModified: Long,
    val size: Long,
    val mime: String?,
    val bucket: String?,
    val kind: MediaKind,
    val observedState: app.openbacky.sync.state.MediaObservedState,
    val folderId: String? = null,
    val relativePath: String? = null,
    val displayName: String? = null,
    val dateTaken: Long? = null,
) {
    fun mediaKey(): String = app.openbacky.sync.state.mediaKey(volume, mediaId)
    fun folderKey(): String = volume + ":" + (relativePath?.trim('/')?.takeIf { it.isNotBlank() } ?: folderId?.let { "bucket:$it" } ?: bucket ?: "Other")
    fun folderPath(): String = relativePath?.trim('/')?.takeIf { it.isNotBlank() } ?: bucket ?: "Other"
}
