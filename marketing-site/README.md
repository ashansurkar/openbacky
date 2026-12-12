# openBacky marketing site

This is a separate Cloudflare Worker with Static Assets. It serves `openbacky.com`; the product Worker remains at `app.openbacky.com`.

From this directory, deploy with:

```sh
bun run deploy
```

For a Cloudflare Git integration, keep the repository root as the root directory, leave the build command empty, and use `bun --cwd marketing-site run deploy` as the deploy command.

This is the standalone static site for `https://openbacky.com`. The product app
remains at `https://app.openbacky.com`.

Run `bun run dev` from this directory, then open `http://127.0.0.1:4173`.
The preview and production preparation bundle the shared PostHog client into
`.alchemy/marketing-assets`. Publish that prepared directory through the existing
production workflow; a raw upload of this source directory omits analytics.
See `docs/ANALYTICS.md` for consent, configuration and event definitions.

**Harbour Night (2026-12-03).** The site uses Dark ink and coral and a light scheme
matching the app's light Ink and coral. It follows the device's `prefers-color-scheme`
until a visitor uses the header switch (stored as `openbacky.site.scheme`; `?scheme=light`
or `?scheme=dark` force one). The arched header, the footer and the closing night horizon
stay dark in both schemes, like the app's dark shell. The mark is ink Backy beside the
openBacky wordmark with a coral B (`assets/whale-ink-*.png`, byte-identical to the app's;
`whale-ink-dark-256.png` is the hero whale on light pages). Archivo is self-hosted with
its width axis; there are no remote fonts.

Motion (`main.js`, plain JavaScript, no libraries): a smooth wheel glide on desktop
pointers, headings that fill with ink as they cross the screen, a hero whose scattered
prints file themselves into a tidy "Your library" grid as you scroll from the top (on
desktop the hero holds still for a short scroll while this happens; on phones it follows
the pile up the screen), four rooms (`#own-cloud`, `#sharing`, `#photos`, `#files`) read
top to bottom with a sticky room index on desktop, a pinned backup scene where files travel a
drawn wake into "Your space", an arched window that opens onto the desktop app, and
Backy swimming the waterline. Reduced motion keeps everything readable without movement,
and every page is readable without JavaScript (motion states only apply once `js` is set).

The family film follows the homepage hero. Its silent 18-second preview plays in view,
pauses while the tab is hidden or the film dialog is open, and shows its poster under
reduced motion. The 46-second film loads on request with native controls and English
WebVTT captions. All media lives in `assets/film/` and ships with the static site.

A "send it in a chat" card (`#send`, 2026-12-11) follows the film: "We heard you" over
"Sharing in WhatsApp is easy. So we fit right in." (the user's line, tightened). openBacky
sits in the phone's share menu, so never say it is built into WhatsApp. It covers the Android share flow (Gallery → Share → openBacky), the
30-day quick link and starting an album for a group, beside a sample chat labelled as
fictional. The sample preview repeats the description a shared link really sends
(`server/share-preview.ts`), and a test keeps the two in step. It ends with the address
and the site icon (`assets/apple-touch-icon.png`), as WhatsApp showed a real quick link. Name WhatsApp in text only:
no logo, green or imitation of its screens, and no claim about how other apps treat
photos. Say "On Android". Leave out guest uploads without an account while Event
collection is marked Beta in the app. The FAQ answers "Can I still share in WhatsApp?". The pinned backup scene has no room for
a third feature line on phones and short laptops, so the share flow is not repeated there.

The four rooms are kept short (2026-12-11, the user found them too much to read): each has
its heading, one lead line and three one-line points (`ul.feats.brief`, a bold label and at
most nine words), and a test enforces that. Detail belongs in the room's card, drawn with
the app's own labels: the share sheet's Household, People and Link tabs, role pills, an end
date and the download switch; the Favourites and Recently added chips and a month label on
Photos; the Documents and All files switch on Files. Add a point only by replacing one.

The home page (2026-11-27 positioning) leads with "Your photos. Your own cloud.":
the hosted photo and file library on storage you own (Backblaze B2), with no
server to run, plus fully featured sharing. Sections, in order: Your own cloud
(with how B2 storage is billed), Share it your way, Photos and albums, Files and
folders, Backup on Android, pricing, open source and self-hosting, and the FAQ.
Never claim "cheaper", "end-to-end encrypted" or "export everything".

App screens are real captures of the app's static preview (fictional sample data,
the two credited Unsplash photos), never HTML replicas. To refresh them at a
newer UI, from the repository root:

