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

The homepage headline rolls from photos to videos to files every 2.6 seconds.
The words share a fixed slot. The control beside the headline pauses the rotation,
and it stops out of view or in a hidden tab. Reduced motion and JavaScript-free
visits keep the first word. Screen readers get one stable heading.

All pages use native scrolling. On arrival, two prints fan out from the phone.
The pricing cards rise together with a short stagger on desktop. On scroll,
the homepage offers and hosting comparison enter once as they come into view.
A direct link to self-hosting skips the entrance. Two prints straighten beside the sample
album as you scroll. The layout scales with the available space, and Backy has a
separate waterline below the signup actions. The four features (`#own-cloud`,
`#sharing`, `#photos`, `#files`) have a sticky index on desktop. The Android backup
scene shows files moving into “Your space” on tall screens and a static result
when space is short. Reduced motion skips the scroll animations and keeps the
film poster. The content remains readable without JavaScript.

The family film follows the homepage hero. Its silent 18-second preview plays in view,
pauses while the tab is hidden or the film dialog is open, and shows its poster under
reduced motion. The 46-second film loads on request with native controls and English
WebVTT captions. All media lives in `assets/film/` and ships with the static site.

The “Send original photos in WhatsApp” card (`#send`) follows the film.
It shows the Android share flow (Gallery → Share → openBacky → Send link)
beside a fictional chat. The Android quick link lasts 30 days unless revoked.
Keep it separate from album permissions and configurable public links.
The preview shows the title and omits the description, matching the shared link metadata in
`server/share-preview.ts`. A test keeps the two in step. It ends with the address
and the site icon (`assets/apple-touch-icon.png`), as WhatsApp showed a real quick link. Name WhatsApp in text only:
no logo, green or imitation of its screens, and no claim about how other apps treat
photos. Say "On Android". Leave out guest uploads without an account while Event
collection is marked Beta in the app. The pinned backup scene has no room for
a third feature line on phones and short laptops, so the share flow is not repeated there.

The four rooms are kept short (2026-12-11, the user found them too much to read): each has
its heading, one lead line and three one-line points (`ul.feats.brief`, a bold label and at
most nine words), and a test enforces that. Detail belongs in the room's card, drawn with
the app's own labels: the share sheet's Household, People and Link tabs, role pills, an end
date and the download switch; the Favourites and Recently added chips and a month label on
Photos; the Documents and All files switch on Files. Add a point only by replacing one.

The homepage leads with “Back up photos. Share albums.”
The first word in the rotator is plain HTML. Extra animation frames are
decorative so the heading reads once with or without CSS or JavaScript.
Describe automatic backup on Android and browser access on iPhone.
Explain the difference between hosted storage, connecting a Backblaze B2
account and running openBacky on your own server.

Keep the homepage, trust page and photo guides readable without scripts.
When changing a title or answer, check the description and social preview.
The JSON-LD describes the same pages. Match each article headline to its
H1 and to the entry on the guide index.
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
`light-*` twin in CSS. The first album screen loads with high priority. All screens below the first scene lazy-load.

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

Pricing lists the four hosted plans and links paid choices to web billing. My storage
connects a Backblaze B2 account alongside the free 10 GB managed allowance. The
US$30 annual app fee is separate from B2 storage and transfer charges. Self-hosting
uses the free MIT software on a server the operator maintains. Keep the comparison
at `/pricing/#self-host` and the connected-storage link at `/pricing/#byo`.
The self-hosting guide at `/docs/` is generated by `bun scripts/build-docs.ts`,
including the header and footer from Privacy. Run it after shared navigation changes.

The small mark beside each kicker is Backy's tail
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

`robots.txt` and `sitemap.xml` are published with the pages. When adding a page,
add its trailing-slash URL (the one served without a redirect) to the sitemap,
its canonical link and `prepareMarketingAssets`. Cloudflare's managed robots.txt
prepends content signals to ours, so the release smoke check skips its bytes.

The footer retains the existing photo attribution and privacy routes. Header
and footer Android links use the existing Google Play listing without a referrer.
For verification, use `bun test tests/marketing-site.test.ts
tests/marketing-infra.test.ts tests/self-hosting-docs.test.ts tests/theme.test.ts` from the repository root, then
start `MARKETING_PORT=8276 bun scripts/marketing-preview.ts` and run
`bunx playwright test tests/browser/marketing-archive.spec.ts tests/browser/docs-page.spec.ts`. Inspect desktop
and mobile renders against the approved design.

Fonts are the app's Archivo variable WOFF2 files (Latin and Latin Extended),
copied byte-identical from `static/fonts/` with the SIL Open Font License as
`assets/fonts/LICENSE.txt` (the asset packager only ships licence files by that
name). They are served locally; no remote font service is used. The shared
analytics banner (`src/lib/analytics.css`) takes its colours, font and radii
from this site's tokens.
