package app.openbacky.sync.download

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

/** Tracks only this app's downloads for one enrolled device session, never URLs or paths. */
data class DownloadSummary(val id: String, val name: String, val state: String, val received: Long, val total: Long, val createdAt: Long)
data class TrackedDownload(val id: Long, val name: String, val owner: String, val createdAt: Long)

class DownloadTracker(context: Context) {
    private val app = context.applicationContext
    private val preferences = app.getSharedPreferences("openbacky-downloads", Context.MODE_PRIVATE)
    private val manager = app.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

    fun track(id: Long, name: String, owner: String?) {
        if (owner == null || id < 0) return
        synchronized(lock) {
            val entries = records().filter { it.id != id } + TrackedDownload(id, name.take(255), owner, System.currentTimeMillis())
            save(entries.takeLast(200))
        }
    }

    fun list(owner: String?): List<DownloadSummary> {
        if (owner == null) return emptyList()
        return synchronized(lock) { records().filter { it.owner == owner }.mapNotNull(::query).sortedByDescending { it.createdAt } }
    }

    fun cancel(id: String, owner: String?): Boolean = synchronized(lock) {
        val record = owned(id, owner) ?: return@synchronized false
        val snapshot = query(record) ?: return@synchronized false
        // DownloadManager.remove deletes a completed file; never use it on a completed download.
        if (snapshot.state == "complete") return@synchronized false
        manager.remove(record.id)
        save(records().filter { it.id != record.id })
        true
    }

    fun openIntent(id: String, owner: String?): Intent? = synchronized(lock) {
        val record = owned(id, owner) ?: return@synchronized null
        if (query(record)?.state != "complete") return@synchronized null
        val uri: Uri = manager.getUriForDownloadedFile(record.id) ?: return@synchronized null
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, manager.getMimeTypeForDownloadedFile(record.id) ?: "application/octet-stream")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    fun clear() = synchronized(lock) { preferences.edit().remove("items").commit(); Unit }

    private fun owned(id: String, owner: String?): TrackedDownload? {
        if (owner == null || !id.matches(Regex("^(0|[1-9][0-9]{0,18})$"))) return null
        val numeric = id.toLongOrNull() ?: return null
        return records().firstOrNull { it.id == numeric && it.owner == owner }
    }

    private fun query(record: TrackedDownload): DownloadSummary? {
        manager.query(DownloadManager.Query().setFilterById(record.id))?.use { cursor ->
            if (!cursor.moveToFirst()) return null
            fun number(column: String) = cursor.getLong(cursor.getColumnIndexOrThrow(column))
            val state = when (cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))) {
                DownloadManager.STATUS_PENDING -> "queued"
                DownloadManager.STATUS_RUNNING -> "running"
                DownloadManager.STATUS_PAUSED -> "waiting"
                DownloadManager.STATUS_SUCCESSFUL -> "complete"
                else -> "failed"
            }
            return DownloadSummary(record.id.toString(), record.name, state, number(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR).coerceAtLeast(0), number(DownloadManager.COLUMN_TOTAL_SIZE_BYTES), record.createdAt)
        }
        return null
    }

    private fun records(): List<TrackedDownload> = runCatching {
        val array = JSONArray(preferences.getString("items", "[]"))
        (0 until array.length()).map { index ->
            val item = array.getJSONObject(index)
            TrackedDownload(item.getLong("id"), item.getString("name"), item.getString("owner"), item.getLong("createdAt"))
        }
    }.getOrDefault(emptyList())

    private fun save(records: List<TrackedDownload>) {
        val array = JSONArray()
        for (record in records) array.put(JSONObject().put("id", record.id).put("name", record.name).put("owner", record.owner).put("createdAt", record.createdAt))
        preferences.edit().putString("items", array.toString()).commit()
    }

    companion object { private val lock = Any() }
}
