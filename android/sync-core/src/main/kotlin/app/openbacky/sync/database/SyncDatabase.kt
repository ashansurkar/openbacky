package app.openbacky.sync.database

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        SyncProfileEntity::class,
        SyncSettingsEntity::class,
        MediaRecordEntity::class,
        UploadJobEntity::class,
        UploadProgressClockEntity::class,
        UploadProgressChangeEntity::class,
        SyncRunEntity::class,
        DeviceStatusCacheEntity::class,
        BackupMatchResultEntity::class,
        DeviceFingerprintEntity::class,
        MatchingCatalogEntity::class,
    ],
    version = SyncDatabaseMigrations.VERSION,
    exportSchema = true,
)
abstract class SyncDatabase : RoomDatabase() {
    abstract fun profiles(): SyncProfileDao
    abstract fun settings(): SyncSettingsDao
    abstract fun media(): MediaRecordDao
    abstract fun jobs(): UploadJobDao
    abstract fun runs(): SyncRunDao
    abstract fun deviceStatuses(): DeviceStatusCacheDao
    abstract fun matchingCache(): MatchingCacheDao
    abstract fun backupMatches(): BackupMatchResultDao
}

object SyncDatabaseFactory {
    fun inMemory(context: Context): SyncDatabase =
        configure(Room.inMemoryDatabaseBuilder(context, SyncDatabase::class.java), allowMainThread = true).build()

    fun onFile(context: Context, name: String, allowMainThread: Boolean = false): SyncDatabase =
        configure(Room.databaseBuilder(context, SyncDatabase::class.java, name), allowMainThread).build()

    fun persistent(context: Context, name: String = SyncDatabaseMigrations.DB_NAME): SyncDatabase =
        onFile(context, name, allowMainThread = false)

    private fun configure(
        builder: RoomDatabase.Builder<SyncDatabase>,
        allowMainThread: Boolean,
    ): RoomDatabase.Builder<SyncDatabase> =
        builder
            .addMigrations(*SyncDatabaseMigrations.ALL)
            .addCallback(object : RoomDatabase.Callback() {
                override fun onOpen(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                    UploadProgressJournal.install { db.execSQL(it) }
                }
                override fun onOpen(connection: androidx.sqlite.SQLiteConnection) {
                    UploadProgressJournal.install { sql -> connection.prepare(sql).use { it.step() } }
                }
            })
            .apply { if (allowMainThread) allowMainThreadQueries() }
}
