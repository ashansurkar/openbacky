package app.openbacky.android

import android.content.Context
import app.openbacky.sync.auth.NativeOriginPolicy
import app.openbacky.sync.server.ServerChoice
import com.getcapacitor.CapConfig
import java.io.File

/** The server the WebView loads: the user's saved choice, otherwise the build's bundled (hosted) server. */
internal object ServerConfig {
    const val HOSTED_ORIGIN = "https://app.openbacky.com"

    fun bundled(context: Context): String = NativeOriginPolicy.bundledOrigin(context)?.trimEnd('/') ?: HOSTED_ORIGIN

    fun origin(context: Context): String = ServerChoice.saved(context) ?: bundled(context)

    fun custom(context: Context): Boolean = ServerChoice.saved(context).let { it != null && it != bundled(context) }

    /**
     * Capacitor config identical to the bundled one except `server.url`. Rewritten on every launch from the
     * bundled file, so settings from an app update always apply. Without a saved choice nothing changes.
     */
    fun capConfig(context: Context): CapConfig {
        val saved = ServerChoice.saved(context) ?: return CapConfig.loadDefault(context)
        val bundledJson = context.assets.open("capacitor.config.json").bufferedReader().use { it.readText() }
        val directory = File(context.noBackupFilesDir, "server-config").apply { mkdirs() }
        File(directory, "capacitor.config.json").writeText(ServerChoice.capacitorConfig(bundledJson, saved))
        return CapConfig.loadFromFile(context, directory.absolutePath)
    }
}
