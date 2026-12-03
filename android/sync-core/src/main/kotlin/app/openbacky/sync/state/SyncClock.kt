package app.openbacky.sync.state

fun interface SyncClock {
    fun nowMillis(): Long
}

class SystemSyncClock : SyncClock {
    override fun nowMillis(): Long = System.currentTimeMillis()
}

class FakeSyncClock(initialMillis: Long) : SyncClock {
    @Volatile var millis: Long = initialMillis
    override fun nowMillis(): Long = millis
    fun advance(deltaMillis: Long) { millis += deltaMillis }
    fun set(epochMillis: Long) { millis = epochMillis }
}
