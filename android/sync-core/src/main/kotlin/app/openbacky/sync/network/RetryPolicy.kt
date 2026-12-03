package app.openbacky.sync.network

data class HttpTimeouts(
    val connectMs: Int,
    val readMs: Int,
    val transferReadMs: Int,
) {
    companion object {
        val DEFAULT: HttpTimeouts = HttpTimeouts(connectMs = 15_000, readMs = 30_000, transferReadMs = 120_000)
    }
}

data class RetryPolicy(
    val maxAttempts: Int,
    val baseDelayMs: Long,
    val jitter: Double,
) {
    init {
        require(maxAttempts >= 1) { "maxAttempts" }
        require(baseDelayMs >= 0) { "baseDelayMs" }
        require(jitter in 0.0..1.0) { "jitter" }
    }

    fun delayMs(attempt: Int, random: () -> Double): Long {
        val shift: Int = (attempt - 1).coerceIn(0, 3)
        val base: Long = (baseDelayMs shl shift)
        if (jitter == 0.0) return base
        val spread: Long = (base * jitter).toLong()
        val sample: Double = random().coerceIn(0.0, 1.0)
        return (base - spread) + (spread * 2 * sample).toLong()
    }

    companion object {
        val DEFAULT: RetryPolicy = RetryPolicy(maxAttempts = 4, baseDelayMs = 500, jitter = 0.2)
        val NONE: RetryPolicy = RetryPolicy(maxAttempts = 1, baseDelayMs = 0, jitter = 0.0)
    }
}
