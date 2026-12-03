package app.openbacky.sync.state

import android.content.Context
import app.openbacky.sync.auth.DeviceCredentialStore
import app.openbacky.sync.auth.InMemoryDeviceCredentialStore
import app.openbacky.sync.database.SyncDatabase
import app.openbacky.sync.database.SyncDatabaseFactory
import app.openbacky.sync.scheduler.FakeSyncScheduler

/** In-memory Room + fakes for later slices and JVM tests. */
class SyncEnvironment(
    val database: SyncDatabase,
    val repository: SyncRepository,
    val clock: FakeSyncClock,
    val scheduler: FakeSyncScheduler,
    val credentials: DeviceCredentialStore,
) : AutoCloseable {
    override fun close() { database.close() }

    companion object {
        fun inMemory(
            context: Context,
            clock: FakeSyncClock = FakeSyncClock(1_789_718_000_000L),
            credentials: DeviceCredentialStore = InMemoryDeviceCredentialStore(),
        ): SyncEnvironment = wrap(SyncDatabaseFactory.inMemory(context), clock, credentials)

        fun onFile(
            context: Context,
            name: String,
            clock: FakeSyncClock = FakeSyncClock(1_789_718_000_000L),
            credentials: DeviceCredentialStore = InMemoryDeviceCredentialStore(),
        ): SyncEnvironment = wrap(SyncDatabaseFactory.onFile(context, name, allowMainThread = true), clock, credentials)

        private fun wrap(
            database: SyncDatabase,
            clock: FakeSyncClock,
            credentials: DeviceCredentialStore,
        ): SyncEnvironment {
            val scheduler: FakeSyncScheduler = FakeSyncScheduler(clock)
            val repository = SyncRepository(
                database = database,
                clock = clock,
                scheduler = scheduler,
                credentials = credentials,
            )
            return SyncEnvironment(database, repository, clock, scheduler, credentials)
        }
    }
}
