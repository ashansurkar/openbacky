package app.openbacky.sync.media

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

/** Short-lived traversal snapshots. Selection/upload still revalidates live sources and ownership. */
class DeviceMediaPages(private val now: () -> Long = { android.os.SystemClock.elapsedRealtime() }) {
    enum class Sort(val wire: String) {
        NEWEST("newest"), CONTENT("content"), LARGEST("largest"), SMALLEST("smallest");

        companion object {
            fun fromWire(value: String?): Sort = entries.firstOrNull { it.wire == value } ?: NEWEST
        }
    }

    /** Half-open capture interval in epoch milliseconds (date added is the fallback). */
    data class TakenRange(val from: Long? = null, val until: Long? = null) {
        init { require(from == null || until == null || from < until) { "Invalid capture date range." } }
        fun includes(stamp: Long) = (from == null || stamp >= from) && (until == null || stamp < until)
    }

    data class Page(val items: List<DeviceMediaItem>, val total: Int, val deviceTotal: Int, val snapshot: String, val next: String?)
    private data class Snapshot(val owner: String, val folder: String?, val search: String, val sort: Sort, val range: TakenRange, val items: List<DeviceMediaItem>,
        val total: Int, val digest: String, val expires: Long)
    private val lock = Mutex()
    private val snapshots = linkedMapOf<String, Snapshot>()

    suspend fun page(owner: String, access: MediaAccess, folder: String?, search: String, cursor: String?, limit: Int,
        sort: Sort = Sort.NEWEST, range: TakenRange = TakenRange(), load: suspend () -> List<DeviceMediaItem>): Page = lock.withLock {
        snapshots.entries.removeAll { it.value.expires <= now() || it.value.owner != owner || access.level != MediaAccessLevel.FULL }
        val parts = cursor?.split(':')
        val offset = parts?.last()?.toIntOrNull() ?: 0
        require(offset >= 0) { "Invalid device page. Refresh This device." }
        val token: String
        val saved: Snapshot
        if (parts?.size == 2) {
            token = parts[0]
            saved = requireNotNull(snapshots[token]) { "This device page expired. Refresh before continuing." }
            require(saved.owner == owner && saved.folder == folder && saved.search == search && saved.sort == sort && saved.range == range) { "Device page changed. Refresh before continuing." }
        } else {
            require(cursor == null || cursor.toIntOrNull() != null) { "Invalid device page." }
            val all = load()
            val filtered = all.filter { (folder.isNullOrEmpty() || it.media.folderKey() == folder) &&
                (search.isEmpty() || it.media.displayName.orEmpty().contains(search, ignoreCase = true)) && range.includes(it.media.dateTaken ?: it.media.dateAdded) }
            // The catalog supplies newest-first order, which also breaks equal-size ties.
            val sorted = when (sort) {
                Sort.NEWEST -> filtered
                Sort.CONTENT -> filtered.sortedByDescending { it.media.dateTaken ?: it.media.dateAdded }
                Sort.LARGEST -> filtered.sortedByDescending { it.media.size }
                Sort.SMALLEST -> filtered.sortedBy { it.media.size }
            }
            saved = Snapshot(owner, folder, search, sort, range, sorted, all.size,
                DocumentMediaCatalog.digest(all.joinToString("\n") { it.revision + ":" + it.media.dateTaken }), now() + 300_000)
            token = UUID.randomUUID().toString()
            if (access.level == MediaAccessLevel.FULL) {
                while (snapshots.size >= 2) snapshots.remove(snapshots.keys.first())
                snapshots[token] = saved
            }
        }
        require(offset <= saved.items.size) { "Invalid device page. Refresh This device." }
        val end = minOf(offset + limit.coerceIn(1,100), saved.items.size)
        Page(saved.items.subList(offset,end),saved.items.size,saved.total,saved.digest,
            if(end == saved.items.size) null else if(access.level == MediaAccessLevel.FULL) "$token:$end" else end.toString())
    }
}
