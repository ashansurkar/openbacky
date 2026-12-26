package app.openbacky.plugin

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import app.openbacky.sync.SyncCore
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.media.MediaAccess
import app.openbacky.sync.media.MediaAccessLevel
import app.openbacky.sync.push.NativePushCapability
import app.openbacky.sync.push.NativePushRegistration
import app.openbacky.sync.state.BackupConstraint
import app.openbacky.sync.state.JobPage
import app.openbacky.sync.state.JobQuery
import app.openbacky.sync.state.LocalSyncSnapshot
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncSettings
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.UploadJobSummary
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PluginCall
import org.json.JSONArray
import org.json.JSONObject

internal object NativeSyncJson {
    fun js(build: JSObject.() -> Unit): JSObject = JSObject().apply(build)

    fun capabilities(debug: Boolean, nativePush: NativePushCapability): JSObject = js {
        put("nativeSync", true)
        put("pluginVersion", SyncCore.CONTRACT_VERSION)
        put("platform", "android")
        put("androidSdk", Build.VERSION.SDK_INT)
        put("minSdk", 26)
        put("selectedMediaAccess", Build.VERSION.SDK_INT >= 34)
        put("userInitiatedTransfer", Build.VERSION.SDK_INT >= 34)
        put("pickedUpload", true)
        put("albumUpload", true)
        put("albumPersonalCopy", true)
        // The ShareSheet plugin opens from the main thread; 0.4.32 and older crashed, so the web only uses it here.
        put("shareSheet", true)
        put("folderBackup", true)
        put("instantFolderBackup", true)
        put("folderUploadCounts", true)
        put("backgroundMatching", true)
        put("documentBackup", true)
        put("downloadTracking", true)
        put("deviceCleanup", Build.VERSION.SDK_INT >= 30)
        put("deviceLibrary", true)
        put("devicePhotoOriginal", true)
        put("deviceVideoPlayback", true)
        put("deviceMediaSort", true)
        put("deviceContentDates", true)
        put("deviceStatusCache", true)
        put("deviceTrash", Build.VERSION.SDK_INT >= 30)
        put("nativePush", pushCapability(nativePush))
        put("cleartextAllowed", debug)
    }

    fun pushCapability(value: NativePushCapability): JSObject = js {
        put("available", value.available)
        put("provider", value.provider ?: JSONObject.NULL)
        put("mode", value.mode.wire)
        put("reason", value.reason ?: JSONObject.NULL)
    }

    fun pushRegistration(value: NativePushRegistration): JSObject {
        val capability = value.capability
        val code = value.code
        return js {
            put("ok", value.ok)
            put("pushRegistered", value.pushRegistered)
            if (code != null) put("code", code.name)
            if (capability != null) put("nativePush", pushCapability(capability))
        }
    }

    fun permission(access: MediaAccess, notifications: String): JSObject {
        val images: String
        val videos: String
        val limited: Boolean
        when (access.level) {
            MediaAccessLevel.FULL -> {
                images = "full"; videos = "full"; limited = false
            }
            MediaAccessLevel.IMAGES_ONLY -> {
                images = "full"; videos = "none"; limited = false
            }
            MediaAccessLevel.VIDEOS_ONLY -> {
                images = "none"; videos = "full"; limited = false
            }
            MediaAccessLevel.SELECTED -> {
                images = if (access.images) "selected" else "none"
                videos = if (access.videos) "selected" else "none"
                limited = true
            }
            MediaAccessLevel.NONE -> {
                images = "none"; videos = "none"; limited = false
            }
        }
        return js {
            put("images", images)
            put("videos", videos)
            put("notifications", notifications)
            put("limitedAccess", limited)
        }
    }

    fun settings(value: SyncSettings): JSObject = js {
        put("enabled", value.enabled)
        put("paused", value.paused)
        put("mediaTypes", JSArray(value.mediaTypes.map { it.wire }))
        put("destination", destination(value.destination))
        put("constraints", JSArray(value.constraints.map { it.wire }))
        put("baselineAt", value.baselineAt ?: JSONObject.NULL)
        put("includeExisting", value.includeExisting)
        put("sourceFolders", value.sourceFolders?.let { JSArray(it) } ?: JSONObject.NULL)
        put("preserveFolders", value.preserveFolders)
        put("createAlbums", value.createAlbums)
    }

