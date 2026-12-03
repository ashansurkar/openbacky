package app.openbacky.sync.upload

import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.ApiResponse
import app.openbacky.sync.network.DeviceApiClient
import app.openbacky.sync.network.DeviceOrigin
import app.openbacky.sync.state.NativeErrorCode
import app.openbacky.sync.state.SyncDestination
import org.json.JSONArray
import org.json.JSONObject

data class RemotePart(
    val offset: Long,
    val size: Long,
    val digest: String,
)

data class RemoteUploadSession(
    val id: String,
    val name: String,
    val size: Long,
    val parent: String?,
    val connectorId: String?,
    val offset: Long,
    val expires: Long,
    val status: String,
    val replacing: Boolean,
    val partSize: Long,
    val transport: String,
    val parts: List<RemotePart>,
    val alsoSaveToMyStorage: Boolean = false,
) {
    val direct: Boolean get() = transport == "direct"
    val complete: Boolean get() = status == "complete"
}

data class DirectPartGrant(
    val url: String,
    val partNumber: Int,
    val expires: Long,
)

data class CompleteResult(
    val entryId: String,
    val replaced: Boolean,
)

class UploadProtocol(private val api: DeviceApiClient) {
    suspend fun backupTarget(body: JSONObject): SyncDestination {
        val result = parseObject(api.json("POST", "/api/device-sync/target", body.toString()))
        val destination = result.getJSONObject("destination")
        return SyncDestination(destination.optString("connectorId").takeUnless { it.isBlank() || it == "null" }, destination.optString("parentId").takeUnless { it.isBlank() || it == "null" })
    }

    suspend fun addBackupAlbumItem(body: JSONObject, entryId: String) {
        parseObject(api.json("POST", "/api/device-sync/album-item", body.put("entryId", entryId).toString()))
    }

    suspend fun create(body: JSONObject): RemoteUploadSession {
        val response: ApiResponse = api.json("POST", "/api/uploads", body.toString())
        return parseSession(response)
    }

    suspend fun get(id: String): RemoteUploadSession =
        parseSession(api.json("GET", DeviceOrigin.uploadPath(id), retryAmbiguous = true))

    suspend fun complete(id: String, favourite: Boolean = false): CompleteResult {
        val body = JSONObject().apply { if (favourite) put("favourite", true) }
        val response: ApiResponse = api.json("POST", DeviceOrigin.uploadPath(id, "/complete"), body = body.toString())
        val json: JSONObject = parseObject(response)
        val entry: JSONObject = json.optJSONObject("entry")
            ?: throw ApiException(
                status = response.status,
                code = NativeErrorCode.UPLOAD_INCOMPLETE,
                retryable = true,
                message = NativeErrorCode.UPLOAD_INCOMPLETE.name,
            )
        val entryId: String = entry.optString("id")
        if (entryId.isBlank()) {
            throw ApiException(
                status = response.status,
                code = NativeErrorCode.UPLOAD_INCOMPLETE,
                retryable = true,
                message = NativeErrorCode.UPLOAD_INCOMPLETE.name,
            )
        }
        return CompleteResult(entryId = entryId, replaced = json.optBoolean("replaced"))
    }

    suspend fun cancel(id: String) {
        api.json("DELETE", DeviceOrigin.uploadPath(id))
    }

    suspend fun relayPart(
        id: String,
        offset: Long,
        digest: String,
        length: Int,
        extraHeaders: Map<String, String> = emptyMap(),
        write: (java.io.OutputStream) -> Unit,
    ): RemoteUploadSession = parseSession(
        api.sendPart(DeviceOrigin.uploadPath(id), offset, digest, length, extraHeaders, write),
    )

    suspend fun grantDirectPart(id: String, offset: Long, size: Int, digest: String): DirectGrantResult {
        val body = JSONObject()
            .put("offset", offset)
            .put("size", size)
            .put("digest", digest)
        val response: ApiResponse = api.json("POST", DeviceOrigin.uploadPath(id, "/parts"), body.toString())
        val json: JSONObject = parseObject(response)
        if (json.optBoolean("replay")) {
            val session: JSONObject = json.optJSONObject("session") ?: parseObject(response)
            return DirectGrantResult.Replay(parseSessionObject(session))
        }
        val url: String = json.optString("url")
        val partNumber: Int = json.optInt("partNumber")
        if (url.isBlank() || partNumber < 1) {
            throw ApiException(
                status = response.status,
                code = NativeErrorCode.UPLOAD_PROVIDER_UNCONFIRMED,
                retryable = true,
                message = NativeErrorCode.UPLOAD_PROVIDER_UNCONFIRMED.name,
            )
        }
        return DirectGrantResult.Grant(
            DirectPartGrant(url = url, partNumber = partNumber, expires = json.optLong("expires")),
        )
    }

    suspend fun confirmDirectPart(id: String, partNumber: Int, offset: Long, size: Int, digest: String): RemoteUploadSession {
        val body = JSONObject()
            .put("offset", offset)
            .put("size", size)
            .put("digest", digest)
        return parseSession(
            api.json("POST", DeviceOrigin.uploadPath(id, "/parts/$partNumber"), body.toString()),
        )
    }

    suspend fun putStorage(url: String, length: Int, write: (java.io.OutputStream) -> Unit) {
        val response: ApiResponse = api.putStorage(url, length, write)
        if (!response.ok) {
            throw ApiException(
                status = response.status,
                code = NativeErrorCode.UPLOAD_PROVIDER_UNCONFIRMED,
                retryable = response.status == 502 || response.status == 503 || response.status == 504,
                message = "STORAGE_HTTP_${response.status}",
            )
        }
    }
}

sealed class DirectGrantResult {
    data class Grant(val grant: DirectPartGrant) : DirectGrantResult()
    data class Replay(val session: RemoteUploadSession) : DirectGrantResult()
}

internal fun parseSession(response: ApiResponse): RemoteUploadSession = parseSessionObject(parseObject(response))

internal fun parseObject(response: ApiResponse): JSONObject {
    if (!response.ok) throw ApiException.from(response.status, response.body)
    return try {
        JSONObject(response.body.ifBlank { "{}" })
    } catch (_: Exception) {
        throw ApiException.from(response.status, response.body)
    }
}

internal fun parseSessionObject(json: JSONObject): RemoteUploadSession {
    val connectorId: String? = json.optString("connectorId").takeIf { it.isNotBlank() && it != "null" }
    val transport: String = json.optString("transport").takeIf { it == "direct" || it == "relay" } ?: "relay"
    val partsJson: JSONArray = json.optJSONArray("parts") ?: JSONArray()
    val parts: MutableList<RemotePart> = mutableListOf()
    for (i in 0 until partsJson.length()) {
        val item: JSONObject = partsJson.getJSONObject(i)
        parts += RemotePart(
            offset = item.getLong("offset"),
            size = item.getLong("size"),
            digest = item.getString("digest"),
        )
    }
    return RemoteUploadSession(
        id = json.getString("id"),
        name = json.optString("name"),
        size = if (json.has("size") && !json.isNull("size")) json.getLong("size") else -1L,
        parent = json.optString("parent").takeIf { it.isNotBlank() && it != "null" },
        connectorId = connectorId,
        offset = json.getLong("offset"),
        expires = json.optLong("expires"),
        status = json.optString("status", "pending"),
        replacing = json.optBoolean("replacing"),
        partSize = json.optLong("partSize").takeIf { it > 0 } ?: 8_388_608L,
        transport = transport,
        parts = parts,
        alsoSaveToMyStorage = json.optBoolean("alsoSaveToMyStorage"),
    )
}
