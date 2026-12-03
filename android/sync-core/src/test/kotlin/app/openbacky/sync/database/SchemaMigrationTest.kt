package app.openbacky.sync.database

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import app.openbacky.sync.state.SyncEnvironment
import app.openbacky.sync.state.UploadJob
import app.openbacky.sync.state.UploadJobState
import app.openbacky.sync.state.sampleJob
import app.openbacky.sync.testContext
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.UUID

@RunWith(RobolectricTestRunner::class)
class SchemaMigrationTest {
    private fun memory() = SyncEnvironment.inMemory(testContext())

    @Test fun schema7BackfillsSourceIndexAndKeepsResumableJobsAcrossReopen() {
        val name="source-index-${UUID.randomUUID()}.db"
        val path=testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        val schema=org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/7.json").readText()).getJSONObject("database")
        val source=sampleJob().source.encode()
        SQLiteDatabase.openOrCreateDatabase(path,null).use { db ->
            val entities=schema.getJSONArray("entities")
            for(i in 0 until entities.length()) {
                val e=entities.getJSONObject(i);val table=e.getString("tableName")
                db.execSQL(e.getString("createSql").replace("\${TABLE_NAME}",table))
                val indexes=e.optJSONArray("indices") ?: org.json.JSONArray()
                for(j in 0 until indexes.length())db.execSQL(indexes.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}",table))
            }
            for((id,key,org) in listOf(Triple("auto","external:10001",null),Triple("picked","picked:p",org.json.JSONObject().put("localSource",source).toString()),Triple("broken","picked:b","{bad"))) {
                db.execSQL("INSERT INTO upload_jobs(id,mediaKey,sourceSignature,state,confirmedOffset,size,attempts,createdAt,updatedAt,organization) VALUES(?,?,?,'UPLOADING_PARTS',4,8,0,1,1,?)",arrayOf(id,key,source,org))
            }
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT INTO room_master_table VALUES(42,?)",arrayOf(schema.getString("identityHash")));db.version=7
        }
        repeat(2) { SyncEnvironment.onFile(testContext(),name).use { env -> runBlocking {
            assertEquals(setOf("auto","picked"),env.database.jobs().localCandidates("external:10001",source).map { it.id }.toSet())
            assertEquals(4L,env.database.jobs().get("picked")!!.confirmedOffset)
            assertNull(env.database.jobs().get("broken")!!.localSourceSignature)
            assertEquals(8,env.database.openHelper.readableDatabase.version)
        } } }
        testContext().deleteDatabase(name)
    }

    @Test
    fun emptyDatabaseCreatesSchema1() {
        memory().use { env ->
            runBlocking {
                val names: Set<String> = tableNames(env.database)
                SyncDatabaseMigrations.validateSchema1(names)
                assertEquals(8, SyncDatabaseMigrations.VERSION)
                assertEquals(7, SyncDatabaseMigrations.ALL.size)
                env.repository.enqueue(sampleJob(state = UploadJobState.QUEUED))
                assertEquals(1, env.repository.listJobs().jobs.size)
            }
        }
    }