    fun status(snapshot: LocalSyncSnapshot, permission: JSObject): JSObject = js {
        put("enrolled", snapshot.enrolled)
        put("origin", snapshot.origin ?: JSONObject.NULL)
        put("deviceSessionId", snapshot.deviceSessionId ?: JSONObject.NULL)
        put("settings", settings(snapshot.settings))
        put("permission", permission)
        put("counts", counts(snapshot.counts))
        snapshot.counts.queuedBytes?.let { put("queuedBytes", it) }
        put("lastRunAt", snapshot.lastRunAt ?: JSONObject.NULL)
        put("lastErrorCode", snapshot.lastErrorCode?.name ?: JSONObject.NULL)
        put("stopped", snapshot.stopped)
    }

    private fun progressTotals(value: app.openbacky.sync.notify.UploadProgressTotals): JSObject = js {
        put("counts", counts(value.counts))
        put("totalFiles", value.totalFiles)
        put("confirmedBytes", value.confirmedBytes)
        put("totalBytes", value.totalBytes)
    }

    fun uploadProgress(value: app.openbacky.sync.notify.UploadBatchProgress): JSObject = progressTotals(value.totals).apply {
        put("batchId", value.batchId ?: JSONObject.NULL)
        put("groups", JSArray(value.groups.map { group -> progressTotals(group.totals).apply {
            put("source", group.route.source)
            put("sourceFolder", group.route.sourceFolder?.let { folder -> js { put("id", folder.id); put("name", folder.name) } } ?: JSONObject.NULL)
            put("destination", destination(group.route.destination))
        } }))
    }

    fun counts(value: app.openbacky.sync.state.SyncCounts): JSObject = js {
        put("queued", value.queued); put("active", value.active); put("complete", value.complete)
        put("waiting", value.waiting); put("blocked", value.blocked); put("failed", value.failed)
    }

    fun diagnostics(value: app.openbacky.sync.state.DiagnosticExport): JSObject = js {
        put("contractVersion", value.contractVersion)
        put("generatedAt", value.generatedAt)
        put("enrolled", value.enrolled)
        put("enabled", value.enabled)
        put("paused", value.paused)
        put("stopped", value.stopped)
        put("lastRunAt", value.lastRunAt ?: JSONObject.NULL)
        put("lastErrorCode", value.lastErrorCode?.name ?: JSONObject.NULL)
        put("counts", js {
            put("queued", value.counts.queued)
            put("active", value.counts.active)
            put("complete", value.counts.complete)
            put("waiting", value.counts.waiting)
            put("blocked", value.counts.blocked)
            put("failed", value.counts.failed)
        })
        put("discovered", value.discovered)
        put("confirmedBytes", value.confirmedBytes)
        val retries = JSObject()
        for ((key, count) in value.retriesByCategory) retries.put(key, count)
        put("retriesByCategory", retries)
        val blocked = JSObject()
        for ((key, count) in value.blockedByState) blocked.put(key, count)
        put("blockedByState", blocked)
        put("lastReconciliationAt", value.lastReconciliationAt ?: JSONObject.NULL)
        put("pushMode", value.pushMode ?: JSONObject.NULL)
        put("pushRegistered", value.pushRegistered ?: JSONObject.NULL)
        put("requestIds", JSArray(value.requestIds))
    }

    fun jobs(page: JobPage): JSObject = js {
        val items = JSArray()
        for (job in page.jobs) items.put(job(job))
        put("jobs", items)
        put("nextCursor", page.nextCursor ?: JSONObject.NULL)
    }

    fun accepted(count: Int, code: NativeErrorCode? = null, ignored: Boolean = false): JSObject = js {
        put("status", if (ignored) "ignored" else "accepted")
        put("accepted", count)
        if (code != null) put("code", code.name)
    }

