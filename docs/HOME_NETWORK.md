# Home network access

Status: design accepted 2026-12-14. Delivered in three PRs, listed under
[Delivery](#delivery).

## Goal

A self-hosted server usually has one public address, such as a Tailscale
Funnel or Cloudflare Tunnel name. Household members often sit on the same
network as the server. Their uploads and video should travel over that network
at full speed, without a relay, and without any setup on their phones.

The owner chose plain HTTP on the home network. Most households have no
certificate for a private address. The risks of that choice are listed under
[Security](#security).

## Principles

- **One identity.** `PUBLIC_ORIGIN` stays the server's identity. Sign-in
  cookies, passkeys, device enrollment, share links and the Android WebView all
  keep using it. A home address is a faster route to the same server, not a
  second server.
- **The admin configures it once.** Members never type a home address.
- **Prove the route before using it.** The app only sends credentials to a home
  address after the server answers a challenge that can't be relayed from the
  internet.
- **Fall back without being asked.** If the home address stops answering, the
  public address takes over. Uploads resume from the last confirmed part,
  because upload sessions are not tied to an address.
- **No location permission.** The app never reads the Wi-Fi name. It checks
  reachability when the network changes.

## Server

### Configuration

| Variable | Meaning |
|---|---|
| `LOCAL_ORIGINS` | Comma-separated exact origins that reach the home listener, such as `http://192.168.1.20:8090`. Up to four. The feature is off when it is empty. |
| `HOME_PORT` | Port of the home listener inside the server. Defaults to `8090` when `LOCAL_ORIGINS` is set. |

Startup fails with a clear message in these cases:

- `HOME_PORT` is set without `LOCAL_ORIGINS`, or equals `PORT`.
- `PUBLIC_ORIGIN` is missing or isn't HTTPS. Apps fetch their route keys from it, so a plain-HTTP public
  address would send them across the internet in clear text.
- An origin has a path, query, fragment or credentials.
- A plain-HTTP origin is not private. Private means RFC 1918 IPv4, IPv6
  unique-local, or a `.local`, `.lan`, `.home.arpa`, `.internal` or
  single-label name.
- An origin is loopback or equals `PUBLIC_ORIGIN`.

An HTTPS local origin may use any name.

Compose publishes the home listener as `${OPENBACKY_HOME_BIND:-127.0.0.1}:${OPENBACKY_HOME_PORT:-8090}`,
so nothing reaches it from the network until the admin opts in.

The guide recommends `OPENBACKY_HOME_BIND=0.0.0.0` with the router port kept closed, rather than a specific
IP. Docker can't start a container whose published IP the host no longer has, so a changed DHCP lease
would take down the public address too. The listener's own client and `Host` checks do the filtering. Never
put `HOME_PORT` behind Funnel, a tunnel or another public proxy.

### Why a second listener

On plain HTTP, any challenge the server answers can be replayed by a
man-in-the-middle, unless the challenge can't be asked from where the attacker
is. Here is the attack the second listener stops:

1. The attacker runs a fake server at `192.168.1.20` on another network, such
   as a café.
2. The attacker asks the real server's public address for the answer to the
   app's challenge.
3. The fake server returns that answer, and the app sends its login.

Only the home listener answers challenges, and the public proxies only reach
the main listener. The server knows which listener a connection arrived on,
whatever the `Host` header says. So the attacker would need to already be on
the home network.

The home listener also refuses, before any route runs. Each refusal carries
`X-Openbacky-Route: refused`, so apps know nothing ran and resend the request to
the public address:

- **Clients outside a private network.** RFC 1918, loopback, link-local and
  unique-local are allowed. This protects installs without Docker, and an
  `OPENBACKY_HOME_BIND` that exposes the port beyond the home network.
  Tailscale's `100.64.0.0/10` and `fd7a:115c:a1e0::/48` are refused: every
  device in the tailnet, or shared into it, has such an address wherever it is. A tailnet subnet router
  translates to a home-network address, so its clients still get in.
- **Requests that came through a proxy, tunnel or Tailscale Serve/Funnel.** A
  proxy on the same host makes every client look local, so the listener refuses
  any request carrying `Forwarded`, `Via`, `X-Forwarded-*`, `X-Real-IP`,
  `CF-Connecting-IP`, `Tailscale-*` or similar headers.
- **Requests whose `Host` is not a listed home address.** These get `421`.
  This stops DNS rebinding: a web page at a name that later resolves to the
  server's private IP could otherwise read proofs from a member's browser and
  relay them to a fake server elsewhere.

### Identity and proof

Both values are derived from the existing auth secret with HMAC-SHA256, so
there is no new file and no migration:

- `instanceId`: public and stable. It stops the app from using another
  openBacky server that happens to have the same private IP.
- `routeSecret`: never leaves the server.

Each browser session and each device has its own route key:

- **Subject.** It is `device:<id>` for a device login, or
  `session:<member id>.<tag>` for one browser session. The tag is an HMAC of
  the session's token hash under `routeSecret`. The hash itself never leaves the
  server, because the subject travels in clear text to the home listener.
- **Key.** `routeKey = HMAC(routeSecret, "route-subject:" + subject)`.
- **Revocation.** The server only answers proofs for an active subject: a live
  session of an enabled member, or an unrevoked device of an enabled member.
  Signing out, changing or resetting a password and disabling a member all
  delete the member's sessions, and revoking a phone ends its device. Each
  ends that key, so a stolen session or a lost phone can't later make an
  impostor look like this server.

The endpoints:

- `GET /api/home-routes` returns `{instanceId, subject, routeKey, routes}`.
  - Callers must be signed in, either with a session cookie or a device
    login. Devices may call it.
  - It uses `Cache-Control: no-store`.
  - When the feature is off it returns `{routes: []}`.
  - It is served only on the main listener. The route key must never cross
    a plain-HTTP connection, and the Android WebView's read interception skips
    this path.
- `GET /api/home-routes/proof?nonce=…&subject=…` returns `{instanceId, proof}`,
  where `proof = HMAC(routeKey, "proof:" + nonce)`.
  - It is served only on the home listener. The main listener answers 404.
  - An unknown or inactive subject gets 404.
- `/api/server-info` gains `features.homeRoutes`. That is `true` when the
  feature is configured, and always `false` on hosted openBacky.

### Requests on the home listener

The home listener runs the same handler as the main listener, with these
differences:

- **Allowed origins.** The browser origin check accepts `PUBLIC_ORIGIN`, which
  native transport sends, and the local origin the request was addressed to,
  for a browser opened directly at the home address. Device logins still have
  to present `PUBLIC_ORIGIN`.
- **Cookies.** A browser at a home address keeps its session in
  `openbacky_home_<port>`, with `Secure` only when that address is HTTPS. On
  plain HTTP the browser would otherwise drop the cookie. Cookies aren't
  port-specific, so the per-port name stops another openBacky or app on the same
  address from sharing it. The home listener refuses a repeated session cookie,
  which another app on the same address could have planted. It reads the public
  `openbacky_session` cookie only on the Android app's routed `GET`/`HEAD`
  reads, which send `X-Openbacky-Route: read`; a page elsewhere can't add that
  header without a CORS preflight the server never grants.
- **Passkeys.** They are off on the home listener: `features.passkeys` is
  `false`, and the passkey endpoints report them unavailable. Ceremonies are
  bound to `PUBLIC_ORIGIN`, where passkeys keep working.
- **Unchanged.** Share links, emails and page previews keep using
  `PUBLIC_ORIGIN`.

The main listener's behaviour is unchanged.

## Android

### Route discovery

Native code fetches `GET /api/home-routes` over the public origin at most every
six hours:

- **Before a backup run,** it uses the device login.
- **For the WebView,** `HomeRouteReads` uses the page's openBacky session
  cookie. It does this when the app resumes, and when a read finds no route.

The result is stored in Keystore-backed `openbacky.home.routes` preferences:
the route key, `subject`, `routes` and `instanceId`. The device login and the
WebView session use separate slots and services, so neither replaces the other:
native uploads only use a `device:` key, and WebView reads only a `session:`
key. These preferences are excluded from backups and device transfer, and
`NativeSignOut` clears both.

Routes are only learned from an HTTPS server address. Each stored entry records
the device login or session it was learned with. A new one, such as the session a
password change creates, learns the routes again at once. A refresh makes one quick
attempt. A `404`, or the `403 DEVICE_SCOPE_DENIED` that releases up to 0.3.0
give devices, means the server has no home routes. After any other failure the
stored routes keep working and the refresh waits five minutes. Signing out bumps
a generation counter, so a refresh or probe that was already running can't
bring the old route back.

### Route selection

Route selection lives in `sync-core` and is shared by the app and the workers:

- **Candidates.** The listed routes, in the admin's order, and only private
  hosts.
- **When it probes.** Only while a Wi-Fi or Ethernet network is connected.
  - The network key is the set of those networks themselves, never a VPN.
  - A VPN such as Tailscale keeps one `Network` from home to café, so keying
    on it would carry a home route onto the wrong network.
- **The probe.** Each route gets a 1.5-second probe of `/api/home-routes/proof`
  with a random nonce and the stored subject. The app checks both the
  `instanceId` and the HMAC.
- **The result.** It is kept for up to 10 minutes.
  - It is dropped when the network key changes or disappears, even briefly, or
    when a Wi-Fi or Ethernet network callback fires. A probe that was still
    running when that happened installs nothing.
  - It is also dropped when a native request on the route fails, including a
    failure while reading the body, and when the home listener refuses a
    request. Traffic then moves back to `PUBLIC_ORIGIN` for two minutes. A
    refused request is resent there at once, because nothing ran. Ordinary
    HTTP errors are the server's answer and aren't retried elsewhere.
  - The WebView reads the body of a routed read itself, after the app has
    handed it over, so a failure mid-body only fails that read.

### What uses the home route

| Traffic | Route |
|---|---|
| Background backup and uploads picked in the app (native engine, device login) | Home route when verified, otherwise public |
| Photos, originals, video and other `GET /api/` reads in the WebView, except `/api/auth/` and `/api/home-routes` | Home route, through `shouldInterceptRequest`, with only openBacky's own cookies and `Range` passed through. Cookies the route sets are not written back, and nothing is cached on disk, because API responses are not cacheable. Only the server's own top-level page uses the route: the app tracks it from `onPageStarted` and `doUpdateVisitedHistory`, and refuses any `Sec-Fetch-Site` other than `same-origin` |
| Revalidations (`If-None-Match`, `If-Modified-Since`) | Public. Their answer is a `304`, which a `WebResourceResponse` can't carry |
| Page loads, sign-in, small changes (`POST`/`PATCH`/`DELETE` from the WebView) | Public. `shouldInterceptRequest` can't see request bodies |
| Browser uploads the device login can't make, such as to shared folders | Public, for now |
| Album and event archives the service worker assembles | Public, for now. Capacitor owns the service worker client |

Native requests always send `Origin: PUBLIC_ORIGIN`. Only the connection
target changes, so the server applies the same checks as before.

### Other browsers and iPhone

On the home network, a member can open the home address directly, sign in with
a password and upload at full speed. Passkeys and installing as an app need the
public HTTPS address.

## Security

Plain HTTP on the home network exposes cookies, device logins and photos to
anyone already on that network who can observe or redirect traffic. The design
limits that exposure to the home network itself:

- The proof can't be obtained from the internet.
- `routeKey` reaches only members and devices.
- Plain-HTTP routes must be private addresses.

Each session and device holds only its own route key. A key stops working when
its session ends, its member is disabled or its device is revoked. An active
member could still use their own key to impersonate the server to their own
devices. They are already trusted with the network.

Two limits remain:

- **Credentials on the home network.** The app sends its device login and
  session cookie over the home route. Anyone already on the home network who
  can watch that traffic could reuse them at the public address. A short-lived
  credential that only the home listener accepts would close this; it is a
  follow-up.
- **Other apps on the same address.** Cookies aren't port-specific, so other
  web apps on the server's home address, such as an admin panel, receive the
  home session cookie. Only run trusted apps there.

HTTPS local origins are supported for admins who have a certificate. They
remove these risks.

## Hosted openBacky

Hosted openBacky has no home network. It reports `features.homeRoutes: false`,
and `GET /api/home-routes` does not exist there. The device-route allowlist is
shared, so it lists the path for both editions. This is a deliberate edition
difference under dual-runtime parity.

## Delivery

One branch, reviewed as one PR:

1. **Server and setup.** Listener, configuration validation, endpoints,
   per-request origin, compose, docs and tests. On its own, this lets browsers
   and iPhones use the home address.
2. **Android native transport.** The route store and selector in `sync-core`,
   and routing for backup and picked uploads with fallback.
3. **Android WebView reads.** The `GET` interception, and the "Connected over
   your home network" line on the You page.

Follow-ups:

- A short-lived, home-only credential instead of the device login and session
  cookie on the home route.
- Route browser uploads that the device login can't make through a native
  session transport.
- Route the service worker's archive downloads.
