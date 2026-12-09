package app.openbacky.sync.upload

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList

data class RecordedCall(
    val method: String,
    val path: String,
    val hasAuthorization: Boolean,
    val origin: String?,
    val openbacky: String?,
    val body: String,
)

class FakeOpenBackyServer(
    val secret: String = "exampleDeviceSecret_doNotStorePlaintext___________",
    val partSize: Long = 1_024,
) : Dispatcher() {
    val server = MockWebServer()
    val calls: CopyOnWriteArrayList<RecordedCall> = CopyOnWriteArrayList()
    val backupRequests = CopyOnWriteArrayList<JSONObject>()
    val albumEntries = mutableSetOf<String>()
    var quotaExceeded: Boolean = false
    var checksumMismatch: Boolean = false
    var failStatus: Int? = null
    var failPathContains: String? = null
    var failTimes: Int = 0
    var dropCompleteResponse: Boolean = false
    var expireSessions: Boolean = false
    var putCount: Int = 0
    var confirmCount: Int = 0
    var patchCount: Int = 0
    var completeCount: Int = 0
    var defaultTransport: String = "relay"
    val takenNames: MutableSet<String> = mutableSetOf()
    val createBodies = CopyOnWriteArrayList<JSONObject>()
    var albumError: String? = null

    private val sessions: MutableMap<String, Session> = linkedMapOf()
    private val storedPuts: MutableMap<String, ByteArray> = linkedMapOf()

    fun start(): FakeOpenBackyServer {
        server.dispatcher = this
        server.start()
        return this
    }

    fun origin(): String = server.url("/").toString().trimEnd('/')

    fun stop() { server.shutdown() }

    fun session(id: String): Session? = sessions[id]

    override fun dispatch(request: RecordedRequest): MockResponse {
        val path: String = request.path ?: "/"
        calls += RecordedCall(
            method = request.method ?: "",
            path = path,
            hasAuthorization = request.getHeader("Authorization") != null,
            origin = request.getHeader("Origin"),
            openbacky = request.getHeader("X-Openbacky"),
            body = request.body.clone().readUtf8(),
        )
        if (path.startsWith("/storage/")) return handleStorage(request, path)
        if (!authorized(request)) {
            return json(401, JSONObject().put("error", "Sign in from this device again.").put("code", "DEVICE_AUTH_INVALID"))
        }
        val fail: Int? = failStatus
        if (fail != null && (failPathContains == null || path.contains(failPathContains!!)) && failTimes > 0) {
            failTimes -= 1
            if (failTimes == 0) failStatus = null
            return json(fail, JSONObject().put("error", "Temporary failure."))
        }
        return when {
            path.startsWith("/api/device-sync/matches/") && path.endsWith("/fingerprint") -> {
                val id = path.removeSuffix("/fingerprint").substringAfterLast('/')
                val session = sessions[id]?.takeIf { it.status == "complete" }
                    ?: return json(404, JSONObject())
                check(session.partSize == 8L * 1024 * 1024)
                val entry = JSONObject().put("id", id).put("revision", "a".repeat(64))
                    .put("size", session.size).put("parentId", session.parent).put("connectorId", session.connectorId)
                json(200, JSONObject().put("entry", entry).put("algorithm", "sha256-8m-v1")
                    .put("chunkSize", session.partSize).put("size", session.size)
                    .put("digests", JSONArray(session.parts.map { it.digest })))
            }
            path == "/api/device-sync/target" -> {
                backupRequests += JSONObject(request.body.readUtf8())
                json(200, JSONObject().put("destination", JSONObject().put("connectorId", JSONObject.NULL).put("parentId", "44444444-4444-4444-8444-444444444444")))
            }
            path == "/api/device-sync/album-item" -> {
                val body = JSONObject(request.body.readUtf8())
                val id = body.getString("entryId")
                check(sessions[id]?.status == "complete")
                backupRequests += body
                albumEntries += id
                json(200, JSONObject().put("ok", true))
            }
            path == "/api/uploads" && request.method == "POST" -> create(request)
            path == "/api/uploads" && request.method == "GET" -> json(200, JSONObject().put("uploads", JSONArray()))
            else -> handleUpload(request, path)
        }
    }

    private fun handleUpload(request: RecordedRequest, path: String): MockResponse {
        val match: MatchResult = Regex("^/api/uploads/([0-9a-f-]{36})(/complete|/parts(?:/(\\d+))?)?$").find(path)
            ?: return json(404, JSONObject().put("error", "Endpoint not found."))
        val id: String = match.groupValues[1]
        val suffix: String = match.groupValues[2]
        val session: Session = sessions[id]
            ?: return json(404, JSONObject().put("error", "Upload session expired. Start again."))
        if (expireSessions) return json(404, JSONObject().put("error", "Upload session expired. Start again."))
        if (suffix == "/complete" && request.method == "POST") return complete(session)
        if (suffix == "/parts" && request.method == "POST") return grant(session, request)
        if (suffix.startsWith("/parts/") && request.method == "POST") {
            return confirm(session, match.groupValues[3].toInt(), request)
        }
        if (suffix.isEmpty() && request.method == "GET") return json(200, session.toJson())
        if (suffix.isEmpty() && request.method == "DELETE") {
            session.status = "cancelled"
            session.expires = 0
            return json(200, JSONObject().put("ok", true))
        }
        if (suffix.isEmpty() && request.method == "PATCH") return patch(session, request)
        return json(405, JSONObject().put("error", "Method not allowed."))
    }

    private fun create(request: RecordedRequest): MockResponse {
        if (quotaExceeded) {
            return json(413, JSONObject().put("error", "Storage quota exceeded."))
        }
        val body = JSONObject(request.body.readUtf8().ifBlank { "{}" })
        createBodies += body
        albumError?.let { error -> if (body.has("albumId") || body.has("albumShareId")) return json(403, JSONObject().put("error", error)) }
        val id: String = body.getString("id")
        val existing: Session? = sessions[id]
        if (existing != null) return json(200, existing.toJson())
        if (body.optString("name") in takenNames) {
            return json(409, JSONObject().put("error", "This name is already in use. Rename the file or replace the existing file."))
        }
        val session = Session(
            id = id,
            name = body.optString("name"),
            size = body.getLong("size"),
            parent = if (body.isNull("parent")) null else body.optString("parent").takeIf { it.isNotBlank() },
            connectorId = if (body.isNull("connectorId")) null else body.optString("connectorId").takeIf { it.isNotBlank() },
            partSize = partSize,
            transport = defaultTransport,
            alsoSaveToMyStorage = body.optBoolean("alsoSaveToMyStorage"),
        )
        if (defaultTransport == "direct") session.transport = "direct"
        sessions[id] = session
        return json(201, session.toJson())
    }

    private fun patch(session: Session, request: RecordedRequest): MockResponse {
        patchCount += 1
        val offset: Long = request.getHeader("Upload-Offset")?.toLongOrNull() ?: return json(400, JSONObject().put("error", "Supply a valid offset, part length, and SHA-256 checksum."))
        val expected: String = request.getHeader("Upload-Checksum") ?: return json(400, JSONObject().put("error", "Supply a valid offset, part length, and SHA-256 checksum."))
        val bytes: ByteArray = request.body.readByteArray()
        if (checksumMismatch || sha256(bytes) != expected) {
            return json(422, JSONObject().put("error", "Part checksum did not match. Retry this part."))
        }
        val existing: RemotePart? = session.parts.firstOrNull { it.offset == offset }
        if (offset != session.offset) {
            if (existing != null && existing.digest == expected && existing.size == bytes.size.toLong()) {
                return json(200, session.toJson())
            }
            return json(409, JSONObject().put("error", "Upload offset changed. Refresh the session and resume."))
        }
        session.parts += RemotePart(offset, bytes.size.toLong(), expected)
        session.offset += bytes.size
        return json(200, session.toJson())
    }

    private fun grant(session: Session, request: RecordedRequest): MockResponse {
        val body = JSONObject(request.body.readUtf8())
        val offset: Long = body.getLong("offset")
        val size: Long = body.getLong("size")
        val digest: String = body.getString("digest")
        if (offset != session.offset) {
            val replay: RemotePart? = session.parts.firstOrNull { it.offset == offset && it.size == size && it.digest == digest }
            if (replay != null) return json(200, JSONObject().put("replay", true).put("session", session.toJson()))
            return json(409, JSONObject().put("error", "Upload offset changed. Refresh the session and resume."))
        }
        val partNumber: Int = (offset / session.partSize).toInt() + 1
        val url: String = origin() + "/storage/${session.id}/$partNumber"
        return json(200, JSONObject().put("url", url).put("partNumber", partNumber).put("expires", System.currentTimeMillis() + 600_000))
    }

    private fun confirm(session: Session, partNumber: Int, request: RecordedRequest): MockResponse {
        confirmCount += 1
        val body = JSONObject(request.body.readUtf8())
        val offset: Long = body.getLong("offset")
        val size: Long = body.getLong("size")
        val digest: String = body.getString("digest")
        val existing: RemotePart? = session.parts.firstOrNull { it.offset == offset && it.size == size && it.digest == digest }
        if (existing != null) return json(200, session.toJson())
        if (offset != session.offset) {
            return json(409, JSONObject().put("error", "Upload offset changed. Refresh the session and resume."))
        }
        val stored: ByteArray = storedPuts["${session.id}/$partNumber"]
            ?: return json(409, JSONObject().put("error", "The storage provider has not confirmed the complete file. Retry completion."))
        if (sha256(stored) != digest || stored.size.toLong() != size) {
            return json(409, JSONObject().put("error", "The storage provider has not confirmed the complete file. Retry completion."))
        }
        session.parts += RemotePart(offset, size, digest)
        session.offset += size
        return json(200, session.toJson())
    }

    private fun complete(session: Session): MockResponse {
        completeCount += 1
        if (session.status == "complete") return json(200, session.completeJson())
        if (session.offset != session.size) {
            return json(409, JSONObject().put("error", "Upload is incomplete. Resume the remaining bytes."))
        }
        session.status = "complete"
        val body: MockResponse = json(200, session.completeJson())
        if (dropCompleteResponse) {
            dropCompleteResponse = false
            return body.setSocketPolicy(SocketPolicy.DISCONNECT_DURING_RESPONSE_BODY)
        }
        return body
    }

    private fun handleStorage(request: RecordedRequest, path: String): MockResponse {
        if (request.getHeader("Authorization") != null) {
            return json(500, JSONObject().put("error", "storage must not receive device auth"))
        }
        if (request.method != "PUT") return json(405, JSONObject().put("error", "Method not allowed."))
        putCount += 1
        storedPuts[path.removePrefix("/storage/")] = request.body.readByteArray()
        return MockResponse().setResponseCode(200)
    }

    private fun authorized(request: RecordedRequest): Boolean {
        val auth: String = request.getHeader("Authorization") ?: return false
        val originHeader: String? = request.getHeader("Origin")
        return auth == "Bearer $secret" &&
            request.getHeader("X-Openbacky") == "1" &&
            originHeader == origin()
    }

    private fun json(status: Int, body: JSONObject): MockResponse =
        MockResponse().setResponseCode(status).setHeader("Content-Type", "application/json").setBody(body.toString())

    class Session(
        val id: String,
        val name: String,
        val size: Long,
        val parent: String?,
        val connectorId: String?,
        val partSize: Long,
        var transport: String,
        val alsoSaveToMyStorage: Boolean = false,
        var offset: Long = 0,
        var status: String = "pending",
        var expires: Long = 1_790_323_200_000L,
        val parts: MutableList<RemotePart> = mutableListOf(),
    ) {
        fun toJson(): JSONObject = JSONObject()
            .put("id", id)
            .put("name", name)
            .put("size", size)
            .put("parent", parent ?: JSONObject.NULL)
            .put("connectorId", connectorId ?: JSONObject.NULL)
            .put("albumId", JSONObject.NULL)
            .put("albumShareId", JSONObject.NULL)
            .put("alsoSaveToMyStorage", alsoSaveToMyStorage)
            .put("folderShareId", JSONObject.NULL)
            .put("offset", offset)
            .put("expires", expires)
            .put("status", status)
            .put("replacing", false)
            .put("partSize", partSize)
            .put("transport", transport)
            .put("parts", JSONArray(parts.map { part ->
                JSONObject().put("offset", part.offset).put("size", part.size).put("digest", part.digest)
            }))

        fun completeJson(): JSONObject = JSONObject()
            .put("entry", JSONObject().put("id", id).put("name", name).put("kind", "file").put("size", size).put("parent", parent ?: JSONObject.NULL))
            .put("replaced", false)
    }
}

internal fun sha256(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
