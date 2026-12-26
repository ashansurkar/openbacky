package app.openbacky.sync.state

import app.openbacky.sync.auth.SecurePreferences
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** An Auto Backup upload not yet committed at sign-out: its source, folder organisation and source folder key. */
data class PendingAutomatic(val source: String, val organization: String?, val sourceKey: String)
data class SignOutSnapshot(val profile: SyncProfile?, val settings: SyncSettings, val pending: List<PendingAutomatic>)

/**
 * Auto Backup choices kept through a plain sign-out, so the same account on the same server carries on after
 * signing back in. The account is the one the server named when this phone's session was activated, never one
 * the page supplies, so a phone still connected to someone else keeps that person's choices for that person.
 * Anything else discards them: a revoke, a server switch, another account or another server. Holds no secrets:
 * folder choices, the destination, uploads still waiting, and the account and server they belong to.
 *
 * Sign-out wipes the upload history, so the old baseline would upload every photo again. Restored backup
 * starts from the sign-out instead: photos taken while signed out are backed up, earlier ones are not sent
 * twice, and uploads that were still waiting at sign-out are queued again.
 */
class BackupResume(private val prefs: SecurePreferences, private val repository: SyncRepository, private val clock: SyncClock) {
    data class Kept(val origin: String, val accountId: String, val signedOutAt: Long, val settings: SyncSettings, val pending: List<PendingAutomatic> = emptyList())
    private data class Owner(val sessionId: String, val origin: String, val accountId: String)

    /** At activation: the account the server says this device session acts for. Older servers name none. */
    fun enrolled(sessionId: String, origin: String, accountId: String?) {
        prefs.write(mapOf(OWNER to accountId?.takeIf { it.isNotBlank() }?.let {
            JSONObject().put("sessionId", sessionId).put("origin", origin).put("accountId", it).toString()
        }))
    }

    /**
     * Before a sign-out clears native state. With `keep`, an enabled backup with a destination is kept for the
     * account named at this session's activation, even if sync had stopped; a session activated before servers
     * named it keeps nothing.
     */
    suspend fun signOut(keep: Boolean) {
        val owner = owner()
        clear()
        if (!keep || owner == null) return
        val snapshot = repository.signOutSnapshot()
        val profile = snapshot.profile ?: return
        if (profile.deviceSessionId != owner.sessionId || profile.origin != owner.origin) return
        if (!snapshot.settings.enabled || snapshot.settings.destination == null) return
        prefs.write(mapOf(KEPT to encode(Kept(owner.origin, owner.accountId, clock.nowMillis(), snapshot.settings, snapshot.pending.take(MAX_CARRIED)))))
    }

    /**
     * After activation. `allowed` is false only for the Device backup screen's own connect, which saves fresh
     * choices: the kept ones are then used up. Otherwise they come back when the server names the same account on
     * the same server, and are used up once restored or once they cannot apply. If restoring fails part way they
     * stay for the next activation.
     */
    suspend fun restore(origin: String, accountId: String?, allowed: Boolean): Boolean {
        val raw = prefs.read(KEPT) ?: return false
        val kept = runCatching { decode(raw) }.getOrNull()
        if (!allowed || kept == null || accountId.isNullOrBlank() || kept.accountId != accountId || kept.origin != origin ||
            repository.getSettings().enabled) {
            prefs.write(mapOf(KEPT to null))
            return false
        }
        val restored = repository.updateSettings(kept.settings.copy(enabled = true, baselineAt = kept.signedOutAt, includeExisting = false))
        prefs.write(mapOf(KEPT to null))
        for (item in kept.pending) runCatching {
            repository.enqueueAutomatic(NewUploadJob(UUID.randomUUID().toString(), SourceSignature.decode(item.source), restored.destination,
                UploadJobState.QUEUED, item.organization), item.sourceKey)
        }
        return true
    }

    fun clear() = prefs.write(mapOf(KEPT to null, OWNER to null))

    internal fun kept(): Kept? = prefs.read(KEPT)?.let { runCatching { decode(it) }.getOrNull() }

    private fun owner(): Owner? = prefs.read(OWNER)?.let { raw ->
        runCatching { JSONObject(raw).let { Owner(it.getString("sessionId"), it.getString("origin"), it.getString("accountId")) } }.getOrNull()
    }

    private fun encode(kept: Kept): String {
        val settings = kept.settings
        val destination = settings.destination!!
        return JSONObject()
            .put("origin", kept.origin)
            .put("accountId", kept.accountId)
            .put("signedOutAt", kept.signedOutAt)
            .put("paused", settings.paused)
            .put("mediaTypes", JSONArray(settings.mediaTypes.map { it.wire }))
            .put("connectorId", destination.connectorId ?: JSONObject.NULL)
            .put("parentId", destination.parentId ?: JSONObject.NULL)
            .put("constraints", JSONArray(settings.constraints.map { it.wire }))
            .put("sourceFolders", settings.sourceFolders?.let { JSONArray(it) } ?: JSONObject.NULL)
            .put("preserveFolders", settings.preserveFolders)
            .put("createAlbums", settings.createAlbums)
            .put("pending", JSONArray(kept.pending.map { item ->
                JSONObject().put("source", item.source).put("organization", item.organization ?: JSONObject.NULL).put("sourceKey", item.sourceKey)
            }))
            .toString()
    }

    private fun decode(raw: String): Kept {
        val json = JSONObject(raw)
        fun text(name: String): String? = if (json.isNull(name)) null else json.getString(name)
        fun list(name: String): List<String>? = if (json.isNull(name)) null else json.getJSONArray(name).let { array -> List(array.length()) { array.getString(it) } }
        val pending = json.optJSONArray("pending")?.let { array ->
            List(array.length()) { index -> array.getJSONObject(index) }.map { item ->
                PendingAutomatic(item.getString("source"), if (item.isNull("organization")) null else item.getString("organization"), item.getString("sourceKey"))
            }
        }.orEmpty()
        return Kept(
            origin = json.getString("origin"),
            accountId = json.getString("accountId"),
            signedOutAt = json.getLong("signedOutAt"),
            settings = SyncSettings(
                enabled = true,
                paused = json.getBoolean("paused"),
                mediaTypes = list("mediaTypes")!!.map(MediaKind::fromWire),
                destination = SyncDestination(text("connectorId"), text("parentId")),
                constraints = list("constraints")!!.map(BackupConstraint::fromWire),
                baselineAt = null,
                includeExisting = false,
                sourceFolders = list("sourceFolders"),
                preserveFolders = json.getBoolean("preserveFolders"),
                createAlbums = json.getBoolean("createAlbums"),
            ),
            pending = pending,
        )
    }

    companion object {
        const val PREFS_FILE = "openbacky_backup_resume"
        /** Uploads carried through a sign-out at most; the record stays small. Later ones wait for a manual backup. */
        const val MAX_CARRIED = 2000
        private const val KEPT = "kept"
        private const val OWNER = "owner"
    }
}