    @Test
    fun schema1FileMigratesToSchema3WithoutLosingRows() {
        val name = "openbacky-schema1-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        val path = testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        SQLiteDatabase.openOrCreateDatabase(path, null).use { db ->
            SCHEMA_1_SQL.forEach(db::execSQL)
            db.execSQL(
                "INSERT INTO media_records VALUES('external','10001','content://media/external/images/media/10001',7,1,4,'image/jpeg',NULL,'ACCESSIBLE',1)",
            )
            db.execSQL(
                "INSERT INTO upload_jobs VALUES('pending-1','external:10001','sig','UPLOADING_PARTS',4194304,12582912,'image/jpeg',0,NULL,NULL,NULL,NULL,NULL,NULL,NULL,1,1,NULL)",
            )
            db.version = 1
        }
        SyncEnvironment.onFile(testContext(), name).use { env ->
            runBlocking {
                val record = requireNotNull(env.repository.getMediaRecord("external", "10001"))
                assertNull(record.displayName)
                assertEquals("content://media/external/images/media/10001", record.uri)
                val job = env.database.jobs().get("pending-1")
                assertEquals(4_194_304L, job?.confirmedOffset)
                assertEquals("UPLOADING_PARTS", job?.state)
                env.repository.upsertMediaRecord(record.copy(volume = "picked", mediaId = "p1", displayName = "Trip.pdf"))
                assertEquals("Trip.pdf", env.repository.getMediaRecord("picked", "p1")?.displayName)
            }
        }
    }

    @Test
    fun schema2UpgradePreservesSettingsAndPendingDestinations() {
        val name = "openbacky-schema2-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        val path = testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        val schema = org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/2.json").readText()).getJSONObject("database")
        SQLiteDatabase.openOrCreateDatabase(path, null).use { db ->
            val entities = schema.getJSONArray("entities")
            for (i in 0 until entities.length()) {
                val entity = entities.getJSONObject(i)
                db.execSQL(entity.getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
                val indices = entity.optJSONArray("indices") ?: org.json.JSONArray()
                for (j in 0 until indices.length()) db.execSQL(indices.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
            }
            db.execSQL("INSERT INTO sync_settings VALUES('local',1,0,'image,video',NULL,'saved-parent','unmetered',123,0,1)")
            db.execSQL("INSERT INTO upload_jobs VALUES('pending','external:1','sig','UPLOADING_PARTS',4,8,'image/jpeg',0,NULL,NULL,'saved-parent',NULL,NULL,NULL,NULL,1,1,NULL)")
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT INTO room_master_table VALUES(42,?)", arrayOf(schema.getString("identityHash")))
            db.version = 2
        }
        SyncEnvironment.onFile(testContext(), name).use { env -> runBlocking {
            val settings = env.repository.getSettings()
            assertTrue(settings.enabled)
            assertEquals("saved-parent", settings.destination?.parentId)
            assertEquals(123L, settings.baselineAt)
            assertNull(settings.sourceFolders)
            assertFalse(settings.preserveFolders)
            assertFalse(settings.createAlbums)
            val job = env.database.jobs().get("pending")!!
            assertEquals(4L, job.confirmedOffset)
            assertTrue(job.destinationConfigured)
            assertNull(job.organization)
        } }
    }

    @Test
    fun schema3UpgradeKeepsPendingFolderJobsAndAcceptsAlbumTargets() {
        val name = "openbacky-schema3-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        val path = testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        val schema = org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/3.json").readText()).getJSONObject("database")
        SQLiteDatabase.openOrCreateDatabase(path, null).use { db ->
            val entities = schema.getJSONArray("entities")
            for (i in 0 until entities.length()) {
                val entity = entities.getJSONObject(i)
                db.execSQL(entity.getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
                val indices = entity.optJSONArray("indices") ?: org.json.JSONArray()
                for (j in 0 until indices.length()) db.execSQL(indices.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
            }
            db.execSQL("INSERT INTO upload_jobs(id,mediaKey,sourceSignature,state,confirmedOffset,size,mime,attempts,destinationParentId,createdAt,updatedAt,destinationConfigured) VALUES('pending','picked:1',?,'UPLOADING_PARTS',4,8,'image/jpeg',0,'saved-parent',1,1,1)", arrayOf(sampleJob().source.encode()))
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT INTO room_master_table VALUES(42,?)", arrayOf(schema.getString("identityHash")))
            db.version = 3
        }
        SyncEnvironment.onFile(testContext(), name).use { env -> runBlocking {
            val job = env.database.jobs().get("pending")!!.toModel()
            assertEquals(4L, job.confirmedOffset)
            assertEquals(app.openbacky.sync.state.SyncDestination(null, "saved-parent"), job.destination)
            env.repository.enqueue(sampleJob(id = "album", state = UploadJobState.QUEUED).copy(destination = app.openbacky.sync.state.SyncDestination(null, null, albumShareId = "share-1")))
            assertEquals("share-1", env.repository.getJob("album")?.destination?.albumShareId)
        } }
    }

    @Test
    fun schema4UpgradeAddsEmptyDisplayCacheAndPreservesPendingJobsAcrossReopen() {
        val name = "openbacky-schema4-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        val path = testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        val schema = org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/4.json").readText()).getJSONObject("database")
        SQLiteDatabase.openOrCreateDatabase(path, null).use { db ->
            val entities = schema.getJSONArray("entities")
            for (i in 0 until entities.length()) {
                val entity = entities.getJSONObject(i)
                db.execSQL(entity.getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
                val indices = entity.optJSONArray("indices") ?: org.json.JSONArray()
                for (j in 0 until indices.length()) db.execSQL(indices.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}", entity.getString("tableName")))
            }
            db.execSQL("INSERT INTO upload_jobs(id,mediaKey,sourceSignature,state,confirmedOffset,size,mime,attempts,destinationParentId,createdAt,updatedAt,destinationConfigured) VALUES('pending','picked:1',?,'UPLOADING_PARTS',4,8,'image/jpeg',0,'saved-parent',1,1,1)", arrayOf(sampleJob().source.encode()))
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT INTO room_master_table VALUES(42,?)", arrayOf(schema.getString("identityHash")))
            db.version = 4
        }
        repeat(2) { SyncEnvironment.onFile(testContext(), name).use { env -> runBlocking {
            val job = env.repository.getJob("pending")!!
            assertEquals(4L, job.confirmedOffset); assertEquals("saved-parent", job.destination?.parentId)
            assertTrue(tableNames(env.database).contains("device_status_cache"))
            assertTrue(env.database.deviceStatuses().get("account", "https://example.com", "session", listOf("picked:1"), 0, 0, Long.MAX_VALUE).isEmpty())
        } } }
    }

    @Test fun schema6UpgradeKeepsMatchingResultsAndAddsEmptyFingerprintAndCatalogCaches() {
        val name="matching-v7-${UUID.randomUUID()}.db";val path=testContext().getDatabasePath(name).apply{parentFile?.mkdirs()}
        val schema=org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/6.json").readText()).getJSONObject("database")
        SQLiteDatabase.openOrCreateDatabase(path,null).use { db ->
            val entities=schema.getJSONArray("entities")
            for(i in 0 until entities.length()){val e=entities.getJSONObject(i);db.execSQL(e.getString("createSql").replace("\${TABLE_NAME}",e.getString("tableName")));val indices=e.optJSONArray("indices")?:org.json.JSONArray();for(j in 0 until indices.length())db.execSQL(indices.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}",e.getString("tableName")))}
            db.execSQL("INSERT INTO backup_match_results VALUES('account','https://example.com','session','external:1','revision',NULL,NULL,'candidate',100)")
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)");db.execSQL("INSERT INTO room_master_table VALUES(42,?)",arrayOf(schema.getString("identityHash")));db.version=6
        }
        repeat(2){SyncEnvironment.onFile(testContext(),name).use { env -> runBlocking {
            assertEquals(1,env.database.backupMatches().list("account","https://example.com","session").size)
            assertTrue(env.database.matchingCache().fingerprints("account","https://example.com","session").isEmpty());assertNull(env.database.matchingCache().catalog("account","https://example.com","session"))
        } } };testContext().deleteDatabase(name)
    }

    @Test fun schema5UpgradePreservesJobsAndDisplayHintsAndAddsMatchingResults() {
        val name="matching-migration-${UUID.randomUUID()}.db"
        val path=testContext().getDatabasePath(name).apply { parentFile?.mkdirs() }
        val schema=org.json.JSONObject(java.io.File("schemas/app.openbacky.sync.database.SyncDatabase/5.json").readText()).getJSONObject("database")
        SQLiteDatabase.openOrCreateDatabase(path,null).use { db ->
            val entities=schema.getJSONArray("entities")
            for(i in 0 until entities.length()) {
                val e=entities.getJSONObject(i);db.execSQL(e.getString("createSql").replace("\${TABLE_NAME}",e.getString("tableName")))
                val indices=e.optJSONArray("indices")?:org.json.JSONArray()
                for(j in 0 until indices.length())db.execSQL(indices.getJSONObject(j).getString("createSql").replace("\${TABLE_NAME}",e.getString("tableName")))
            }
            db.execSQL("INSERT INTO upload_jobs(id,mediaKey,sourceSignature,state,confirmedOffset,size,mime,attempts,createdAt,updatedAt,destinationConfigured) VALUES('pending','picked:1',?,'UPLOADING_PARTS',4,8,'image/jpeg',0,1,1,0)",arrayOf(sampleJob().source.encode()))
            db.execSQL("INSERT INTO device_status_cache VALUES('account','https://example.com','session','picked:1','revision','receipt','not-backed-up',NULL,100)")
            db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            db.execSQL("INSERT INTO room_master_table VALUES(42,?)",arrayOf(schema.getString("identityHash")));db.version=5
        }
        repeat(2){SyncEnvironment.onFile(testContext(),name).use { env -> runBlocking {
            assertEquals(4L,env.repository.getJob("pending")!!.confirmedOffset)
            assertEquals(1,env.database.deviceStatuses().get("account","https://example.com","session",listOf("picked:1"),0,0,1000).size)
            assertTrue(env.database.backupMatches().list("account","https://example.com","session").isEmpty())
        } } }
        testContext().deleteDatabase(name)
    }

    @Test
    fun reopenSchema1IsDestructiveSafeAndKeepsPendingJobs() {
        val name = "openbacky-schema-${UUID.randomUUID()}.db"
        testContext().deleteDatabase(name)
        SyncEnvironment.onFile(testContext(), name).use { env ->
            runBlocking {
                env.repository.enqueue(sampleJob(id = "pending-1", state = UploadJobState.QUEUED))
                SyncDatabaseMigrations.validateSchema1(tableNames(env.database))
            }
        }
        SyncEnvironment.onFile(testContext(), name).use { restored ->
            runBlocking {
                SyncDatabaseMigrations.validateSchema1(tableNames(restored.database))
                val jobs: List<UploadJob> = restored.repository.actionableQueue()
                assertEquals(listOf("pending-1"), jobs.map { it.id })
                assertEquals(UploadJobState.QUEUED, jobs.single().state)
            }
        }
    }

    @Test
    fun openSchema1MigrationObjectIsDestructiveSafe() {
        memory().use { env ->
            runBlocking {
                val names: Set<String> = tableNames(env.database)
                SyncDatabaseMigrations.validateSchema1(names)
                assertTrue(names.containsAll(REQUIRED_TABLES))
            }
        }
    }

    @Test
    fun factoryDoesNotEnableDestructiveFallback() {
        val source = java.io.File("src/main/kotlin/app/openbacky/sync/database/SyncDatabase.kt").readText()
        assertFalse(source.contains("fallbackToDestructiveMigration"))
        val migrations = java.io.File("src/main/kotlin/app/openbacky/sync/database/SyncDatabaseMigrations.kt").readText()
        assertTrue(migrations.contains("Destructive fallback is intentionally omitted"))
    }
}

