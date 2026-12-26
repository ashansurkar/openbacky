package app.openbacky.plugin

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.Context
import app.openbacky.sync.download.DownloadTracker
import com.getcapacitor.JSArray
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.ActivityResultLauncher
import app.openbacky.sync.media.DeviceMediaSelection
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import app.openbacky.sync.SyncRuntime
import app.openbacky.sync.auth.DeviceCredential
import app.openbacky.sync.media.AndroidMediaPermissionReader
import app.openbacky.sync.media.MediaAccessLevel
import app.openbacky.sync.media.MediaStoreCatalog
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.notify.BackupNotifier
import app.openbacky.sync.push.NativePushCoordinator
import app.openbacky.sync.scheduler.SyncWork
import app.openbacky.sync.state.InvalidTransitionException
import app.openbacky.sync.state.JobQuery
import app.openbacky.sync.state.MediaKind
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncDestination
import app.openbacky.sync.state.SyncSettings
import app.openbacky.sync.state.SyncStoppedException
import app.openbacky.sync.state.UploadJobState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

@CapacitorPlugin(
    name = "NativeSync",
    permissions = [
        Permission(alias = "images", strings = [Manifest.permission.READ_MEDIA_IMAGES]),
        Permission(alias = "videos", strings = [Manifest.permission.READ_MEDIA_VIDEO]),
        Permission(alias = "selected", strings = [Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED]),
        Permission(alias = "storage", strings = [Manifest.permission.READ_EXTERNAL_STORAGE]),
        Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS]),
    ],
)
class NativeSyncPlugin : Plugin() {
    private val pluginScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var startupNotificationPrompted: Boolean = false
    private var actionNotificationPrompted: Boolean = false
    private lateinit var startupPermissionsLauncher: ActivityResultLauncher<Array<String>>
    private val emitHandler: Handler = Handler(Looper.getMainLooper())
    private var emitQueued: Boolean = false
    private lateinit var trashLauncher: ActivityResultLauncher<IntentSenderRequest>
    private var trashCall: PluginCall? = null
    private var trashCount = 0

