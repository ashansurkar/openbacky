package app.openbacky.sync.state

class InvalidTransitionException(
    val from: UploadJobState,
    val to: UploadJobState,
) : IllegalStateException("Forbidden upload transition: ${from.name} -> ${to.name}") {
    val code: String = "SYNC_INVALID_TRANSITION"
}

object UploadStateMachine {
    val ALLOWED: Map<UploadJobState, Set<UploadJobState>> = mapOf(
        UploadJobState.DISCOVERED to setOf(
            UploadJobState.QUEUED, UploadJobState.CANCELLED, UploadJobState.BLOCKED_PERMISSION,
        ),
        UploadJobState.QUEUED to setOf(
            UploadJobState.WAITING_CONSTRAINTS,
            UploadJobState.BLOCKED_PERMISSION,
            UploadJobState.BLOCKED_AUTH,
            UploadJobState.NEEDS_DESTINATION,
            UploadJobState.CREATING_SESSION,
            UploadJobState.CANCELLED,
        ),
        UploadJobState.WAITING_CONSTRAINTS to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.BLOCKED_PERMISSION to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.BLOCKED_AUTH to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.NEEDS_DESTINATION to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.CREATING_SESSION to setOf(
            UploadJobState.UPLOADING_PARTS,
            UploadJobState.FAILED_RETRYABLE,
            UploadJobState.FAILED_PERMANENT,
            UploadJobState.CANCELLED,
        ),
        UploadJobState.UPLOADING_PARTS to setOf(
            UploadJobState.COMPLETING,
            UploadJobState.FAILED_RETRYABLE,
            UploadJobState.FAILED_PERMANENT,
            UploadJobState.WAITING_CONSTRAINTS,
            UploadJobState.CANCELLED,
        ),
        UploadJobState.COMPLETING to setOf(
            UploadJobState.COMPLETE,
            UploadJobState.FAILED_RETRYABLE,
            UploadJobState.FAILED_PERMANENT,
            UploadJobState.CANCELLED,
        ),
        UploadJobState.COMPLETE to emptySet(),
        UploadJobState.FAILED_RETRYABLE to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.FAILED_PERMANENT to setOf(UploadJobState.QUEUED, UploadJobState.CANCELLED),
        UploadJobState.CANCELLED to emptySet(),
    )

    fun canTransition(from: UploadJobState, to: UploadJobState): Boolean =
        ALLOWED[from]?.contains(to) == true

    fun requireTransition(from: UploadJobState, to: UploadJobState) {
        if (!canTransition(from, to)) throw InvalidTransitionException(from, to)
    }

    fun isTerminal(state: UploadJobState): Boolean =
        state == UploadJobState.COMPLETE || state == UploadJobState.CANCELLED

    fun isInFlight(state: UploadJobState): Boolean = when (state) {
        UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING -> true
        else -> false
    }

    fun isActionable(state: UploadJobState, nextAttemptAt: Long?, nowMillis: Long): Boolean = when (state) {
        UploadJobState.QUEUED, UploadJobState.CREATING_SESSION, UploadJobState.UPLOADING_PARTS, UploadJobState.COMPLETING -> true
        UploadJobState.FAILED_RETRYABLE -> nextAttemptAt == null || nextAttemptAt <= nowMillis
        else -> false
    }
}