private val REQUIRED_TABLES: Set<String> = setOf(
    "sync_profiles", "sync_settings", "media_records", "upload_jobs", "sync_runs",
)

/** Verbatim from schemas/…/1.json so the upgrade test starts from the shipped schema. */
private val SCHEMA_1_SQL: List<String> = listOf(
    "CREATE TABLE IF NOT EXISTS `sync_profiles` (`id` TEXT NOT NULL, `origin` TEXT NOT NULL, `deviceSessionId` TEXT NOT NULL, `enabled` INTEGER NOT NULL, `createdAt` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `sync_settings` (`id` TEXT NOT NULL, `enabled` INTEGER NOT NULL, `paused` INTEGER NOT NULL, `mediaTypes` TEXT NOT NULL, `destinationConnectorId` TEXT, `destinationParentId` TEXT, `constraints` TEXT NOT NULL, `baselineAt` INTEGER, `includeExisting` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS `media_records` (`volume` TEXT NOT NULL, `mediaId` TEXT NOT NULL, `uri` TEXT NOT NULL, `generation` INTEGER, `dateModified` INTEGER NOT NULL, `size` INTEGER NOT NULL, `mime` TEXT, `bucket` TEXT, `observedState` TEXT NOT NULL, `updatedAt` INTEGER NOT NULL, PRIMARY KEY(`volume`, `mediaId`))",
    "CREATE TABLE IF NOT EXISTS `upload_jobs` (`id` TEXT NOT NULL, `mediaKey` TEXT NOT NULL, `sourceSignature` TEXT NOT NULL, `state` TEXT NOT NULL, `confirmedOffset` INTEGER NOT NULL, `size` INTEGER NOT NULL, `mime` TEXT, `attempts` INTEGER NOT NULL, `nextAttemptAt` INTEGER, `destinationConnectorId` TEXT, `destinationParentId` TEXT, `entryId` TEXT, `errorCode` TEXT, `claimedBy` TEXT, `claimedAt` INTEGER, `createdAt` INTEGER NOT NULL, `updatedAt` INTEGER NOT NULL, `completedAt` INTEGER, PRIMARY KEY(`id`))",
    "CREATE INDEX IF NOT EXISTS `index_upload_jobs_mediaKey` ON `upload_jobs` (`mediaKey`)",
    "CREATE INDEX IF NOT EXISTS `index_upload_jobs_state` ON `upload_jobs` (`state`)",
    "CREATE INDEX IF NOT EXISTS `index_upload_jobs_claimedBy` ON `upload_jobs` (`claimedBy`)",
    "CREATE INDEX IF NOT EXISTS `index_upload_jobs_mediaKey_sourceSignature` ON `upload_jobs` (`mediaKey`, `sourceSignature`)",
    "CREATE TABLE IF NOT EXISTS `sync_runs` (`id` TEXT NOT NULL, `reason` TEXT NOT NULL, `startedAt` INTEGER NOT NULL, `finishedAt` INTEGER, `discovered` INTEGER NOT NULL, `queued` INTEGER NOT NULL, `completed` INTEGER NOT NULL, `failed` INTEGER NOT NULL, `blocked` INTEGER NOT NULL, `sanitizedOutcome` TEXT, PRIMARY KEY(`id`))",
    "CREATE TABLE IF NOT EXISTS room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)",
    "INSERT OR REPLACE INTO room_master_table (id,identity_hash) VALUES(42, '6ad0b72f9b9c5003b889137aa9b45e5c')",
)

private fun tableNames(database: SyncDatabase): Set<String> {
    val names: MutableSet<String> = linkedSetOf()
    val cursor: Cursor = database.query("SELECT name FROM sqlite_master WHERE type = 'table'", emptyArray())
    cursor.use {
        while (it.moveToNext()) names += it.getString(0)
    }
    return names
}