    fun enrollmentSummary(
        id: String,
        label: String?,
        appVersion: String?,
        created: Long,
        lastUsed: Long?,
        pushRegistered: Boolean,
        backupRestored: Boolean = false,
    ): JSObject = js {
        put("id", id)
        put("label", label ?: JSONObject.NULL)
        put("platform", "android")
        put("appVersion", appVersion ?: JSONObject.NULL)
        put("created", created)
        put("lastUsed", lastUsed ?: JSONObject.NULL)
        put("pushRegistered", pushRegistered)
        put("backupRestored", backupRestored)
        put("current", true)
    }

    fun matching(value: app.openbacky.sync.media.BackupMatchingStatus): JSObject = js {
        put("state",value.state);put("accountId",value.accountId?:JSONObject.NULL)
        put("deviceSessionId",value.deviceSessionId?:JSONObject.NULL);put("origin",value.origin?:JSONObject.NULL)
        put("total",value.total);put("checked",value.checked);put("matched",value.matched);put("reused",value.reused)
        put("metrics",JSONObject(value.metrics))
        put("updatedAt",value.updatedAt);put("completedAt",value.completedAt?:JSONObject.NULL);put("errorCode",value.errorCode?.name?:JSONObject.NULL)
    }

    fun event(status: JSObject): JSObject = js {
        put("kind", "syncStateChanged")
        put("status", status)
    }

    fun query(call: PluginCall): JobQuery {
        val states: List<UploadJobState>? = strings(call.getArray("states"))?.map { UploadJobState.valueOf(it) }
        return JobQuery(
            states = states,
            cursor = call.getString("cursor"),
            limit = call.getInt("limit", 50) ?: 50,
            updatedAfter = call.getLong("updatedAfter")?.coerceAtLeast(0),
        )
    }

    fun mediaTypes(call: PluginCall, fallback: List<MediaKind>): List<MediaKind> {
        val raw: List<String>? = strings(call.getArray("mediaTypes"))
        if (raw == null) return fallback
        val parsed: List<MediaKind> = raw.mapNotNull { value ->
            runCatching { MediaKind.fromWire(value) }.getOrNull()
        }
        require(parsed.isNotEmpty() && parsed.size == raw.size && raw.distinct().size == raw.size) { "Choose at least one valid file type." }
        return parsed
    }

    fun constraints(call: PluginCall, fallback: List<BackupConstraint>): List<BackupConstraint> {
        val raw: List<String>? = strings(call.getArray("constraints"))
        if (raw == null) return fallback
        val parsed: List<BackupConstraint> = raw.mapNotNull { value ->
            runCatching { BackupConstraint.fromWire(value) }.getOrNull()
        }
        require(parsed.size == raw.size) { "Choose valid upload conditions." }
        return parsed
    }

    fun sourceFolders(call: PluginCall, fallback: List<String>?): List<String>? {
        if (!call.data.has("sourceFolders")) return fallback
        if (call.data.isNull("sourceFolders")) return null
        val values = strings(call.getArray("sourceFolders")) ?: throw IllegalArgumentException("Choose local folders.")
        require(values.isNotEmpty() && values.size <= 1000 && values.all { it.isNotBlank() && it.length <= 1024 }) { "Choose local folders." }
        return values.distinct()
    }

    fun destinationPatch(call: PluginCall, current: SyncDestination?): SyncDestination? {
        if (!call.hasOption("destination")) return current
        if (call.data.isNull("destination")) return null
        val raw: JSObject = call.getObject("destination") ?: return null
        return SyncDestination(
            connectorId = raw.getString("connectorId"),
            parentId = raw.getString("parentId"),
        )
    }

    fun jobIds(call: PluginCall): List<String> = strings(call.getArray("ids")).orEmpty()

