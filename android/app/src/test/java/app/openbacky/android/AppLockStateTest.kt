package app.openbacky.android

import org.junit.Assert.*
import org.junit.Test

class AppLockStateTest {
    @Test fun coldStartCannotExposeAnEnabledAppBeforeAuthentication() {
        val state = AppLockState(true)
        assertTrue(state.locked)
        assertFalse(state.authenticate())
        state.start()
        assertTrue(state.locked)
        assertTrue(state.authenticate())
        assertFalse(state.locked)
    }

    @Test fun returningFromBackgroundRequiresNewAuthentication() {
        val state = AppLockState(true)
        state.start(); state.authenticate(); state.stop()
        assertTrue(state.locked)
        assertFalse(state.authenticate()) // A late callback in the background cannot unlock.
        state.start()
        assertTrue(state.locked)
        state.authenticate()
        assertFalse(state.locked)
    }

    @Test fun cancellationLeavesTheEnabledAppLocked() {
        val state = AppLockState(true)
        state.start(); state.stop(); state.start()
        assertTrue(state.enabled)
        assertTrue(state.locked)
    }

    @Test fun returningAfterPauseWithoutStopStillRequiresAuthentication() {
        val state = AppLockState(true)
        state.start(); state.authenticate(); state.pause()
        assertTrue(state.started)
        assertTrue(state.locked)
        state.start()
        assertTrue(state.locked)
        state.authenticate()
        assertFalse(state.locked)
    }

    @Test fun cancelledCredentialPromptDoesNotImmediatelyReopenOnResume() {
        val state = AppLockState(true)
        state.start(); state.beginAuthentication(); state.pause(true); state.stop(true)
        state.cancelAuthentication(); state.start()
        assertTrue(state.locked)
        assertFalse(state.promptOnResume)
        state.pause(); state.stop(); state.start()
        assertTrue(state.locked)
        assertTrue(state.promptOnResume)
    }

    @Test fun magicLinksWaitForUnlockAndAreDeliveredOnlyOnce() {
        val links = AppLockNavigation()
        val token = "A".repeat(43)
        links.accept("openbacky://app/login?magic=$token&client=android")
        assertNull(links.take(true))
        assertNull(links.take(true))
        assertEquals("https://app.openbacky.com/login#magic=$token&client=android", links.take(false))
        assertNull(links.take(false))
    }

    @Test fun notificationsWaitAndUntrustedLinksCannotReplaceThePendingRoute() {
        val links = AppLockNavigation()
        links.accept("openbacky://app/inbox")
        links.accept("https://evil.test/login#magic=${"A".repeat(43)}")
        assertNull(links.take(true))
        assertEquals("https://app.openbacky.com/inbox", links.take(false))
        assertNull(links.take(false))
    }

    @Test fun enablingProtectsTheNextLaunchAndDisablingPersistsAnUnlockedState() {
        val state = AppLockState(false)
        state.start(); state.configure(true)
        assertFalse(state.locked)
        state.stop(); state.start()
        assertTrue(state.locked)
        state.authenticate(); state.configure(false); state.stop(); state.start()
        assertFalse(state.enabled)
        assertFalse(state.locked)
    }

    @Test fun changedServerCannotInheritAnotherOriginsSetting() {
        val production = "https://app.openbacky.com"
        assertTrue(AppLockOrigin.matches("https://APP.openbacky.com:443/account", production))
        for (url in listOf("https://staging.openbacky.com", "http://app.openbacky.com", "https://app.openbacky.com:444", "https://app.openbacky.com.evil.test", "https://user@app.openbacky.com", "file:///account", "invalid")) {
            assertFalse(url, AppLockOrigin.matches(url, production))
        }
        assertFalse(AppLockOrigin.matches("file:///account", null))
    }
}
