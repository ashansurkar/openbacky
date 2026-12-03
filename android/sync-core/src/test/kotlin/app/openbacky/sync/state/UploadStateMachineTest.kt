package app.openbacky.sync.state

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.InputStream

class UploadStateMachineTest {
    @Test
    fun coversEveryAllowedAndForbiddenTransition() {
        val allowed: Map<UploadJobState, Set<UploadJobState>> = UploadStateMachine.ALLOWED
        assertEquals(UploadJobState.entries.toSet(), allowed.keys)
        for (from in UploadJobState.entries) {
            for (to in UploadJobState.entries) {
                val permitted: Boolean = to in (allowed[from] ?: emptySet())
                if (permitted) {
                    UploadStateMachine.requireTransition(from, to)
                    assertTrue(UploadStateMachine.canTransition(from, to))
                } else {
                    try {
                        UploadStateMachine.requireTransition(from, to)
                        fail("expected forbidden $from -> $to")
                    } catch (error: InvalidTransitionException) {
                        assertEquals(from, error.from)
                        assertEquals(to, error.to)
                        assertEquals("SYNC_INVALID_TRANSITION", error.code)
                    }
                    assertFalse(UploadStateMachine.canTransition(from, to))
                }
            }
        }
    }

    @Test
    fun matchesLockedRoomStateFixture() {
        val json: String = fixture("room-state.json")
        val fixtureAllowed: Map<String, Set<String>> = parseAllowedTransitions(json)
        val kotlinAllowed: Map<String, Set<String>> = UploadStateMachine.ALLOWED.mapKeys { it.key.name }
            .mapValues { it.value.map { state -> state.name }.toSet() }
        assertEquals(fixtureAllowed, kotlinAllowed)
        assertTrue(json.contains("\"forbiddenIdentity\": [\"filesystemPath\"]") || json.contains("\"filesystemPath\""))
    }
}

internal fun fixture(name: String): String {
    val stream: InputStream = checkNotNull(UploadStateMachineTest::class.java.getResourceAsStream("/$name")) {
        "missing test resource $name"
    }
    return stream.bufferedReader().use { it.readText() }
}

internal fun parseAllowedTransitions(json: String): Map<String, Set<String>> {
    val section: String = json.substringAfter("\"allowedTransitions\"").substringBefore("\"sourceSignature\"")
    val matches: Sequence<MatchResult> = Regex("\"([A-Z_]+)\":\\s*\\[(.*?)\\]", setOf(RegexOption.DOT_MATCHES_ALL)).findAll(section)
    return matches.associate { match ->
        val dest: Set<String> = Regex("\"([A-Z_]+)\"").findAll(match.groupValues[2]).map { it.groupValues[1] }.toSet()
        match.groupValues[1] to dest
    }
}