    /** Picked uploads always carry an explicit destination; (null, null) is managed storage root. An album target excludes a folder. */
    fun pickedDestination(call: PluginCall): SyncDestination {
        val raw: JSObject = call.getObject("destination") ?: JSObject()
        val connectorId: String? = raw.getString("connectorId")?.takeIf { it.isNotEmpty() }
        val parentId: String? = raw.getString("parentId")?.takeIf { it.isNotEmpty() }
        val albumId: String? = raw.getString("albumId")?.takeIf { it.isNotEmpty() }
        val albumShareId: String? = raw.getString("albumShareId")?.takeIf { it.isNotEmpty() }
        for (id in listOfNotNull(connectorId, parentId, albumId, albumShareId)) {
            if (!SAFE_ID.matches(id)) throw ApiException.origin(NativeErrorCode.DESTINATION_UNAVAILABLE)
        }
        val album: Int = listOfNotNull(albumId, albumShareId).size
        val personalCopy = call.data.opt("alsoSaveToMyStorage")
        if ((personalCopy != null && personalCopy !is Boolean) || (personalCopy == true && album != 1) ||
            album > 1 || album == 1 && (connectorId != null || parentId != null)) {
            throw ApiException.origin(NativeErrorCode.DESTINATION_UNAVAILABLE)
        }
        return SyncDestination(connectorId, parentId, albumId, albumShareId)
    }

    fun mimeTypes(call: PluginCall): Array<String>? = strings(call.getArray("mimeTypes"))
        ?.filter { MIME.matches(it) }
        ?.take(20)
        ?.takeIf { it.isNotEmpty() }
        ?.toTypedArray()

    fun pickedUris(data: Intent?): List<Uri> {
        if (data == null) return emptyList()
        val uris: MutableList<Uri> = mutableListOf()
        val clip: ClipData? = data.clipData
        if (clip != null) for (index in 0 until clip.itemCount) clip.getItemAt(index).uri?.let { uris += it }
        data.data?.let { uris += it }
        return uris.distinct()
    }

    fun picked(accepted: Int, skipped: Int, code: NativeErrorCode?, ignored: Boolean = false): JSObject = js {
        put("status", if (ignored) "ignored" else "accepted")
        put("accepted", accepted)
        put("skipped", skipped)
        if (code != null) put("code", code.name)
    }

    private val SAFE_ID: Regex = Regex("^[A-Za-z0-9_-]{1,64}$")
    private val MIME: Regex = Regex("^[a-z0-9.+-]+/[a-z0-9.+*-]+$")

    private fun job(job: UploadJobSummary): JSObject = js {
        put("id", job.id)
        put("name", job.name ?: JSONObject.NULL)
        put("sourceFolder", job.sourceFolder?.let { folder -> js { put("id", folder.id); put("name", folder.name) } } ?: JSONObject.NULL)
        put("state", job.state.name)
        put("updatedAt", job.updatedAt)
        put("mediaKey", job.mediaKey)
        put("source", if (app.openbacky.sync.state.isPickedMediaKey(job.mediaKey)) "picked" else "media")
        put("mime", job.mime ?: JSONObject.NULL)
        put("size", job.size)
        put("confirmedOffset", job.confirmedOffset)
        put("attempts", job.attempts)
        put("nextAttemptAt", job.nextAttemptAt ?: JSONObject.NULL)
        put("errorCode", job.errorCode?.name ?: JSONObject.NULL)
        put("destination", destination(job.destination))
        put("entryId", job.entryId ?: JSONObject.NULL)
    }

    private fun destination(value: SyncDestination?): Any {
        if (value == null) return JSONObject.NULL
        return js {
            put("connectorId", value.connectorId ?: JSONObject.NULL)
            put("parentId", value.parentId ?: JSONObject.NULL)
            value.albumId?.let { put("albumId", it) }
            value.albumShareId?.let { put("albumShareId", it) }
        }
    }

    private fun strings(array: JSArray?): List<String>? {
        if (array == null) return null
        val values: MutableList<String> = mutableListOf()
        for (index in 0 until array.length()) {
            val item: Any? = array.opt(index)
            if (item is String && item.isNotBlank()) values += item
        }
        return values
    }
}

internal fun JSONObject.stringList(key: String): List<String> {
    val raw: JSONArray = optJSONArray(key) ?: return emptyList()
    return (0 until raw.length()).mapNotNull { index ->
        raw.optString(index).takeIf { it.isNotBlank() && it != "null" }
    }
}
