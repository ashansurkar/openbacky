package app.openbacky.sync.database

import androidx.room.migration.Migration
import androidx.sqlite.SQLiteConnection

/**
 * Forward-only Room migrations. Schema 1 is created from an empty database.
 * Destructive fallback is intentionally omitted so pending and completed
 * mapping rows cannot be dropped on upgrade.
 */
object SyncDatabaseMigrations {
    const val VERSION: Int = 8
    const val SETTINGS_ROW_ID: String = "local"
    const val MAX_SYNC_RUNS: Int = 50
    const val CANCELLED_RETENTION_MS: Long = 180L * 24 * 60 * 60 * 1000
    const val DB_NAME: String = "openbacky-sync.db"

    /** Schema 2 keeps the user-visible name of files chosen in the in-app picker. */
    val MIGRATION_1_2: Migration = object : Migration(1, 2) {
        override fun migrate(connection: SQLiteConnection) {
            connection.prepare("ALTER TABLE `media_records` ADD COLUMN `displayName` TEXT").use { it.step() }
        }
    }

    val MIGRATION_2_3: Migration = object : Migration(2, 3) {
        override fun migrate(connection: SQLiteConnection) {
            listOf(
                "ALTER TABLE sync_settings ADD COLUMN sourceFolders TEXT",
                "ALTER TABLE sync_settings ADD COLUMN preserveFolders INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE sync_settings ADD COLUMN createAlbums INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE sync_settings ADD COLUMN destinationConfigured INTEGER NOT NULL DEFAULT 0",
                "UPDATE sync_settings SET destinationConfigured=1 WHERE destinationConnectorId IS NOT NULL OR destinationParentId IS NOT NULL",
                "ALTER TABLE upload_jobs ADD COLUMN organization TEXT",
                "ALTER TABLE upload_jobs ADD COLUMN destinationConfigured INTEGER NOT NULL DEFAULT 0",
                "UPDATE upload_jobs SET destinationConfigured=1 WHERE destinationConnectorId IS NOT NULL OR destinationParentId IS NOT NULL",
            ).forEach { sql -> connection.prepare(sql).use { it.step() } }
        }
    }

    /** Schema 4 lets picked uploads target one album; existing jobs keep their folder destination. */
    val MIGRATION_3_4: Migration = object : Migration(3, 4) {
        override fun migrate(connection: SQLiteConnection) {
            listOf(
                "ALTER TABLE upload_jobs ADD COLUMN destinationAlbumId TEXT",
                "ALTER TABLE upload_jobs ADD COLUMN destinationAlbumShareId TEXT",
            ).forEach { sql -> connection.prepare(sql).use { it.step() } }
        }
    }

    /** Add display-only status hints without modifying upload receipts or settings. */
    val MIGRATION_4_5: Migration = object : Migration(4, 5) {
        override fun migrate(connection: SQLiteConnection) {
            connection.prepare("CREATE TABLE IF NOT EXISTS `device_status_cache` (`accountId` TEXT NOT NULL, `origin` TEXT NOT NULL, `deviceSessionId` TEXT NOT NULL, `mediaKey` TEXT NOT NULL, `revision` TEXT NOT NULL, `receiptStamp` TEXT NOT NULL, `state` TEXT NOT NULL, `entryId` TEXT, `checkedAt` INTEGER NOT NULL, PRIMARY KEY(`accountId`, `origin`, `deviceSessionId`, `mediaKey`))").use { it.step() }
        }
    }

    val MIGRATION_5_6: Migration = object : Migration(5, 6) {
        override fun migrate(connection: SQLiteConnection) {
            connection.prepare("CREATE TABLE IF NOT EXISTS `backup_match_results` (`accountId` TEXT NOT NULL, `origin` TEXT NOT NULL, `deviceSessionId` TEXT NOT NULL, `mediaKey` TEXT NOT NULL, `revision` TEXT NOT NULL, `entryId` TEXT, `entryRevision` TEXT, `candidateRevision` TEXT NOT NULL, `checkedAt` INTEGER NOT NULL, PRIMARY KEY(`accountId`, `origin`, `deviceSessionId`, `mediaKey`))").use { it.step() }
        }
    }

    val MIGRATION_6_7: Migration = object : Migration(6,7) {
        override fun migrate(connection:SQLiteConnection) {
            listOf(
                "CREATE TABLE IF NOT EXISTS device_fingerprints (accountId TEXT NOT NULL, origin TEXT NOT NULL, deviceSessionId TEXT NOT NULL, mediaKey TEXT NOT NULL, revision TEXT NOT NULL, fingerprint TEXT NOT NULL, firstDigest TEXT NOT NULL, PRIMARY KEY(accountId,origin,deviceSessionId,mediaKey))",
                "CREATE TABLE IF NOT EXISTS matching_catalogs (accountId TEXT NOT NULL, origin TEXT NOT NULL, deviceSessionId TEXT NOT NULL, revision TEXT NOT NULL, entries TEXT NOT NULL, PRIMARY KEY(accountId,origin,deviceSessionId))",
            ).forEach { sql -> connection.prepare(sql).use { it.step() } }
        }
    }

    val MIGRATION_7_8: Migration = object : Migration(7,8) {
        override fun migrate(connection: SQLiteConnection) {
            listOf(
                "ALTER TABLE upload_jobs ADD COLUMN localSourceSignature TEXT",
                "CREATE INDEX index_upload_jobs_localSourceSignature ON upload_jobs(localSourceSignature)",
                "CREATE TABLE upload_progress_clock (id INTEGER NOT NULL PRIMARY KEY,revision INTEGER NOT NULL)",
                "CREATE TABLE upload_progress_changes (id TEXT NOT NULL PRIMARY KEY,revision INTEGER NOT NULL)",
                "CREATE INDEX index_upload_progress_changes_revision ON upload_progress_changes(revision)"
            ).forEach { sql -> connection.prepare(sql).use { it.step() } }
            connection.prepare("SELECT id,mediaKey,sourceSignature,organization FROM upload_jobs").use { rows ->
                while(rows.step()) {
                    val source = if(rows.getText(1).startsWith("picked:")) runCatching {
                        org.json.JSONObject(if(rows.isNull(3)) "{}" else rows.getText(3)).optString("localSource").takeIf { it.isNotBlank() }
                    }.getOrNull() else rows.getText(2)
                    if(source != null) connection.prepare("UPDATE upload_jobs SET localSourceSignature=? WHERE id=?").use { update ->
                        update.bindText(1,source);update.bindText(2,rows.getText(0));update.step()
                    }
                }
            }
        }
    }

    val ALL: Array<Migration> = arrayOf(MIGRATION_1_2, MIGRATION_2_3, MIGRATION_3_4, MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7, MIGRATION_7_8)

    /**
     * Documents empty → schema 1. Room creates v1 via createAllTables; this is not
     * registered on the production builder.
     */
    val OPEN_SCHEMA_1: Migration = object : Migration(0, 1) {
        override fun migrate(connection: SQLiteConnection) {
            validateSchema1(tableNames(connection))
        }
    }

    fun tableNames(connection: SQLiteConnection): Set<String> {
        val names: MutableSet<String> = linkedSetOf()
        connection.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").use { stmt ->
            while (stmt.step()) names += stmt.getText(0)
        }
        return names
    }

    fun validateSchema1(names: Set<String>) {
        for (table in listOf("sync_profiles", "sync_settings", "media_records", "upload_jobs", "sync_runs")) {
            require(table in names) { "$table missing after schema 1 open" }
        }
    }
}
