package app.openbacky.sync.auth

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Device secret and session metadata. Never persist this in Room. */
data class DeviceCredential(
    val deviceSessionId: String,
    val origin: String,
    val secret: String,
    val scopes: List<String>,
    val createdAt: Long,
    val label: String?,
)

interface DeviceCredentialStore {
    suspend fun save(credential: DeviceCredential)
    suspend fun load(): DeviceCredential?
    suspend fun clear()
}

interface SecurePreferences {
    fun read(key: String): String?
    fun write(values: Map<String, String?>)
    fun clear()
}

class InMemoryDeviceCredentialStore : DeviceCredentialStore {
    private val lock: Mutex = Mutex()
    private var value: DeviceCredential? = null

    override suspend fun save(credential: DeviceCredential) {
        requireValid(credential)
        lock.withLock { value = credential }
    }

    override suspend fun load(): DeviceCredential? = lock.withLock { value }

    override suspend fun clear() { lock.withLock { value = null } }
}

/**
 * Keystore-backed store. Production uses EncryptedSharedPreferences; JVM tests
 * inject [SecurePreferences] or use [InMemoryDeviceCredentialStore].
 */
class KeystoreDeviceCredentialStore(
    private val prefs: SecurePreferences,
) : DeviceCredentialStore {
    private val lock = Mutex()

    override suspend fun save(credential: DeviceCredential) = lock.withLock {
        requireValid(credential)
        prefs.write(mapOf(
            KEY_ID to credential.deviceSessionId,
            KEY_ORIGIN to credential.origin,
            KEY_SECRET to credential.secret,
            KEY_SCOPES to credential.scopes.joinToString(","),
            KEY_CREATED to credential.createdAt.toString(),
            KEY_LABEL to credential.label,
        ))
    }

    override suspend fun load(): DeviceCredential? = lock.withLock {
        val id = prefs.read(KEY_ID) ?: return null
        val origin = prefs.read(KEY_ORIGIN) ?: return null
        val secret = prefs.read(KEY_SECRET) ?: return null
        val created = prefs.read(KEY_CREATED)?.toLongOrNull() ?: return null
        DeviceCredential(
            deviceSessionId = id,
            origin = origin,
            secret = secret,
            scopes = prefs.read(KEY_SCOPES).orEmpty().split(',').filter { it.isNotEmpty() },
            createdAt = created,
            label = prefs.read(KEY_LABEL),
        )
    }

    override suspend fun clear() = lock.withLock { prefs.clear() }

    companion object {
        const val PREFS_FILE: String = "openbacky.device.credentials"
        private const val KEY_ID: String = "deviceSessionId"
        private const val KEY_ORIGIN: String = "origin"
        private const val KEY_SECRET: String = "secret"
        private const val KEY_SCOPES: String = "scopes"
        private const val KEY_CREATED: String = "createdAt"
        private const val KEY_LABEL: String = "label"

        /** Android Keystore + EncryptedSharedPreferences. Not used by JVM unit tests. */
        fun create(context: Context): KeystoreDeviceCredentialStore {
            val masterKey: String = MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC)
            val prefs: SharedPreferences = EncryptedSharedPreferences.create(
                PREFS_FILE,
                masterKey,
                context,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
            return KeystoreDeviceCredentialStore(SharedPreferencesBackend(prefs))
        }
    }
}

class SharedPreferencesBackend(private val prefs: SharedPreferences) : SecurePreferences {
    override fun read(key: String): String? = prefs.getString(key, null)
    override fun write(values: Map<String, String?>) {
        val edit = prefs.edit()
        values.forEach { (key, value) -> if (value == null) edit.remove(key) else edit.putString(key, value) }
        check(edit.commit()) { "Could not save device registration." }
    }
    override fun clear() { prefs.edit().clear().commit() }
}

private fun requireValid(credential: DeviceCredential) {
    require(credential.deviceSessionId.isNotBlank()) { "deviceSessionId required" }
    require(credential.origin.isNotBlank()) { "origin required" }
    require(credential.secret.isNotBlank()) { "secret required" }
}
