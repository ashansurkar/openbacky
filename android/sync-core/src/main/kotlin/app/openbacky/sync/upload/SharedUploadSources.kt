package app.openbacky.sync.upload

import android.content.Context
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import app.openbacky.sync.R
import java.io.File
import java.util.UUID

class SharedUploadProvider : FileProvider(R.xml.shared_upload_paths) {
    override fun getType(uri: Uri): String? = context?.let { SharedUploadSources(it).mime(uri) } ?: super.getType(uri)
}

/** Own durable copies: Gallery grants normally cannot be persisted across process death. */
class SharedUploadSources(private val context: Context, private val maxBytes: Long = MAX_BYTES) {
    private val resolver get() = context.contentResolver
    private val root get() = File(context.filesDir, "shared-uploads")
    private val authority get() = "${context.packageName}.sharedfiles"

    fun stage(source: Uri): Uri {
        require(source.scheme == "content" && !source.authority.isNullOrBlank())
        // ContentResolver strips Android user-ID prefixes while PackageManager may not.
        require('@' !in source.authority!!) { "Cross-profile shared files are not supported." }
        // Do not lend broad media permissions to a sender that did not grant this URI.
        require(context.checkUriPermission(source, Process.myPid(), Process.myUid(), android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED) { "The sharing app did not grant access to this file." }
        val provider = requireNotNull(context.packageManager.resolveContentProvider(source.authority!!, 0)) { "Shared file provider is unavailable." }
        require(provider.applicationInfo?.uid != null && provider.applicationInfo.uid != Process.myUid())
        val mime = resolver.getType(source)
        require(UploadNames.acceptableMime(mime)) { "Share photos or videos." }
        val name = resolver.query(source, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { cursor.getString(it) } else null
        }
        val id = UUID.randomUUID().toString()
        val directory = File(root, id).apply { check(mkdirs()) }
        val file = File(directory, UploadNames.sourceName(name, id, mime))
        try {
            // Bound both disk use and memory, even for a provider that lies about its size.
            val budget = minOf(maxBytes, (context.filesDir.usableSpace - RESERVE_BYTES).coerceAtLeast(0))
            resolver.openInputStream(source).use { input ->
                requireNotNull(input)
                file.outputStream().use { output ->
                    val buffer = ByteArray(ContentPartReader.STREAM_BUFFER_BYTES)
                    var total = 0L
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        require(total <= budget) { "Not enough space to import this file." }
                        output.write(buffer, 0, count)
                    }
                }
            }
            File(root, "$id.mime").writeText(mime!!)
            return FileProvider.getUriForFile(context, authority, file)
        } catch (error: Exception) {
            File(root, "$id.mime").delete()
            directory.deleteRecursively()
            throw error
        }
    }

    fun mime(uri: Uri): String? = ownedFile(uri)?.let { file ->
        runCatching { File(root, "${file.parentFile!!.name}.mime").readText().takeIf(UploadNames::acceptableMime) }.getOrNull()
    }

    /** Recover abandoned preparation files after process death without touching queued sources. */
    fun pruneUnused(used: Set<String>, now: Long = System.currentTimeMillis()) {
        val protected = used.mapNotNull { ownedFile(Uri.parse(it))?.parentFile?.name }.toSet()
        root.listFiles()?.filter { it.isDirectory && it.name !in protected && now - it.lastModified() > 24L * 60 * 60 * 1000 }
            ?.forEach { directory ->
                File(root, "${directory.name}.mime").delete()
                directory.deleteRecursively()
            }
    }

    fun owns(uri: Uri): Boolean = ownedFile(uri) != null

    fun release(uri: Uri): Boolean {
        val file = ownedFile(uri) ?: return false
        File(root, "${file.parentFile!!.name}.mime").delete()
        file.delete()
        file.parentFile?.delete()
        return true
    }

    private fun ownedFile(uri: Uri): File? {
        if (uri.scheme != "content" || uri.authority != authority) return null
        val parts = uri.pathSegments
        if (parts.size != 3 || parts[0] != "shared" || !parts[1].matches(Regex("[a-f0-9-]{36}"))) return null
        val directory = File(root, parts[1]).canonicalFile
        val file = File(directory, parts[2]).canonicalFile
        return file.takeIf { it.parentFile == directory && directory.parentFile == root.canonicalFile }
    }

    companion object {
        private const val MAX_BYTES = 2L * 1024 * 1024 * 1024
        private const val RESERVE_BYTES = 64L * 1024 * 1024
    }
}
