package app.openbacky.android

import org.junit.Assert.*
import org.junit.Test

class AppLinkPolicyTest {
    private val token = "A".repeat(43)
    private val fragment = "magic=$token&client=android"

    @Test fun browserIntentPreservesSignInTokenInWebViewFragment() {
        assertEquals("https://app.openbacky.com/login#$fragment", AppLinkPolicy.hostedUrl("openbacky://app/login?$fragment"))
    }

    @Test fun emailAppLinkAndLegacySchemeKeepTheirFragments() {
        val email = "https://app.openbacky.com/login#$fragment"
        assertEquals(email, AppLinkPolicy.hostedUrl(email))
        assertEquals(email, AppLinkPolicy.hostedUrl("openbacky://app/login#$fragment"))
    }

    @Test fun nativeNotificationRoutesStillOpen() {
        for (path in listOf("inbox", "device-backup", "device-cleanup", "highlights")) {
            assertEquals("https://app.openbacky.com/$path", AppLinkPolicy.hostedUrl("openbacky://app/$path"))
        }
    }

    @Test fun albumLinksOpenOnlyInAnAppOnHostedOpenBacky() {
        val album = "https://app.openbacky.com/a/$token"
        assertEquals(album, AppLinkPolicy.hostedUrl(album))
        assertNull(AppLinkPolicy.appUrl(album, "https://photos.example"))
    }

    @Test fun queryTokensAreValidatedAndLimitedToLogin() {
        for (query in listOf("magic=short", "magic=$token&magic=$token", "magic=%ZZ", "redirect=https://evil.test")) {
            val result = AppLinkPolicy.hostedUrl("openbacky://app/login?$query")
            assertTrue(result == null || result == "https://app.openbacky.com/login")
        }
        assertEquals("https://app.openbacky.com/inbox", AppLinkPolicy.hostedUrl("openbacky://app/inbox?$fragment"))
        assertEquals("https://app.openbacky.com/login#magic=$token", AppLinkPolicy.hostedUrl("openbacky://app/login?magic=$token&client=other"))
    }

    @Test fun untrustedOriginsAndRoutesAreRejected() {
        for (url in listOf("https://evil.test/login#$fragment", "openbacky://evil/login?$fragment", "openbacky://app/unknown", "openbacky://user@app/login?$fragment", "https://user@app.openbacky.com/login", "https://app.openbacky.com:444/login")) {
            assertNull(url, AppLinkPolicy.hostedUrl(url))
        }
    }

    @Test fun selfHostedServersGetAppRoutesButNeverHostedLinksOrTokens() {
        val origin = "http://192.168.1.20:8080"
        for (path in listOf("inbox", "device-backup", "device-cleanup", "highlights")) {
            assertEquals("$origin/$path", AppLinkPolicy.appUrl("openbacky://app/$path", origin))
        }
        assertEquals("$origin/login", AppLinkPolicy.appUrl("openbacky://app/login?$fragment", origin))
        assertEquals("$origin/login", AppLinkPolicy.appUrl("openbacky://app/login#$fragment", origin))
        assertEquals("https://files.example.com/inbox", AppLinkPolicy.appUrl("openbacky://app/inbox", "https://files.example.com/"))
        assertNull(AppLinkPolicy.appUrl("https://app.openbacky.com/login#$fragment", origin))
        assertNull(AppLinkPolicy.appUrl("openbacky://app/unknown", origin))
        assertNull(AppLinkPolicy.appUrl("$origin/login", origin))
    }
}