```sh
bun run preview:build
node marketing-site/scripts/capture-app.mjs    # ink-*.jpg (Dark ink and coral) and light-*.jpg (light Ink and coral) in assets/app/
bun scripts/build-ink-lockups.ts               # assets/og-image.png, plus the app's social card and email logo
```

The dark scheme shows the `ink-*` captures; the light scheme swaps each one for its
`light-*` twin in CSS. Screens below the first scene lazy-load.

The shared analytics choice (`src/lib/analytics-consent.ts`, opt-in and off by
default, Do Not Track and GPC respected; without it the site only counts visits
through PostHog's cookieless mode) is restyled here as a slim bottom bar: `main.js` reorders it to the
question with Decline and Allow, and adds a Details toggle that reveals the
explanation, Privacy details, deletion and Close (about 113px tall at 390px).
Every page loads `main.js` for this.
On the home page it waits, hidden from the tab order, until the hero has
scrolled away, so it never covers the headline, actions or app screens.
`main.js` reserves page space for the open bar. It only mounts on a configured
origin; `scripts/marketing-evidence.mjs` and the browser spec serve the prepared
site as `https://openbacky.com` and block every other request to show it.

Pricing offers 10GB free forever and preserves planned
annual USD 30, 48 and 99 offers, tax disclosures and provider charges.
Connected Backblaze B2 adds provider
capacity alongside the free managed allowance; the free 10GB remains available.
There is no checkout. FAQs use native details/summary and remain available
without JavaScript. Privacy copy
records local font hosting.

The small mark beside every kicker, and before each fact on the pricing page, is Backy's tail
(2026-12-11, the user's request; it replaced a half circle). It is cut from the approved path
`design/brand/final/source/backy-path.json` where the stalk meets the body (a flukes-only cut read as a
dropdown arrow, so keep the stalk) and held in `styles.css` as the `--tail`
mask, coloured by the text beside it. A test rebuilds it from that path, so redraw the whale
there, not in the stylesheet. Browsers without masks keep the half circle. The wide notch on
top of the cards is a separate shape and stays.

Brand assets: `bun scripts/build-ink-backy.ts` (ink Backy and the site's whale copies),
then `bun scripts/build-brand-assets.ts` (web/PWA, iOS and Android icons, splash, and
the site's favicon and apple-touch icon, all ink Backy on `#161b25`), then
`bun scripts/build-ink-lockups.ts` (wordmark images). `404.html` is the Worker's
not-found page (`notFoundHandling: '404-page'`); every link on it is absolute.

The self-hosting docs pages are generated by `bun scripts/build-docs.ts`, which takes
the header, footer, stylesheet and scripts from `privacy/index.html`; regenerate them
after changing that chrome.

`robots.txt` and `sitemap.xml` are published with the pages. When adding a page,
add its trailing-slash URL (the one served without a redirect) to the sitemap,
its canonical link and `prepareMarketingAssets`. Cloudflare's managed robots.txt
prepends content signals to ours, so the release smoke check skips its bytes.

The footer retains the existing photo attribution and privacy routes. Header
and footer Android links use the existing Google Play listing without a referrer.
For verification, use `bun test tests/marketing-site.test.ts
tests/marketing-infra.test.ts tests/theme.test.ts` from the repository root, then
start `MARKETING_PORT=8276 bun scripts/marketing-preview.ts` and run
`bunx playwright test tests/browser/marketing-archive.spec.ts`. Inspect desktop
and mobile renders against the approved design.

Fonts are the app's Archivo variable WOFF2 files (Latin and Latin Extended),
copied byte-identical from `static/fonts/` with the SIL Open Font License as
`assets/fonts/LICENSE.txt` (the asset packager only ships licence files by that
name). They are served locally; no remote font service is used. The shared
analytics banner (`src/lib/analytics.css`) takes its colours, font and radii
from this site's tokens.
