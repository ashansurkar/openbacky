# Authentication

Updated October 26, 2026.

openBacky has two authentication modes. Self-hosted Bun uses its existing setup key, email/password accounts, administrator resets and hashed sessions. Hosted Cloudflare uses first-party email OTP sent through Resend. The existing `AUTH_PROVIDER=magic` setting and `magic` session rows remain the hosted provider identifier so existing sessions stay valid.

## Self-hosted administrator reset

`SETUP_TOKEN` also resets a forgotten administrator password: `POST /api/auth/admin-reset`, offered on the
sign-in page as **Forgot administrator password?** while `/api/auth/status` returns `adminReset: true`.

- It runs only after the owner exists, with a key of at least 24 characters, and only on the public
  listener. The plain-HTTP home listener returns 404 and never offers it, so the key never crosses the
  home network unencrypted.
- A wrong key and an unknown or non-administrator email get the same 401, so the form can't be used to
  find accounts. Members are reset by an administrator in **Users**.
- Failures share one budget of 5 per 15 minutes. Behind a proxy every request has the same address, so a
  per-address limit would let reset attempts lock everyone out of sign-in, which keeps its own limit.
- One transaction replaces the password, clears `must_change_password` and deletes the account's browser
  sessions; the response signs the administrator in. Paired phones stay paired, as with other password
  changes.
- Each key value works once, ever: creating the owner or one reset records its SHA-256 in `setup_keys`
  (schema 55) in the same transaction, and a recorded key is refused after restarts too. The next reset
  needs a new `SETUP_TOKEN` and a restart. Until an unused key is used, anyone holding it can take over an
  administrator account.
- Upgrading from schema 54 or earlier with an owner leaves an `earlier-release` marker. At the next start
  the server records whatever key is set as used and removes the marker, so a key left over from setup on
  an older release can't reset anything.
- Restoring a schema-55 backup taken before a key was used makes that key work again, so operators should
  remove a key once it's used.

Hosted openBacky signs in with email codes and has no administrator password to reset, so the Worker has no
matching route. This
difference is deliberate.

## Better Auth compatibility core

The first Better Auth slice uses pinned `better-auth@1.7.13` behind the existing
application routes in both runtimes. `server/authentication.ts` maps existing
users, password credentials and hashed sessions into Better Auth's adapter API.
It owns credential sign-in, session creation, session lookup and logout.
Existing setup, administrator reset, password change, signup/household creation,
OTP challenges, outstanding links and Play review policy still guard those
operations. The existing response serializers remain the only public user shape.

No schema or account/password conversion is needed: user IDs, password hashes,
session rows, cookie name, flags and fixed seven-day lifetime remain unchanged.
Existing sessions work across deployment/restart, and existing revocation queries
still delete the authoritative rows. There is no session cache or sliding expiry.
Password sign-in uses a private compatibility plugin so older accepted email
addresses retain access. Existing scrypt and Worker PBKDF2 hashing remain in use.

The adapter supports only the operations required by existing capabilities.
Unsupported model writes, bulk operations and interactive transactions fail
closed. Each supported session mutation is one atomic SQL statement. Existing
account/password/household transactions remain in their original policy layer;
the self-hosted synchronous commit-time authorization checks use the adapter's
same live-session predicate. D1 retains provider and household checks.

Better Auth's generic HTTP handler is deliberately not mounted. Its default
signup, password reset, account linking, Google and other generic routes are
unavailable. The optional passkey slice below exposes only its allowlisted routes.
The compatibility core uses a private per-instance framework secret and accepts
no external framework session cookies. Passkey ceremonies use a separate signed
challenge cookie and the stable secret described below. Application cookies
remain opaque random tokens validated against hashed database rows. Google OAuth
still requires a separate implementation slice.
No provider credential is required by the compatibility core.

The existing OTP implementation remains the verification policy because its
independent request secret, bounded atomic attempts and one-winner redemption
must survive migration; it is not replaced by a default email-only OTP lookup.
It establishes authenticated sessions through Better Auth after verification.
Native backup-only device credentials, guest/public access and Android app lock
retain their separate contracts. The sign-in UI and API request shapes do not
change.

## Hosted email codes

