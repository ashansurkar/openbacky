package app.openbacky.android

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.openbacky.sync.server.NativeSignOut
import app.openbacky.sync.server.ServerCheck
import app.openbacky.sync.server.ServerInfoClient
import app.openbacky.sync.server.ServerChoice
import app.openbacky.sync.server.runBlocking

/**
 * Choose hosted openBacky or a self-hosted server. Reachable from the sign-in page, the "Change server"
 * app shortcut and the "can't reach server" screen, so a broken or old server can never trap the user.
 */
class ServerChoiceActivity : AppCompatActivity() {
    private lateinit var address: EditText
    private lateinit var result: TextView
    private lateinit var connect: Button
    private lateinit var progress: ProgressBar
    private var target: String? = null
    @Volatile private var busy = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_server_choice)
        // Edge-to-edge is enforced from Android 15, so keep the form clear of the status bar, cutout and keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.server_root)) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        address = findViewById(R.id.server_address)
        result = findViewById(R.id.server_result)
        connect = findViewById(R.id.server_connect)
        progress = findViewById(R.id.server_progress)
        val current = ServerConfig.origin(this)
        findViewById<TextView>(R.id.server_current).text =
            if (ServerConfig.custom(this)) getString(R.string.server_current, current) else getString(R.string.server_current_hosted)
        if (ServerConfig.custom(this)) address.setText(current)
        // The activity is exported for the launcher shortcut, so only trust the one value MainActivity sends.
        intent.getStringExtra(EXTRA_UNREACHABLE)?.takeIf { ServerConfig.custom(this) && it == current }?.let { origin ->
            findViewById<TextView>(R.id.server_error).apply { text = getString(R.string.server_unreachable, origin); visibility = View.VISIBLE }
            findViewById<Button>(R.id.server_retry).apply { visibility = View.VISIBLE; setOnClickListener { restartApp(this@ServerChoiceActivity) } }
        }
        findViewById<Button>(R.id.server_use_hosted).setOnClickListener { switchTo(null) }
        findViewById<Button>(R.id.server_check).setOnClickListener { check() }
        address.setOnEditorActionListener { _, action, _ -> if (action == EditorInfo.IME_ACTION_GO) { check(); true } else false }
        connect.setOnClickListener { target?.let { switchTo(it) } }
    }

    private fun check() {
        if (busy) return
        val origin = try { ServerChoice.normalize(address.text.toString()) } catch (error: IllegalArgumentException) {
            show(error.message ?: getString(R.string.server_check_failed, "invalid address"), null); return
        }
        address.setText(origin)
        findViewById<View>(R.id.server_error).visibility = View.GONE
        findViewById<View>(R.id.server_retry).visibility = View.GONE
        working(true)
        Thread {
            val check = ServerInfoClient.check(origin)
            // A server may name another address as its own; only offer it after confirming openBacky answers there.
            val reported = (check as? ServerCheck.Found)?.summary?.origin
            val confirmation = reported?.takeIf { it != origin && !ServerChoice.reportsLoopback(origin, it) && !ServerChoice.downgrades(origin, it) }
                ?.let { ServerInfoClient.check(it) }
            runOnUiThread { working(false); present(origin, check, confirmation) }
        }.start()
    }

    private fun present(origin: String, check: ServerCheck, confirmation: ServerCheck?) {
        when (check) {
            is ServerCheck.Redirect -> { address.setText(check.origin); show(getString(R.string.server_redirects, check.origin), null) }
            is ServerCheck.NotOpenBacky -> show(getString(R.string.server_not_openbacky), null)
            is ServerCheck.Failed -> show(getString(R.string.server_check_failed, check.reason), null)
            is ServerCheck.Found -> {
                val summary = check.summary
                val connectTo = summary.origin ?: origin
                if (ServerChoice.reportsLoopback(origin, summary.origin)) {
                    show(getString(R.string.server_origin_loopback, connectTo, origin), null); return
                }
                if (ServerChoice.downgrades(origin, summary.origin)) {
                    show(getString(R.string.server_origin_downgrade, connectTo, origin), null); return
                }
                if (connectTo != origin && (confirmation as? ServerCheck.Found)?.summary?.origin != connectTo) {
                    show(getString(R.string.server_origin_unconfirmed, connectTo), null); return
                }
                val lines = mutableListOf(getString(R.string.server_found, summary.edition, summary.version, connectTo).replace("  ", " "))
                if (connectTo != origin) lines += getString(R.string.server_origin_differs, connectTo)
                if (connectTo.startsWith("http://")) lines += getString(R.string.server_not_encrypted)
                if (!summary.backupSupported()) lines += getString(R.string.server_backup_needs_update)
                if (!summary.nativePush) lines += getString(R.string.server_no_push)
                show(lines.joinToString("\n\n"), connectTo)
            }
        }
    }

    private fun show(message: String, connectTo: String?) {
        result.text = message
        result.visibility = View.VISIBLE
        target = connectTo
        connect.visibility = if (connectTo == null) View.GONE else View.VISIBLE
        connect.text = if (connectTo == null) getString(R.string.server_connect) else getString(R.string.server_connect_to, connectTo)
    }

    private fun working(on: Boolean) {
        busy = on
        progress.visibility = if (on) View.VISIBLE else View.GONE
        findViewById<Button>(R.id.server_check).isEnabled = !on
        findViewById<Button>(R.id.server_use_hosted).isEnabled = !on
        connect.isEnabled = !on
    }

    /** `null` means hosted openBacky. Signs out natively from the current server first, then restarts the app. */
    private fun switchTo(origin: String?) {
        if (busy) return
        val next = origin ?: ServerConfig.bundled(this)
        if (next == ServerConfig.origin(this)) { restartApp(this); return }
        working(true)
        result.text = getString(R.string.server_switching); result.visibility = View.VISIBLE
        val context = applicationContext
        Thread {
            runCatching { NativeSignOut.runBlocking(context) }
            if (origin == null || origin == ServerConfig.bundled(context)) ServerChoice.clear(context) else ServerChoice.save(context, origin)
            runOnUiThread { restartApp(this) }
        }.start()
    }

    companion object {
        const val EXTRA_UNREACHABLE = "app.openbacky.android.UNREACHABLE"

        fun open(context: Context, unreachable: String? = null) {
            val intent = Intent(context, ServerChoiceActivity::class.java)
            if (unreachable != null) intent.putExtra(EXTRA_UNREACHABLE, unreachable)
            if (context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        }

        /** Native sync captures its server when the process starts, so a new server needs a fresh process. */
        fun restartApp(activity: Activity) {
            activity.startActivity(Intent.makeRestartActivityTask(ComponentName(activity, MainActivity::class.java)))
            activity.finishAffinity()
            Runtime.getRuntime().exit(0)
        }
    }
}
