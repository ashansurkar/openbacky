# openBacky Google Play assets — Daylight Archive

Prepared from source base `adc6fc0cc2f46a7109ed82f00a1f5778f0ef0422`.
This pack extends the locked Daylight Archive identity with Source Sans 3,
Archive Fold controls and the approved Harbour Fold Backy. It introduces no new
palette, design tokens or global layout rules. `PRODUCT.md` and `DESIGN.md`
remain the product and visual-system authorities.

All eight assets and the updated listing copy were uploaded and saved in Google
Play Console on 16 October 2026. The operator authorized AI-created/edited labels
for all eight assets. Publishing overview confirms seven changes not yet
submitted for review: the 0.4.0 open-test release and six listing changes. No
Google review submission or rollout was performed.

## Upload contents and order

There are eight upload assets. Use the six phone screenshots in numbered order.

| File | Pixels | Purpose |
| --- | --- | --- |
| `app-icon.png` | 512 × 512 | Approved app-icon master, unchanged pixels |
| `feature-graphic.png` | 1024 × 500 | Archive composition with existing marketing photographs |
| `01-library.png` | 1080 × 1920 | Media library and everyday files |
| `02-search.png` | 1080 × 1920 | Actual file and album search results |
| `03-albums.png` | 1080 × 1920 | Sample album containing four media items |
| `04-viewer.png` | 1080 × 1920 | Actual photo viewer |
| `05-sharing.png` | 1080 × 1920 | Link-sharing controls before creating a link |
| `06-own-storage.png` | 1080 × 1920 | Actual Backblaze B2 provider card |

`listing-preview.png` is a review contact sheet, not an upload screenshot.
`manifest.json` records each upload's dimensions, color mode, byte size and
SHA-256. `captures/` holds intermediate browser images; only the eight files
listed above are upload assets.

## Capture truth and limits

The phone compositions contain screenshots of the actual built mobile Svelte
interface, surrounded by locally rendered brand and headline artwork. Controls
are captured from the application rather than painted or recreated. The feature
graphic is a marketing composition, not an app screenshot.

`source/start-fixture.ts` runs an isolated self-hosted Bun API on loopback port
8225 with a fresh temporary data directory, and a local proxy on port 8226. It
seeds six sample photos, two sample documents and one album. The proxy presents
`authProvider: 'magic'` so the UI uses hosted authentication presentation; it does
not change the backend into the hosted Worker or establish hosted-service parity.
No customer data, real account, connected provider or provider credentials are
used. Stop the fixture with Ctrl-C so its API and temporary data are cleaned up.

The self-hosted fixture retains its default 100GB quota. That is not an offer or
hosted entitlement: `06-own-storage.png` uses only the captured B2 provider card
and does not advertise the fixture quota. The capture checks that B2 can be
added and Amazon S3 remains marked coming soon; it does not connect a provider.
The sharing image shows the real dialog, with no share link created by the test.

`source/capture.spec.ts` checks loaded library and album images, viewer opening,
the sharing dialog and visible completion control, file/album search results,
provider availability, horizontal overflow on the library and absence of page
errors. `source/playwright.config.ts` uses Chromium at DPR 3, a 390 × 680 CSS-pixel
viewport (390 × 844 for sharing), reduced motion and blocked service workers.
The capture run passed its one flow test. These browser captures do not qualify
native Android permissions, backup, background work, gestures or system UI.

The production AAB and release evidence are kept privately under the gitignored
`factory/evidence/play-daylight-1016a/` directory, outside this pack. The fixture
and these listing images are not production account or native-device evidence.

## Sources and attribution

- `source/render.py` composes the approved local horizontal logo, teal Backy mark
  and 512px icon from `design/brand/final/`, with its local
  `fonts/SourceSans3-Semibold.ttf`. The four main composition colors match the
  incumbent warm paper, graphite, teal and mint palette in `DESIGN.md` and
  `src/daylight.css`.
- `source/samples/sample-0.png` through `sample-3.png` are byte-identical copies
  of the existing synthetic `store-assets/play-2026-09/demo/photo-0.png` through
  `photo-3.png` from the primary checkout. They are sample material, not customer
  photographs.
- `marketing-site/assets/family-beach.jpg` retains the existing credit to
  [Natalya Zaritskaya / Unsplash](https://unsplash.com/photos/SIOdjcYotms).
- `marketing-site/assets/family-moment.jpg` retains the existing credit to
  [Xavier Mouton Photographie / Unsplash](https://unsplash.com/photos/ry_sD0P1ZL0).
  Both photographs are reused in the fixture and feature graphic; the marketing
  site's existing footer records these credits.

## Regenerate from the repository root

Use Bun 1.4+, the installed project dependencies and Playwright Chromium, plus
Python 3 with Pillow. Keep ports 8225 and 8226 free. Build the app first:

```sh
bun run build
```

Start the fixture in a separate terminal and leave it running:

```sh
bun store-assets/play-2026-10-daylight/source/start-fixture.ts
```

After it reports the sample library ready, run from the repository root:

```sh
bunx playwright test --config=store-assets/play-2026-10-daylight/source/playwright.config.ts
python3 store-assets/play-2026-10-daylight/source/render.py
```

The renderer reads the PNG captures and regenerates the eight uploads, review
contact sheet and manifest. It does not upload anything to Google Play. Review
the regenerated images and manifest before replacement; rerunning against newer
source can change the visible UI and image hashes.

## Review record

The independent visual review opened all eight upload assets, found no material
fixes and returned `ship` for the asset scope. Documentation checks compared the
contact sheet and renderer with `PRODUCT.md`, `DESIGN.md`, `src/daylight.css` and
the existing marketing credits; verified all eight manifest dimensions, modes
and hashes; confirmed pixel equality with the approved app icon; and confirmed
all four synthetic sample copies. Capture source and its passing log were also
checked. No design-system drift was identified for this ordinary extension.
Store-specific headline sizes and framing remain local composition choices and
are not canonized as reusable application rules. No native qualification or
Google Play publication is claimed.
