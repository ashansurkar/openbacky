package app.openbacky.sync.push

import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Production FCM token source. Never logs the token. Safe to construct without google-services.json. */
class FirebasePushTokenSource : PushTokenSource {
    override suspend fun currentToken(): String? = withContext(Dispatchers.IO) {
        runCatching {
            val messaging: FirebaseMessaging = messaging() ?: return@runCatching null
            // Manifest keeps auto-init off until the user opts in.
            messaging.isAutoInitEnabled = true
            Tasks.await(messaging.token)
        }.onFailure { logFailure("token", it) }.getOrNull()?.takeIf { it.isNotBlank() }
    }

    override suspend fun deleteToken() {
        withContext(Dispatchers.IO) {
            runCatching {
                val messaging: FirebaseMessaging = messaging() ?: return@runCatching
                messaging.isAutoInitEnabled = false
                Tasks.await(messaging.deleteToken())
            }.onFailure { logFailure("delete", it) }
        }
    }

    private fun messaging(): FirebaseMessaging? = runCatching { FirebaseMessaging.getInstance() }
        .onFailure { logFailure("init", it) }
        .getOrNull()

    private fun logFailure(step: String, error: Throwable) {
        val detail: String = generateSequence(error) { it.cause }.take(4).joinToString(" | ") { cause ->
            val message: String = cause.message.orEmpty()
                .replace(LONG_TOKEN, "[redacted]")
                .take(180)
            "${cause.javaClass.simpleName}${if (message.isBlank()) "" else ": $message"}"
        }
        Log.w(TAG, "FCM $step failed: $detail")
    }

    private companion object {
        const val TAG: String = "OpenBackyPush"
        val LONG_TOKEN: Regex = Regex("[A-Za-z0-9_\\-:.]{24,}")
    }
}
