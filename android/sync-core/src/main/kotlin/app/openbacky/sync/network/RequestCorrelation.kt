package app.openbacky.sync.network

import java.util.ArrayDeque
import java.util.UUID

/** Bounded recent request IDs for diagnostics. Never stores paths, tokens, or bodies. */
object RequestCorrelation {
    const val LIMIT: Int = 20

    private val lock = Any()
    private val ids: ArrayDeque<String> = ArrayDeque()

    fun next(): String {
        val id: String = UUID.randomUUID().toString()
        remember(id)
        return id
    }

    fun remember(id: String) {
        if (id.isBlank()) return
        synchronized(lock) {
            ids.addLast(id)
            while (ids.size > LIMIT) ids.removeFirst()
        }
    }

    fun recent(): List<String> = synchronized(lock) { ids.toList() }

    fun clear() { synchronized(lock) { ids.clear() } }
}
