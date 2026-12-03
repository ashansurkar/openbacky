package app.openbacky.sync.auth

import android.content.Context
import app.openbacky.sync.network.ApiException
import app.openbacky.sync.network.CleartextPolicy
import app.openbacky.sync.network.DeviceOrigin
import app.openbacky.sync.server.ServerChoice
import app.openbacky.sync.state.NativeErrorCode
import org.json.JSONObject
import java.net.URI

/** The chosen server (or the APK's bundled one) is the authority, including for headless workers. */
class NativeOriginPolicy(raw: String?, private val cleartextAllowed: Boolean, private val cleartextOrigin: String? = null) {
    private val trusted: URI? = runCatching { parse(checkNotNull(raw)) }.getOrNull()

    fun requireMatches(raw: String) {
        val candidate = parse(raw)
        val expected = trusted ?: denied()
        if (candidate.scheme != expected.scheme ||
            !candidate.host.equals(expected.host, ignoreCase = true) ||
            port(candidate) != port(expected)) denied()
    }

    private fun parse(raw: String): URI {
        val value = runCatching { URI(raw.trim()) }.getOrElse { denied() }
        if (value.rawQuery != null || value.rawFragment != null ||
            !value.rawPath.isNullOrEmpty() && value.rawPath != "/") denied()
        return DeviceOrigin.parse(raw, CleartextPolicy(cleartextAllowed, cleartextOrigin))
    }

    private fun port(uri: URI): Int = if (uri.port >= 0) uri.port else if (uri.scheme == "https") 443 else 80
    private fun denied(): Nothing = throw ApiException.origin(NativeErrorCode.DEVICE_ORIGIN_DENIED)

    companion object {
        fun bundled(context: Context, cleartextAllowed: Boolean): NativeOriginPolicy =
            NativeOriginPolicy(bundledOrigin(context), cleartextAllowed)

        /** The user's chosen server when one is saved, otherwise the build's bundled server. */
        fun current(context: Context, cleartextAllowed: Boolean): NativeOriginPolicy =
            NativeOriginPolicy(ServerChoice.saved(context) ?: bundledOrigin(context), cleartextAllowed, ServerChoice.cleartextOrigin(context))

        fun bundledOrigin(context: Context): String? = runCatching {
            context.assets.open("capacitor.config.json").bufferedReader().use {
                JSONObject(it.readText()).getJSONObject("server").getString("url")
            }
        }.getOrNull()
    }
}

/** Never expose a retained credential to uploads or push for another app origin. */
class OriginBoundCredentialStore(
    private val delegate: DeviceCredentialStore,
    private val policy: NativeOriginPolicy,
) : DeviceCredentialStore {
    override suspend fun load(): DeviceCredential? = delegate.load()?.also { policy.requireMatches(it.origin) }

    override suspend fun save(credential: DeviceCredential) {
        policy.requireMatches(credential.origin)
        // Reconnection cannot silently repurpose the previous origin's queued work.
        load()
        delegate.save(credential)
    }

    override suspend fun clear() { delegate.clear() }
}