`POST /api/auth/code` accepts `{email, purpose: "signin" | "signup", returnTo}` and returns the same acknowledgement shape for every account state: `{ok, challenge, expiresIn: 600, resendAfter: 60}`. `purpose` is only a hint kept for older clients; the account state decides the email. An active account receives a sign-in code. An address with no account receives a new-account code, which creates the household when verified (verification returns 201 with `created: true`; if the account appeared meanwhile, the code signs in with 200). A disabled account, or one without a household, receives a notice with no code, link or token. Because every valid address gets an email, the browser can say a message was sent without revealing whether an account exists; only the inbox owner learns that. An operator-set `ALLOWD_USER` still excludes other new addresses, and those receive nothing. The retired request endpoints `/api/auth/magic` and `/api/auth/signup` return 410 with reload instructions, so cached link-only clients do not silently receive codes they cannot enter.

The user enters a six-digit code in the app or browser that requested it. No Android/browser flag, email-link callback or app handoff is needed. Hosted sign-in has one entry (Continue with email, Google, passkey) for existing and new accounts; `/signup` shows the same screen. A likely common-domain typo is offered once before sending. After the resend cooldown, the code screen suggests checking spam and offers Google. The UI supports paste, leading zeros, `autocomplete="one-time-code"`, a numeric keyboard, errors, a resend cooldown and changing email. The pending request (never the entered code) is retained in tab session storage for up to ten minutes, so a reload can restore code entry. It is removed on success or when changing email/mode. If tab storage is unavailable, entry still works until the document is reloaded.

Each code lasts ten minutes and permits five total verification attempts. `POST /api/auth/code/verify` accepts `{challenge, code}`. D1 stores SHA-256 of the independent random 256-bit challenge and SHA-256 of `challenge:code`; it never stores the raw challenge or code. The separate secret prevents offline enumeration of the six-digit hash from a database copy alone. Attempts increment atomically before comparison; redemption atomically removes the record, so concurrent verification creates at most one session. Disabled accounts are checked again before session creation. Disabling a member removes their outstanding code requests.

Requests have a global per-email cooldown of one minute and a maximum of five requests per fifteen minutes across IPs. The Worker also limits each IP to ten sends and thirty verification requests per fifteen minutes. Every account state uses the same limits and receives a fresh challenge.