    private fun registerTrashLauncher() {
        trashLauncher = bridge.registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
            val call = trashCall
            trashCall = null
            call?.resolve(NativeSyncJson.accepted(if (result.resultCode == Activity.RESULT_OK) trashCount else 0,
                ignored = result.resultCode != Activity.RESULT_OK))
            trashCount = 0
            emitSoon()
        }
    }

    private fun mediaSelection(call: PluginCall): List<DeviceMediaSelection> {
        val raw = call.getArray("items") ?: throw IllegalArgumentException("Select device files.")
        require(raw.length() in 1..100) { "Select 1–100 files." }
        return (0 until raw.length()).map { index ->
            val item = raw.getJSONObject(index)
            val id = item.getString("id"); val revision = item.getString("revision")
            require(id.length <= 1024 && revision.length <= 4096) { "Invalid device file." }
            DeviceMediaSelection(id, revision)
        }
    }

    private val devicePages = app.openbacky.sync.media.DeviceMediaPages()

    @PluginMethod
    fun listDeviceMedia(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val ids = call.getArray("ids")?.let { raw -> require(raw.length() <= 100); (0 until raw.length()).map { raw.getString(it) }.toSet() }
        val folder = call.getString("folder")
        val search = call.getString("search").orEmpty().take(200)
        val snapshot = runtime.repository.snapshot()
        val access = permissions.current()
        val limit = (call.getInt("limit", 50) ?: 50).coerceIn(1, 100)
        val page = if (ids == null) devicePages.page("${snapshot.origin}|${snapshot.deviceSessionId}", access,
            folder, search, call.getString("cursor"), limit,
            sort = app.openbacky.sync.media.DeviceMediaPages.Sort.fromWire(call.getString("sort")),
            range = app.openbacky.sync.media.DeviceMediaPages.TakenRange(
                call.data.opt("takenFromMs")?.let { call.data.getLong("takenFromMs") },
                call.data.opt("takenUntilMs")?.let { call.data.getLong("takenUntilMs") })) { runtime.deviceLibrary.items() }
        else {
            val all = runtime.deviceLibrary.items(ids).filter { (folder.isNullOrEmpty() || it.media.folderKey() == folder) &&
                (search.isEmpty() || it.media.displayName.orEmpty().contains(search,ignoreCase=true)) }
            app.openbacky.sync.media.DeviceMediaPages.Page(all.take(limit),all.size,all.size,
                app.openbacky.sync.media.DocumentMediaCatalog.digest(all.joinToString("\n") { it.revision + ":" + it.media.dateTaken }),null)
        }
        val visible = page.items
        val cache = runtime.deviceLibrary.cachedStatuses(visible, call.getString("cacheAccountId"))
        NativeSyncJson.js {
            put("items", JSArray(visible.map { item -> NativeSyncJson.js {
                val media = item.media
                put("id", media.mediaKey()); put("revision", item.revision)
                put("name", media.displayName ?: "Photo or video")
                put("kind", media.kind.wire); put("size", media.size); put("addedAt", media.dateAdded)
                put("takenAt", media.dateTaken ?: JSONObject.NULL)
                put("modifiedAt", media.dateModified); put("mime", media.mime); put("folderId", media.folderKey()); put("folderPath", media.folderPath())
                cache[media.mediaKey()]?.let { hint -> put("cachedStatus", NativeSyncJson.js {
                    put("state", hint.state); put("entryId", hint.entryId ?: JSONObject.NULL); put("checkedAt", hint.checkedAt)
                }) }
                put("backups", JSArray(item.backups.map { job -> NativeSyncJson.js {
                    put("jobId", job.id); put("state", job.state.name); put("entryId", job.entryId ?: JSONObject.NULL)
                    put("destination", NativeSyncJson.js { put("connectorId", job.destination?.connectorId ?: JSONObject.NULL); put("parentId", job.destination?.parentId ?: JSONObject.NULL) })
                } }))
            } }))
            put("total", page.total)
            if (ids == null) put("deviceTotal", page.deviceTotal)
            put("snapshot", page.snapshot)
            put("nextCursor", page.next ?: JSONObject.NULL)
            put("limitedAccess", permissions.current().level != app.openbacky.sync.media.MediaAccessLevel.FULL)
            put("deviceSessionId", snapshot.deviceSessionId ?: JSONObject.NULL)
            put("origin", snapshot.origin ?: JSONObject.NULL)
        }
    }

    @PluginMethod
    fun cacheDeviceMediaStatus(call: PluginCall) = launch(call, emit = false) {
        val raw = requireNotNull(call.getArray("items")) { "Select files to cache." }
        val selections = mediaSelection(call)
        val hints = selections.mapIndexed { index, selection ->
            val value = raw.getJSONObject(index)
            app.openbacky.sync.media.DeviceLibrary.StatusHint(selection, value.getString("state"), value.optString("entryId").takeIf { !value.isNull("entryId") && it.isNotBlank() })
        }
        runtime.deviceLibrary.cacheStatuses(requireNotNull(call.getString("accountId")), requireNotNull(call.getString("origin")),
            requireNotNull(call.getString("deviceSessionId")), hints)
        NativeSyncJson.accepted(hints.size)
    }

    @PluginMethod
    fun deviceThumbnail(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val media = runtime.deviceLibrary.resolve(mediaSelection(call)).single()
        val uri = Uri.parse(media.uri)
        val edge = (call.getInt("size", 512) ?: 512).coerceIn(256, 1024)
        val bitmap = if (Build.VERSION.SDK_INT >= 29) context.contentResolver.loadThumbnail(uri, android.util.Size(edge, edge), null)
        else if (media.kind == MediaKind.IMAGE) legacyPhotoThumbnail(context.contentResolver, uri, edge) else null
        val data = bitmap?.let { source ->
            val longest = maxOf(source.width, source.height)
            val image = if (longest > edge) android.graphics.Bitmap.createScaledBitmap(source,
                (source.width.toLong() * edge / longest).toInt().coerceAtLeast(1),
                (source.height.toLong() * edge / longest).toInt().coerceAtLeast(1), true) else source
            if (image !== source) source.recycle()
            val output = java.io.ByteArrayOutputStream()
            image.compress(android.graphics.Bitmap.CompressFormat.JPEG, 88, output)
            image.recycle()
            "data:image/jpeg;base64," + android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP)
        }
        NativeSyncJson.js { put("data", data ?: JSONObject.NULL) }
    }

    @PluginMethod
    fun prepareDevicePhoto(call: PluginCall) {
        activity.runOnUiThread {
            val ticket = runCatching { (activity as? PhonePhotoHost)?.prepareDevicePhoto(mediaSelection(call).single()) }.getOrNull()
            call.resolve(NativeSyncJson.js { put("ticket", ticket ?: JSONObject.NULL) })
        }
    }

    @PluginMethod
    fun prepareDeviceVideo(call: PluginCall) {
        // Start selections in bridge order, even if MediaStore finishes them in a different order.
        pluginScope.launch {
            val ticket = try {
                val selection = if (call.data.has("items")) mediaSelection(call).single() else null
                (activity as? PhoneVideoHost)?.phoneVideos?.prepare(selection, call.getString("path"))
            } catch (cancel: kotlinx.coroutines.CancellationException) { throw cancel } catch (_: Exception) { null }
            call.resolve(NativeSyncJson.js { put("ticket", ticket ?: JSONObject.NULL) })
        }
    }

    @PluginMethod
    fun releaseDeviceVideo(call: PluginCall) {
        activity.runOnUiThread {
            call.getString("ticket")?.let { (activity as? PhoneVideoHost)?.phoneVideos?.release(it) }
            call.resolve()
        }
    }

    @PluginMethod
    fun openDeviceMedia(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val media = runtime.deviceLibrary.resolve(mediaSelection(call)).single()
        withContext(Dispatchers.Main) {
            activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(media.uri), media.mime ?: "image/*")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        }
        NativeSyncJson.accepted(1)
    }

    @PluginMethod
    fun uploadDeviceMedia(call: PluginCall) = launch(call, readOnly = true) {
        val result = runtime.deviceLibrary.enqueue(mediaSelection(call), NativeSyncJson.pickedDestination(call),
            call.getBoolean("preserveFolders", true) ?: true, call.getBoolean("createAlbums", false) ?: false,
            call.getString("deviceSessionId").orEmpty())
        NativeSyncJson.js { put("jobs", JSArray(result.jobs.map { job -> NativeSyncJson.js { put("id", job.id); put("state", job.state.name) } })); put("skipped", result.skipped) }
    }

    @PluginMethod
    fun verifyDeviceCopy(call: PluginCall) = launch(call, emit = true, readOnly = true) {
        val entryId = call.getString("entryId").orEmpty()
        require(entryId.matches(Regex("^[a-f0-9-]{36}$"))) { "Choose an OpenBacky file." }
        val session = call.getString("deviceSessionId").orEmpty()
        require(session.isNotBlank() && runtime.repository.loadCredential()?.deviceSessionId == session) { "Device connection changed." }
        val raw = call.getArray("digests") ?: throw IllegalArgumentException("Compare this copy first.")
        require(raw.length() <= 4096)
        val digests = (0 until raw.length()).map { raw.getString(it) }
        val verified = runtime.deviceLibrary.verifyCopy(mediaSelection(call).single(), entryId, NativeSyncJson.pickedDestination(call),
            session, digests) { uri -> context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IllegalArgumentException("Device file is no longer accessible.") }
        NativeSyncJson.js { put("verified", verified) }
    }

    @PluginMethod
    fun trashDeviceMedia(call: PluginCall) = launchTrash(call, false)

    @PluginMethod
    fun cleanupDeviceMedia(call: PluginCall) = launchTrash(call, true)

    private fun launchTrash(call: PluginCall, cleanup: Boolean) {
        if (Build.VERSION.SDK_INT < 30) { call.reject("Device trash requires Android 11 or later."); return }
        if (trashCall != null) { call.reject("Finish the current trash confirmation first."); return }
        trashCall = call
        pluginScope.launch {
            try {
                val media = withContext(Dispatchers.IO) {
                    if (cleanup) app.openbacky.sync.media.DeviceCleanup(runtime).resolve(mediaSelection(call),
                        call.getString("deviceSessionId").orEmpty(), call.getInt("retentionMonths", 0) ?: 0)
                    else runtime.deviceLibrary.resolve(mediaSelection(call))
                }
                val request = MediaStore.createTrashRequest(context.contentResolver, media.map { Uri.parse(it.uri) }, true)
                trashCount = media.size
                trashLauncher.launch(IntentSenderRequest.Builder(request.intentSender).build())
            } catch (error: Exception) { trashCall = null; trashCount = 0; call.reject(error.message ?: "Could not move files to device trash.") }
        }
    }

    private fun cleanupSettingsJs(value: app.openbacky.sync.media.DeviceCleanup.Settings) = NativeSyncJson.js {
        put("retentionMonths", value.retentionMonths); put("reminders", value.reminders)
    }

    @PluginMethod
    fun getDeviceCleanupSettings(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val cleanup = app.openbacky.sync.media.DeviceCleanup(runtime)
        cleanup.schedule()
        cleanupSettingsJs(cleanup.settings())
    }

    @PluginMethod
    fun updateDeviceCleanupSettings(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val cleanup = app.openbacky.sync.media.DeviceCleanup(runtime)
        val value = cleanup.update(call.getInt("retentionMonths", 0) ?: 0, call.getBoolean("reminders", true) ?: true)
        cleanup.schedule()
        cleanupSettingsJs(value)
    }

    @PluginMethod
    fun snoozeDeviceCleanup(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        app.openbacky.sync.media.DeviceCleanup(runtime).snooze()
        NativeSyncJson.accepted(1)
    }

    private val runtime: SyncRuntime get() = SyncRuntime.get(context)
    private val push: NativePushCoordinator get() = NativePushCoordinator.get(context)
    private val permissions: AndroidMediaPermissionReader get() = AndroidMediaPermissionReader(context)

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        call.resolve(NativeSyncJson.capabilities(isDebuggable(), push.capability()))
    }

    @PluginMethod
    fun viewerNetwork(call: PluginCall) {
        val manager = context.getSystemService(android.net.ConnectivityManager::class.java)
        val caps = manager.getNetworkCapabilities(manager.activeNetwork)
        val unmetered = caps != null && !manager.isActiveNetworkMetered &&
            !caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) &&
            (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) || caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_ETHERNET)) &&
            manager.restrictBackgroundStatus != android.net.ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
        call.resolve(com.getcapacitor.JSObject().put("unmetered", unmetered))
    }

    @PluginMethod
    fun getPermissionState(call: PluginCall) {
        call.resolve(permissionJs())
    }

    @PluginMethod
    fun requestMediaAccess(call: PluginCall) {
        val images: Boolean = call.getBoolean("images", true) ?: true
        val videos: Boolean = call.getBoolean("videos", true) ?: true
        val aliases: Array<String> = mediaAliases(images, videos)
        if (aliases.isEmpty()) {
            call.resolve(permissionJs())
            requestMatching()
            return
        }
        requestPermissionForAliases(aliases, call, "onMediaPermission")
    }

    @PermissionCallback
    fun onMediaPermission(call: PluginCall) {
        call.resolve(permissionJs())
        requestMatching()
        emitSoon()
    }

    @PluginMethod
    fun openMediaAccessSettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        try {
            startActivityForResult(call, intent, "onMediaAccessSettings")
        } catch (_: Exception) {
            call.reject("Could not open Android app settings.")
        }
    }

    @ActivityCallback
    private fun onMediaAccessSettings(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        call.resolve(permissionJs())
        requestMatching()
        emitSoon()
    }

    @PluginMethod
    fun getSettings(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        NativeSyncJson.settings(runtime.repository.snapshot().settings)
    }

    @PluginMethod
    fun listMediaFolders(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val access = permissions.current()
        val media = runtime.catalog.query(access, MediaKind.entries.toSet())
            .filter { it.observedState == app.openbacky.sync.state.MediaObservedState.ACCESSIBLE }
        val uploaded = if (call.getObject("destination") != null) runtime.deviceLibrary.folderUploads(
            NativeSyncJson.pickedDestination(call), call.getString("deviceSessionId").orEmpty())
        else call.getString("cacheAccountId")?.let { account ->
            runtime.deviceLibrary.cachedFolderUploads(media, account, call.getString("deviceSessionId").orEmpty())
        }
        val matched=call.getString("matchAccountId")?.let { account ->
            val state=runtime.backupMatching.status()
            if(state.accountId==account&&state.deviceSessionId==call.getString("deviceSessionId")&&state.state!="unavailable"&&state.state!="unsupported")
                runtime.deviceLibrary.matchedFolderUploads(account,call.getString("deviceSessionId").orEmpty()) else emptyMap()
        }
        val folders = media.groupBy { it.folderKey() }.map { (id, items) ->
            NativeSyncJson.js {
                put("id", id); put("name", items.first().bucket ?: items.first().folderPath().substringAfterLast('/'))
                put("path", items.first().folderPath())
                put("images", items.count { it.kind == MediaKind.IMAGE }); put("videos", items.count { it.kind == MediaKind.VIDEO })
                if (items.any { it.kind == MediaKind.DOCUMENT }) put("documents", items.count { it.kind == MediaKind.DOCUMENT })
                if(matched!=null){
                    val count=matched[id]
                    if(count!=null||items.none { it.kind!=MediaKind.DOCUMENT })put("uploaded",NativeSyncJson.js {
                        put("images",count?.images?:0);put("videos",count?.videos?:0);put("documents",uploaded?.get(id)?.documents?:0)
                    })
                }else uploaded?.let { counts ->
                    val count = counts[id]
                    put("uploaded", NativeSyncJson.js { put("images", count?.images ?: 0); put("videos", count?.videos ?: 0); put("documents", count?.documents ?: 0) })
                }
            }
        }.toMutableList()
        for (root in runtime.catalog.documents.roots()) {
            val id = root.volume + ":" + root.name
            if (folders.none { it.getString("id") == id }) folders += NativeSyncJson.js {
                put("id", id); put("name", root.name); put("path", root.name); put("images", 0); put("videos", 0); put("documents", 0)
            }
        }
        NativeSyncJson.js { put("folders", JSArray(folders.sortedBy { it.getString("name").orEmpty().lowercase() })); put("limitedAccess", access.level != app.openbacky.sync.media.MediaAccessLevel.FULL) }
    }

    @PluginMethod
    fun checkDeviceBackups(call:PluginCall)=launch(call,emit=false,readOnly=true){
        require(runtime.repository.snapshot().deviceSessionId==call.getString("deviceSessionId")){"Device connection changed. Refresh backup."}
        runtime.backupMatching.request(force=true,userInitiated=true)
        NativeSyncJson.accepted(1)
    }

    @PluginMethod
    fun chooseDocumentFolder(call: PluginCall) {
        startActivityForResult(call, Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), "onDocumentFolder")
    }

    @ActivityCallback
    private fun onDocumentFolder(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null || !android.provider.DocumentsContract.isTreeUri(uri)) {
            call.resolve(NativeSyncJson.accepted(0, ignored = true)); return
        }
        try {
            context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            call.resolve(NativeSyncJson.accepted(1)); emitSoon();requestMatching()
        } catch (_: SecurityException) { call.reject("Choose a folder that allows persistent read access.", NativeErrorCode.PERMISSION_REQUIRED.name) }
    }

    @PluginMethod
    fun previewFolderUpload(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val preview = runtime.deviceLibrary.previewFolder(call.getString("folderId").orEmpty(), NativeSyncJson.mediaTypes(call, emptyList()).toSet())
        NativeSyncJson.js { put("count", preview.count); put("size", preview.size); put("revision", preview.revision) }
    }

    @PluginMethod
    fun uploadFolder(call: PluginCall) {
        if (promptBeforeNotificationAction(call, "continueUploadFolder")) return
        launch(call) {
            val result = runtime.deviceLibrary.enqueueFolder(call.getString("folderId").orEmpty(),
                NativeSyncJson.mediaTypes(call, emptyList()).toSet(), call.getString("revision").orEmpty(),
                NativeSyncJson.pickedDestination(call), call.getBoolean("preserveFolders", true) ?: true,
                call.getBoolean("createAlbums", false) ?: false, call.getString("deviceSessionId").orEmpty())
            val accepted = result.jobs.count { it.state != UploadJobState.COMPLETE }
            NativeSyncJson.accepted(accepted, if (runtime.repository.getSettings().paused && accepted > 0) NativeErrorCode.SYNC_PAUSED else null)
        }
    }

    @PermissionCallback
    fun continueUploadFolder(call: PluginCall) { uploadFolder(call) }

    @PluginMethod
    fun updateSettings(call: PluginCall) = launch(call) {
        val current: SyncSettings = runtime.repository.getSettings()
        val next: SyncSettings = current.copy(
            enabled = call.getBoolean("enabled") ?: current.enabled,
            paused = call.getBoolean("paused") ?: current.paused,
            mediaTypes = NativeSyncJson.mediaTypes(call, current.mediaTypes),
            destination = NativeSyncJson.destinationPatch(call, current.destination),
            constraints = NativeSyncJson.constraints(call, current.constraints),
            sourceFolders = NativeSyncJson.sourceFolders(call, current.sourceFolders),
            preserveFolders = call.getBoolean("preserveFolders") ?: current.preserveFolders,
            createAlbums = call.getBoolean("createAlbums") ?: current.createAlbums,
        )
        val saved: SyncSettings = runtime.repository.updateSettings(next, scheduleScan = call.getBoolean("scanAfterSave",true) ?: true)
        if(saved.constraints!=current.constraints)runtime.backupMatching.request(force=true)
        if (!saved.enabled || saved.paused) runtime.scheduler.cancelAll()
        if (!saved.paused) schedulePickedIfWaiting()
        if (saved.destination != null) retryBlocked(UploadJobState.NEEDS_DESTINATION)
        NativeSyncJson.settings(saved)
    }

    @PluginMethod
    fun getStatus(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        statusJs()
    }

    @PluginMethod
    fun listDownloads(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val owner = runtime.repository.loadCredential()?.let { "${it.origin}|${it.deviceSessionId}" }
        val items = JSArray()
        for (download in DownloadTracker(context).list(owner)) items.put(NativeSyncJson.js {
            put("id", download.id); put("name", download.name); put("state", download.state)
            put("received", download.received); put("total", download.total); put("createdAt", download.createdAt)
        })
        NativeSyncJson.js { put("downloads", items) }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) = launch(call) {
        val owner = runtime.repository.loadCredential()?.let { "${it.origin}|${it.deviceSessionId}" }
        val cancelled = DownloadTracker(context).cancel(call.getString("id") ?: "", owner)
        NativeSyncJson.accepted(if (cancelled) 1 else 0, ignored = !cancelled)
    }

    @PluginMethod
    fun openDownload(call: PluginCall) = launch(call, emit = false) {
        val owner = runtime.repository.loadCredential()?.let { "${it.origin}|${it.deviceSessionId}" }
        val intent = DownloadTracker(context).openIntent(call.getString("id") ?: "", owner)
        if (intent != null) withContext(Dispatchers.Main) {
            try { context.startActivity(intent) } catch (_: android.content.ActivityNotFoundException) {
                throw IllegalArgumentException("No app can open this file. Open it from Downloads.")
            }
        }
        NativeSyncJson.accepted(if (intent != null) 1 else 0, ignored = intent == null)
    }

    @PluginMethod
    fun listJobs(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        NativeSyncJson.jobs(runtime.repository.listJobs(NativeSyncJson.query(call)))
    }

    @PluginMethod
    fun scanNow(call: PluginCall) {
        if (promptBeforeNotificationAction(call, "continueScanNow")) return
        launch(call) { scanNowWork() }
    }

    @PermissionCallback
    fun continueScanNow(call: PluginCall) { scanNow(call) }

    private suspend fun scanNowWork(): com.getcapacitor.JSObject {
        val enrolled: Boolean = runtime.repository.loadCredential() != null && runtime.repository.getProfile() != null
        if (!enrolled) return NativeSyncJson.accepted(0, NativeErrorCode.DEVICE_AUTH_REQUIRED, ignored = true)
        val settings: SyncSettings = runtime.repository.getSettings()
        if (settings.paused) return NativeSyncJson.accepted(0, NativeErrorCode.SYNC_PAUSED, ignored = true)
        if (!settings.enabled) return NativeSyncJson.accepted(0, ignored = true)
        // Reconcile inline for the returned count; enqueued jobs already schedule transfer work.
        val run = runtime.reconciler.reconcile("scanNow")
        return NativeSyncJson.accepted(run.queued)
    }

    @PluginMethod
    fun enqueueExisting(call: PluginCall) {
        if (promptBeforeNotificationAction(call, "continueEnqueueExisting")) return
        launch(call) { enqueueExistingWork(call) }
    }

    @PermissionCallback
    fun continueEnqueueExisting(call: PluginCall) { enqueueExisting(call) }

    private suspend fun enqueueExistingWork(call: PluginCall): com.getcapacitor.JSObject {
        val enrolled: Boolean = runtime.repository.loadCredential() != null && runtime.repository.getProfile() != null
        if (!enrolled) return NativeSyncJson.accepted(0, NativeErrorCode.DEVICE_AUTH_REQUIRED, ignored = true)
        val settings: SyncSettings = runtime.repository.getSettings()
        if (settings.paused) return NativeSyncJson.accepted(0, NativeErrorCode.SYNC_PAUSED, ignored = true)
        if (!settings.enabled) return NativeSyncJson.accepted(0, ignored = true)
        val images: Boolean = call.getBoolean("images", true) ?: true
        val videos: Boolean = call.getBoolean("videos", true) ?: true
        val types = settings.mediaTypes.filter {
            (it == MediaKind.IMAGE && images) ||
                (it == MediaKind.VIDEO && videos) || (it == MediaKind.DOCUMENT && call.getBoolean("documents", false) == true)
        }.ifEmpty { settings.mediaTypes }
        val queued = runtime.reconciler.reconcile("enqueueExisting", includeExisting = true, mediaTypes = types.toSet()).queued
        return NativeSyncJson.accepted(queued)
    }

    @PluginMethod
    fun pickUploads(call: PluginCall) {
        pluginScope.launch {
            val enrolled: Boolean = withContext(Dispatchers.IO) {
                runCatching { runtime.repository.loadCredential() != null && runtime.repository.getProfile() != null }
                    .getOrDefault(false)
            }
            if (!enrolled) {
                call.resolve(NativeSyncJson.picked(0, 0, NativeErrorCode.DEVICE_AUTH_REQUIRED, ignored = true))
                return@launch
            }
            val destination: SyncDestination = try {
                NativeSyncJson.pickedDestination(call)
            } catch (error: ApiException) {
                call.reject(error.message ?: "destination", error.code?.name)
                return@launch
            }
            if (promptBeforeNotificationAction(call, "continuePickUploads")) return@launch
            val intent = if (call.getString("picker") == "photos") ActivityResultContracts.PickMultipleVisualMedia(100)
                .createIntent(context, PickVisualMediaRequest.Builder().setMediaType(ActivityResultContracts.PickVisualMedia.ImageAndVideo).build())
            else Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            (NativeSyncJson.mimeTypes(call) ?: if (destination.album) arrayOf("image/*", "video/*") else null)
                ?.let { intent.putExtra(Intent.EXTRA_MIME_TYPES, it) }
            if (call.getString("picker") == "photos" && Build.VERSION.SDK_INT >= 35 && intent.action == MediaStore.ACTION_PICK_IMAGES) {
                intent.putExtra(MediaStore.EXTRA_PICK_IMAGES_LAUNCH_TAB, MediaStore.PICK_IMAGES_TAB_ALBUMS)
            }
            startActivityForResult(call, intent, "onPickedUploads")
        }
    }

    @PermissionCallback
    fun continuePickUploads(call: PluginCall) { pickUploads(call) }

    @ActivityCallback
    private fun onPickedUploads(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uris: List<Uri> = if (result.resultCode == Activity.RESULT_OK) NativeSyncJson.pickedUris(result.data) else emptyList()
        if (uris.isEmpty()) {
            call.resolve(NativeSyncJson.picked(0, 0, null, ignored = true))
            return
        }
        launch(call) {
            val destination: SyncDestination = NativeSyncJson.pickedDestination(call)
            val queued = runtime.pickedUploads.enqueue(uris, destination, alsoSaveToMyStorage = call.getBoolean("alsoSaveToMyStorage") == true)
            val paused: Boolean = runtime.repository.getSettings().paused
            NativeSyncJson.picked(queued.accepted, queued.skipped, if (paused && queued.accepted > 0) NativeErrorCode.SYNC_PAUSED else null)
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) = launch(call) {
        val settings: SyncSettings = runtime.repository.getSettings()
        runtime.repository.updateSettings(settings.copy(paused = true))
        runtime.scheduler.cancelAll()
        val notifier = BackupNotifier(context)
        notifier.notifyProgress(notifier.progress(runtime.repository))
        NativeSyncJson.accepted(1)
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        if (promptBeforeNotificationAction(call, "continueResume")) return
        launch(call) { resumeWork() }
    }

    @PermissionCallback
    fun continueResume(call: PluginCall) { resume(call) }

    private suspend fun resumeWork(): com.getcapacitor.JSObject {
        val settings: SyncSettings = runtime.repository.getSettings()
        runtime.repository.updateSettings(settings.copy(paused = false))
        if (settings.enabled) runtime.scheduler.scheduleScan(0)
        schedulePickedIfWaiting()
        BackupNotifier(context).dismissPaused()
        return NativeSyncJson.accepted(1)
    }

    @PluginMethod
    fun retryJobs(call: PluginCall) {
        if (promptBeforeNotificationAction(call, "continueRetryJobs")) return
        launch(call) { retryJobsWork(call) }
    }

    @PermissionCallback
    fun continueRetryJobs(call: PluginCall) { retryJobs(call) }

    private suspend fun retryJobsWork(call: PluginCall): com.getcapacitor.JSObject {
        val allFailed: Boolean = call.getBoolean("allFailed", false) ?: false
        val ids: List<String> = NativeSyncJson.jobIds(call)
        val accepted: Int = if (allFailed) {
            retryStates(listOf(UploadJobState.FAILED_RETRYABLE, UploadJobState.FAILED_PERMANENT))
        } else {
            retryIds(ids, UploadJobState.QUEUED)
        }
        return NativeSyncJson.accepted(accepted)
    }

    @PluginMethod
    fun cancelJobs(call: PluginCall) = launch(call) {
        val allFailed: Boolean = call.getBoolean("allFailed", false) ?: false
        val allUnfinished: Boolean = call.getBoolean("allUnfinished", false) ?: false
        val ids: List<String> = NativeSyncJson.jobIds(call)
        val accepted: Int = if (allUnfinished) {
            cancelStates(UploadJobState.entries.filter { it != UploadJobState.COMPLETE && it != UploadJobState.CANCELLED })
        } else if (allFailed) {
            cancelStates(listOf(UploadJobState.FAILED_RETRYABLE, UploadJobState.FAILED_PERMANENT))
        } else {
            cancelIds(ids)
        }
        NativeSyncJson.accepted(accepted)
    }

    @PluginMethod
    fun completeEnrollment(call: PluginCall) = launch(call) {
        val id: String = call.getString("id").orEmpty()
        val token: String = call.getString("token").orEmpty()
        val origin: String = call.getString("origin").orEmpty()
        if (id.isBlank() || token.isBlank() || origin.isBlank()) {
            throw ApiException.origin(NativeErrorCode.DEVICE_ENROLLMENT_INVALID)
        }
        runtime.originPolicy.requireMatches(origin)
        runtime.repository.getProfile() // Reject retained foreign-origin state before activation.
        val appVersion: String = appVersion()
        val client = DeviceApiClient(origin, token, runtime.cleartextAllowed, cleartextOrigin = runtime.cleartextOrigin)
        val response = client.json(
            method = "POST",
            path = "/api/device-sessions/$id/activate",
            body = JSONObject()
                .put("token", token)
                .put("platform", "android")
                .put("appVersion", appVersion)
                .toString(),
        )
        if (!response.ok) throw ApiException.from(response.status, response.body)
        val session: JSONObject = JSONObject(response.body).getJSONObject("deviceSession")
        val secret: String = session.getString("secret")
        val sessionId: String = session.getString("id")
        val sessionOrigin: String = session.getString("origin")
        runtime.originPolicy.requireMatches(sessionOrigin)
        val created: Long = session.optLong("created", runtime.clock.nowMillis())
        val label: String? = session.optString("label").takeIf { it.isNotBlank() && it != "null" }
        val scopes: List<String> = session.stringList("scopes")
        runtime.repository.enroll(
            DeviceCredential(
                deviceSessionId = sessionId,
                origin = sessionOrigin,
                secret = secret,
                scopes = scopes,
                createdAt = created,
                label = label,
            ),
        )
        // The account the server named at activation. Kept Auto Backup choices come back only for it, on the same
        // server; the Device backup screen's own connect passes restoreBackup=false because it saves fresh choices.
        val accountId: String? = session.optString("accountId").takeIf { it.isNotBlank() && it != "null" }
        runCatching { runtime.backupResume.enrolled(sessionId, sessionOrigin, accountId) }
        val restored = runCatching { runtime.backupResume.restore(sessionOrigin, accountId, call.getBoolean("restoreBackup") != false) }.getOrDefault(false)
        runtime.backupMatching.request(force=true,userInitiated=true)
        // Notification transport must not delay a successfully activated device.
        pluginScope.launch(Dispatchers.IO) { registerCollaborationIfAllowed() }
        NativeSyncJson.enrollmentSummary(
            id = sessionId,
            label = label,
            appVersion = appVersion,
            created = created,
            lastUsed = created,
            pushRegistered = push.isCollaborationPushRegistered(),
            backupRestored = restored,
        )
    }

    @PluginMethod
    fun enableCollaborationPush(call: PluginCall) {
        val required: String? = push.requiredPermission()
        if (required != null && ContextCompat.checkSelfPermission(context, required) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAliases(arrayOf("notifications"), call, "onNotificationPermission")
            return
        }
        launch(call) { NativeSyncJson.pushRegistration(push.enableCollaborationPush()) }
    }

    @PermissionCallback
    fun onNotificationPermission(call: PluginCall) {
        launch(call) { NativeSyncJson.pushRegistration(push.enableCollaborationPush()) }
    }

    @PluginMethod
    fun disableCollaborationPush(call: PluginCall) = launch(call) {
        val result = NativeSyncJson.pushRegistration(push.disableCollaborationPush())
        push.markCollaborationDeclined()
        result
    }

    @PluginMethod
    fun exportDiagnostics(call: PluginCall) = launch(call, emit = false, readOnly = true) {
        val capability = push.capability()
        NativeSyncJson.diagnostics(
            runtime.repository.diagnostics(
                pushMode = capability.mode.wire,
                pushRegistered = push.isCollaborationPushRegistered(),
            ),
        )
    }

    @PluginMethod
    fun signOut(call: PluginCall) = launch(call) {
        app.openbacky.sync.server.NativeSignOut.run(context, call.getBoolean("keepBackup") == true)
        NativeSyncJson.accepted(1)
    }

    override fun load() {
        registerTrashLauncher()
        startupPermissionsLauncher = bridge.registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            requestMatching()
            emitSoon()
            pluginScope.launch(Dispatchers.IO) { registerCollaborationIfAllowed() }
        }
        push.attachScheduler(runtime.scheduler)
        pluginScope.launch(Dispatchers.IO) {
            recoverWork()
            runCatching { app.openbacky.sync.media.DeviceCleanup(runtime).apply { schedule(); refreshReminder() } }
        }
    }

    override fun handleOnResume() {
        pluginScope.launch(Dispatchers.IO) {
            recoverWork()
            runCatching { app.openbacky.sync.media.DeviceCleanup(runtime).apply { schedule(); refreshReminder() } }
        }
        emitSoon()
        promptPermissionsOnStartup()
        pluginScope.launch(Dispatchers.IO) { registerCollaborationIfAllowed() }
    }

    override fun handleOnDestroy() {
        emitHandler.removeCallbacksAndMessages(null)
        pluginScope.cancel()
    }

    private fun notificationsGranted(): Boolean {
        val required: String = push.requiredPermission() ?: return true
        return ContextCompat.checkSelfPermission(context, required) == PackageManager.PERMISSION_GRANTED
    }

    private fun promptPermissionsOnStartup() {
        val preferences = context.getSharedPreferences("startup_permissions", Context.MODE_PRIVATE)
        val firstMediaCheck = !preferences.getBoolean("media_checked", false)
        val requested = buildList {
            if (!startupNotificationPrompted && !notificationsGranted()) {
                push.requiredPermission()?.let { add(it) }
                startupNotificationPrompted = true
            }
            if (firstMediaCheck && permissions.current().level == MediaAccessLevel.NONE) {
                if (Build.VERSION.SDK_INT >= 33) {
                    add(Manifest.permission.READ_MEDIA_IMAGES)
                    add(Manifest.permission.READ_MEDIA_VIDEO)
                    if (Build.VERSION.SDK_INT >= 34) add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
                } else {
                    add(Manifest.permission.READ_EXTERNAL_STORAGE)
                }
            }
        }
        if (firstMediaCheck) preferences.edit().putBoolean("media_checked", true).apply()
        if (requested.isNotEmpty()) startupPermissionsLauncher.launch(requested.toTypedArray())
    }

    private suspend fun registerCollaborationIfAllowed(): Boolean = try {
        push.registerCollaborationIfAllowed()
    } catch (error: kotlinx.coroutines.CancellationException) {
        throw error
    } catch (_: Exception) {
        false // Enrollment remains successful; resume retries notification registration.
    }

    private fun promptBeforeNotificationAction(call: PluginCall, callback: String): Boolean {
        if (notificationsGranted() || actionNotificationPrompted) return false
        actionNotificationPrompted = true
        requestPermissionForAliases(arrayOf("notifications"), call, callback)
        return true
    }

    private fun launch(call: PluginCall, emit: Boolean = true, readOnly: Boolean = false, block: suspend () -> com.getcapacitor.JSObject) {
        pluginScope.launch {
            try {
                val result = withContext(Dispatchers.IO) { block() }
                call.resolve(result)
                if (emit) emitSoon()
            } catch (error: kotlinx.coroutines.CancellationException) {
                throw error
            } catch (error: SyncStoppedException) {
                if (readOnly) call.reject(error.code.name, error.code.name)
                else call.resolve(NativeSyncJson.accepted(0, error.code, ignored = true))
            } catch (error: ApiException) {
                call.reject(error.message ?: error.code?.name ?: "failed", error.code?.name)
            } catch (error: Exception) {
                call.reject(error.message ?: "failed")
            }
        }
    }

    private fun emitSoon() {
        if (emitQueued) return
        emitQueued = true
        emitHandler.postDelayed({
            emitQueued = false
            pluginScope.launch {
                val payload = withContext(Dispatchers.IO) { NativeSyncJson.event(statusJs()) }
                notifyListeners("syncStateChanged", payload)
            }
        }, 250)
    }

    private suspend fun recoverWork() {
        runCatching { runtime.recoverScheduledWork(BackupNotifier(context)) }
        runtime.backupMatching.request()
    }

    private fun requestMatching(){pluginScope.launch(Dispatchers.IO){runCatching { runtime.backupMatching.request(force=true,userInitiated=true) }}}

    private suspend fun statusJs(): com.getcapacitor.JSObject {
        val snapshot = runtime.repository.snapshot()
        return NativeSyncJson.status(snapshot, permissionJs()).apply {
            put("matching",NativeSyncJson.matching(runtime.backupMatching.status()))
            if (!snapshot.stopped) {
                put("backupCounts", NativeSyncJson.counts(runtime.repository.counts(backupOnly = true)))
                put("uploadProgress", NativeSyncJson.uploadProgress(app.openbacky.sync.notify.UploadBatchProgress.read(context, runtime.repository)))
            }
        }
    }

    private fun permissionJs() = NativeSyncJson.permission(permissions.current(), notificationState())

    private fun notificationState(): String =
        if (push.notificationPermissionGranted()) "granted" else "denied"

    private fun mediaAliases(images: Boolean, videos: Boolean): Array<String> {
        if (Build.VERSION.SDK_INT <= 32) return arrayOf("storage")
        val aliases: MutableList<String> = mutableListOf()
        if (images) aliases += "images"
        if (videos) aliases += "videos"
        if (Build.VERSION.SDK_INT >= 34 && (images || videos)) aliases += "selected"
        return aliases.toTypedArray()
    }

    private fun isDebuggable(): Boolean {
        val flags: Int = context.applicationInfo.flags
        return flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    }

    private fun appVersion(): String = runCatching {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName
    }.getOrNull()?.takeIf { it.isNotBlank() } ?: "0.3.0"

    private suspend fun retryBlocked(state: UploadJobState): Int = retryStates(listOf(state))

    private suspend fun retryStates(states: List<UploadJobState>): Int {
        var accepted = 0
        forEachJob(states) { id ->
            if (transition(id, UploadJobState.QUEUED)) accepted += 1
        }
        return accepted
    }

    private suspend fun retryIds(ids: List<String>, to: UploadJobState): Int {
        var accepted = 0
        for (id in ids) if (transition(id, to)) accepted += 1
        return accepted
    }

    private suspend fun cancelStates(states: List<UploadJobState>): Int {
        var accepted = 0
        forEachJob(states) { id -> if (cancelOne(id)) accepted += 1 }
        return accepted
    }

    private suspend fun cancelIds(ids: List<String>): Int {
        var accepted = 0
        for (id in ids) if (cancelOne(id)) accepted += 1
        return accepted
    }

    private suspend fun cancelOne(id: String): Boolean {
        runtime.scheduler.cancelTransfer(id)
        val cancelled: Boolean = transition(id, UploadJobState.CANCELLED)
        if (cancelled) runtime.pickedUploads.releaseForJob(id)
        return cancelled
    }

    private suspend fun schedulePickedIfWaiting() {
        if (runtime.repository.hasActionablePicked()) runtime.scheduler.schedulePickedTransfer(SyncWork.QUEUE_JOB_ID, 0)
    }

    private suspend fun transition(id: String, to: UploadJobState): Boolean {
        return try {
            runtime.repository.transition(id, to)
            true
        } catch (_: InvalidTransitionException) {
            false
        } catch (_: IllegalStateException) {
            false
        } catch (_: IllegalArgumentException) {
            false
        }
    }

    private suspend fun forEachJob(states: List<UploadJobState>, visit: suspend (String) -> Unit) {
        var cursor: String? = null
        do {
            val page = runtime.repository.listJobs(JobQuery(states = states, cursor = cursor, limit = 100))
            for (job in page.jobs) visit(job.id)
            cursor = page.nextCursor
        } while (cursor != null)
    }
    companion object {
        /** Capture the enrolled owner before enqueue; never retag downloads after account changes. */
        fun enqueueTrackedDownload(context: Context, request: DownloadManager.Request, name: String, result: (Boolean) -> Unit) {
            CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
                val success = runCatching {
                    val owner = SyncRuntime.get(context).repository.loadCredential()?.let { "${it.origin}|${it.deviceSessionId}" }
                    val id = (context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
                    DownloadTracker(context).track(id, name, owner)
                }.isSuccess
                withContext(Dispatchers.Main) { result(success) }
            }
        }
    }

}
