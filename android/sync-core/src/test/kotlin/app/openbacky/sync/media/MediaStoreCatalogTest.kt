package app.openbacky.sync.media

import org.junit.Assert.assertFalse
import org.junit.Test
import java.io.File

class MediaStoreCatalogTest {
    @Test
    fun sourcesDoNotUseFilesystemPathIdentity() {
        val root = File("src/main/kotlin/app/openbacky/sync/media")
        val hits: List<String> = root.walkTopDown()
            .filter { it.isFile && it.extension == "kt" }
            .flatMap { file ->
                file.readLines().mapIndexedNotNull { index, line ->
                    if (line.contains("MediaStore.MediaColumns.DATA") || line.contains("\"_data\"")) {
                        "${file.path}:${index + 1}"
                    } else null
                }
            }
            .toList()
        assertFalse(hits.toString(), hits.isNotEmpty())
    }
}