When the Worker has `TURNSTILE_SECRET_KEY` and `TURNSTILE_SITE_KEY` (one invisible Turnstile widget, created in the Cloudflare dashboard, covers both `app.openbacky.com` and `staging.openbacky.com`; production's public site key lives in `infra/production-config.ts` and its secret is set by hand on the Worker; staging takes both from the Gitea values `STAGING_TURNSTILE_SITE_KEY` and `STAGING_TURNSTILE_SECRET_KEY`), `/api/auth/status` returns the public `turnstileSiteKey`. The browser then runs the hidden check only when a code is actually sent, including resends, and posts the single-use token as `turnstile`. After the per-IP limit and before any account lookup, the Worker checks it with Cloudflare's siteverify (`remoteip`, action `email-code`, and the `PUBLIC_ORIGIN` hostname must match). A token that fails is refused with 403 and nothing is sent. If Cloudflare rejects our own secret, requests are treated as unchecked and the Worker logs an error, so a misconfiguration never refuses every visitor. A request with no token (the script was blocked, errored or took more than eight seconds) or one Cloudflare could not check is still served, under one limit of twenty per hour shared by every such request, so leaving the token out is not a way around the check. Both outcomes happen before the account lookup, so they reveal nothing about the address. Without the secret (self-hosted, local, tests) nothing changes. Delivery failures delete pending codes (or drop the notice) and retain the generic acknowledgement. Independent requests do not invalidate each other, preventing another requester from replacing a user's pending code.

Success creates the existing seven-day HttpOnly, Secure, SameSite=Strict session. Private recipient and billing destinations are validated and stored with the request, then returned after verification; external and unsupported paths become `/`. Resource authorization remains enforced for the authenticated account. Household invitations email a normal `/login` URL with instructions to request a code; invitation URLs carry no authentication token. New household creation and allowances still require verified email and the current signup policy.

Required hosted configuration:

- `AUTH_PROVIDER=magic`
- `PUBLIC_ORIGIN=https://app.openbacky.com`
- `RESEND_API_KEY` as a Worker secret
- `RESEND_FROM_EMAIL=openBacky <hello@openbacky.com>` as a Worker variable (production pins it in `infra/production-config.ts`)

The sender domain must be verified in Resend. Keep provider credentials outside source control. Apply forward migration `0051_email_codes.sql` with the normal operator rollout before running the new hosted API. Existing account, session, signup-link and magic-link rows are preserved. Local validation does not apply remote migrations or publish the Worker.

## Outstanding email links

Already-issued fifteen-minute sign-in and signup links remain redeemable at their existing verification endpoints during the transition. Android's existing App Links and handoff parser remain for those links and other navigation. The native fragment listener reads the hash-change event URL, since route handling may already have cleaned the address bar when a warm WebView receives an old `/login#magic=…` link. New sign-in and signup emails contain codes instead.

## Google Play review sign-in

Hosted email-code sign-in cannot be completed from Play Console, so Android review uses a password path that is off unless configured. Typing `playreview@openbacky.com` on the hosted welcome screen reveals a password field. `POST /api/auth/review` then checks that email against `PLAY_REVIEW_EMAIL` (default `playreview@openbacky.com`) and a SHA-256 password digest. On success it issues the same seven-day magic session as a verified email code. The endpoint stays 404 until the digest is set, and it never creates an account.

Required for a Play submission:

- An existing enabled household member whose email is `playreview@openbacky.com`
- `PLAY_REVIEW_EMAIL=playreview@openbacky.com` as a Worker variable
- `PLAY_REVIEW_PASSWORD_SHA256` as a Worker secret: `printf '%s' '<password>' | shasum -a 256`

Put the plaintext password only in Play Console. Remove the secret after review to disable the endpoint without shipping another app build. Do not store the plaintext password in Git.

## Android biometric app lock

Android builds with the `AppLock` plugin offer **You → App lock → Enable
biometric unlock** after initial sign-in. Android confirms both enabling and
disabling with its system biometric prompt. Fingerprint/face authentication
accepts Android Class 2 or stronger biometrics; the device PIN, pattern or
password is an alternative, including recovery after biometrics are removed.
Enabling requires an enrolled, currently available biometric.

This is local interface protection. It reuses the existing signed-in session;
expired/revoked sessions still require the normal password or email-link flow.
No passwords, biometric data, browser cookies or backup credentials are passed
through the app-lock bridge. Passkeys and Google sign-in are not enabled by the app-lock or authentication-core slices.

The native activity hides and locks the WebView when paused, then requires
authentication on return or cold start. Incoming sign-in/notification links stay
in native memory until unlock and are delivered once, without an early
`appUrlOpen` or `getLaunchUrl` token exchange. Cancelling or
failing authentication leaves the native lock screen visible with an Unlock
retry action. System Back can leave the locked app. Screenshots are allowed
after unlocking, even with app lock enabled. Screenshots and task previews are
protected while locked, including when the app enters the background. The
preference is local to the installed app and configured server origin, and
remains enabled across account sign-out.
Background backup keeps its independent scoped device session and continues
while the interface is locked. Browsers and older APKs have no app-lock control.

Local build/automated checks do not qualify hardware biometric prompts. Device
acceptance must exercise enable/disable, cancellation, fingerprint/face and
screen-lock fallback, background/return, process restart, incoming sign-in and
notification links, and ongoing background backup. If the device screen lock is
removed entirely, authentication fails closed; clearing Android app data resets
the local lock and requires normal sign-in and device-backup setup again.

## Android device sessions

A signed-in browser session can prepare a five-minute, one-use enrollment. The Android app redeems it with `Authorization: Bearer <enrollment token>` and no cookies, receiving a device secret once. The server stores only SHA-256 hashes. Later native requests use `Authorization: Bearer <device secret>` plus `X-Openbacky: 1` and an Origin that matches `PUBLIC_ORIGIN`. Device actors are the same user and policy subject with `kind: 'device'` and backup-only scopes. Browser logout does not revoke device sessions; disabling the account does. Production HTTPS origins reject HTTP device requests.

Hosted native collaboration push is registered with `PUT /api/device-sessions/{id}/push` using `{provider:'fcm', token}` from that device session. The server stores a SHA-256 hash plus an AES-GCM encrypted token, never returns the token, and sends only `{category:'inbox_changed', route:'/inbox'}`. Hosted delivery uses an FCM HTTP v1 adapter when `FCM_SERVICE_ACCOUNT` is configured as a Worker secret. Self-hosted native push stays unavailable (`PUSH_UNAVAILABLE`); browser Web Push and the Inbox continue to work. The Android client (`NativePushCoordinator.enableCollaborationPush()`) registers only after the user enables collaboration notifications, requests `POST_NOTIFICATIONS` at that moment rather than on first launch, stores a token hash rather than the raw FCM token, and displays the same generic lock-screen text as the web service worker.

## Optional passkey sign-in

Passkeys are an alternative to the existing password or hosted email OTP, not
an additional factor. Existing users opt in after signing in. A supported device
with a platform authenticator and no account passkeys shows an inline invitation;
**Not now** is remembered for that account in this origin's local storage. The
OS prompt opens only after choosing **Add a passkey**. **You → Passkeys** always
provides enrollment and removal (up to ten keys per account). A passkey can use
fingerprint, face, a device screen lock or a compatible security key; openBacky
never receives biometric data. Existing recovery/sign-in methods remain available.

Both runtimes use the pinned Better Auth passkey plugin behind four explicit
ceremony routes and owner-only list/delete routes. Generic framework endpoints
remain unmounted. Registration requires a fresh existing browser session and
is bound to that session; anonymous discovery does not list account identifiers.
Resident credentials and verified user presence are required. Challenges expire
and are consumed with a single atomic SQL delete. Each credential write and
session issuance rechecks the live account; disabled accounts and temporary
password accounts cannot authenticate with passkeys. Passkey login issues the
same opaque, hashed, fixed seven-day application session and reads current RBAC.
It grants no additional permissions or native backup scopes.

Self-hosted schema 37 and hosted migration `0052_passkeys.sql` add only passkey
and challenge tables; existing identities, passwords, sessions and grants are
preserved. Self-hosted servers persist an automatically generated 0600
`DATA_DIR/auth-secret`, or accept `BETTER_AUTH_SECRET` (32–1024 characters).
Set `PUBLIC_ORIGIN` to the exact public HTTPS origin. HTTP localhost is supported
for local development; HTTP LAN/IP addresses are unavailable for passkeys.

Hosted passkeys stay hidden/unavailable until `BETTER_AUTH_SECRET` is configured
as a stable Worker secret and schema 52 is present. Alchemy accepts the optional
`STAGING_BETTER_AUTH_SECRET` input; the staging job forwards the same-named
Gitea Actions secret. For production, provision the Worker secret
through the normal secret-management workflow before adoption; the existing
binding is preserved. Never put this secret in
public variables or frontend code. Apply the forward migration through the normal
operator-approved deployment workflow. Changing origin/RP hostname requires
users to enroll keys for the new hostname; changing the secret invalidates
in-flight challenges but does not erase stored credentials.

New Android builds enable the system WebView Credential Manager API when
supported. The site's Digital Asset Links delegate credentials only to the Play
and direct-release certificates, never the debug certificate. The backend accepts
those app certificate origins in addition to its exact web origin. Play also
ships a rotated signing lineage after the original A5 key. Android 17 reports the
ML-DSA-65 `FA:80:43…` certificate as the app signer, so credential providers
(for example Bitwarden) reject passkey creation unless it is linked. On
2026-11-30 the 0.4.24 Play install on an Android 17 phone failed with
"Passkeys not supported for this app" because `FA:80:43…` was not linked. The
lineage (`16:3E:81…`, `FA:80:43…`) was then added to both relations and the
backend origins; a phone retest after release is pending. Other Android
packages/signing certificates need an explicit audited association and origin
configuration. Older WebViews retain password/OTP fallback. App lock remains a
separate local protection setting. Physical Android Credential Manager prompts,
synced-device passkeys and hardware biometric fallback need device acceptance.
