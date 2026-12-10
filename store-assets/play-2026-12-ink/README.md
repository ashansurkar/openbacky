# openBacky Google Play listing pack — Dark ink and coral

Prepared on 3 December 2026 for the release that ships the fifth colour theme,
**Dark ink and coral**, and the new app icon (ink Backy on the Dark ink shell).
Captures come from `ashishventures/UI-branding` at `origin/staging` `f5ac3c4` plus
the uncommitted theme and brand work in that worktree. It replaces
`play-2026-11-harbour/` for the next upload; that pack stays as a record.

**No numbers in image copy (user decision, 3 December 2026).** Headlines, sublines, labels and the
feature graphic carry no counts, sizes, prices or positions in the set, so a change to the app or the
listing never forces every image to be redrawn. The only digit left is in the product name Backblaze B2.
Numbers the app itself shows inside a screenshot are UI, not copy.

**Uploaded on 3 December 2026** with 0.4.25 (code 37), labelled AI-created/edited and saved in
Play Console, not sent for review; see the 0.4.25 section of `docs/PLAY_STORE_OPEN_TESTING.md`.
Review submission is the operator's. The new app icon reaches phones with 0.4.25 (its launcher,
adaptive and splash resources are in `android/app/src/main/res`).

## Promo video (8 December 2026)

The listing's **Video** field is set to `https://www.youtube.com/watch?v=aLZbTesvdJM`, the 16:9 hero
film "Two families. One album." made in `marketing-video/`. The owner added it and submitted it for
review on 8 December 2026. The film has an AI narrator (Kokoro) and stock photos from Unsplash. Names and
app data are fictional.

## Upload contents and order

There are ten upload assets. Upload the eight phone screenshots in this order.

| File | Pixels | Shows |
| --- | --- | --- |
| `app-icon.png` | 512 × 512 | Ink Backy (`#F1EEEA`) on the Dark ink shell `#161B25`; same pixels as `static/icons/android/play-store-icon-512.png` and the launcher |
| `feature-graphic.png` | 1024 × 500 | openbacky.com's hero in miniature: ink Backy beside the coral-B wordmark, "Your photos. Your own cloud.", three photo prints (labels without dates) with **Backed up**, Backy on the tide line |
| `01-own-cloud.png` | 1080 × 1920 | Storage locations: openBacky storage (Default) and the fictional "Family cloud" Backblaze B2 bucket, **Connected** |
| `02-sharing.png` | 1080 × 1920 | Album share sheet: Jamie **Manage**, Sam **Contribute**, an email guest **View** until a date with downloads off, an active quick link, and Household / People / Link |
| `03-photos.png` | 1080 × 1920 | Photos mid-scroll with the rail's month bubble and the backup marks on each photo |
| `04-albums.png` | 1080 × 1920 | Album cover hero, icon row, two contributors ("2 people can add") |
| `05-files.png` | 1080 × 1920 | Files, All files, two pinned folders above Folders |
| `06-backup.png` | 1080 × 1920 | Backup while uploading: confirmed counts, route and steps |
| `07-viewer.png` | 1080 × 1920 | The viewer on a large photo, with the **Original** pill |
| `08-themes.png` | 1080 × 1920 | You > Appearance > Colour: every colour theme, with **Dark ink and coral** selected |

Every screen is the app in Dark ink and coral. All ten are opaque RGB PNGs, well
under Play's limits. `manifest.json` records each one's size, mode, bytes and
SHA-256. `listing-preview.png` (2500 × 910) is the review contact sheet and
`demo/` holds the raw captures; neither is an upload. Tablet screenshots are
skipped, as before.

## Headlines

Seven of the eight lines are the ones the user approved on 27 November 2026. Only
the themes subline changes: it named a count of themes, which no image copy may do.

| Shot | Eyebrow | Headline | Subline | Status |
| --- | --- | --- | --- | --- |
| 01 Own cloud | Bring your own storage | Your photos. / Your own cloud. | Keep originals in your Backblaze B2 account. We run the app. | Approved 2026-11-27 |
| 02 Sharing | Fully featured sharing | Share it / your way. | Albums, folders or files. Choose who can view, add or manage, and for how long. | Approved 2026-11-27 |
| 03 Photos | A home for your memories | Every memory. / One home. | Photos, videos and files, together in your private library. | Approved 2026-11-27 |
| 04 Albums | Make more of your moments | Good moments. / Better together. | Albums the people you choose can see and add to. | Approved 2026-11-27 |
| 05 Files | The useful things, too | Your files. / Close at hand. | Folders for paperwork and plans. Pin the ones you open most. | Approved 2026-11-27 |
| 06 Backup | Back up your phone | Your phone. / Backed up. | Automatic backup on Android. See each photo arrive safely. | Approved 2026-11-27 |
| 07 Viewer | Enjoy every detail | Every detail. / Every original. | Enjoy your photos and favourites. Open the original with one tap. | Approved 2026-11-27 |
| 08 Themes | Make it yours | Your colours. / Your way. | Choose your colours, including Dark ink and coral. | Approved 2026-12-03 (was "Pick one of four colour themes for the app on each device.") |

## Listing copy

The 8 December listing draft opens with “openBacky is in early access. Tell us what isn't working at support@openbacky.com.” The changes below describe the 3 December pack.

The app name and short description are unchanged. One line of the full
description changes; everything else stays exactly as approved on 27 November
and revised on 1 and 2 December 2026 (`play-2026-11-harbour/README.md`).

- **App name** (unchanged): `openBacky: Photo & File Backup`
- **Short description** (unchanged): `Back up photos to your own cloud. Share albums and folders your way. 10 GB free.`
- **Full description**, one line — approved 2026-12-03 (1,684 → 1,703 of 4,000 characters), also without a count so it
  does not go stale when themes change:
  - was: `• Pick one of four colour themes.`
  - now: `• Choose your colours, including Dark ink and coral.`

The release note that ships this (0.4.25, approved 2026-12-03) is in `docs/PLAY_STORE_OPEN_TESTING.md`.

Policy notes, unchanged from the previous pack:

- No prices, plans or payment, and no steering to outside payment. openBacky does
  not sell plans through Google Play, and no purchase control is in any
  screenshot (the capture fails if one appears on the storage page).
- No competitor names.
- No "cheaper", "end-to-end encrypted" or "export everything" claims.
- Data safety: nothing changes. The theme is stored on the device only.

## Design

Harbour Night, as on openbacky.com: page `#0E1016`, the Dark ink shell `#161B25`
with its arched edge and a faint coral glow, ink `#F1EEEA`, secondary text
`#A7ADB8`, coral `#FF8566` for the eyebrow arch, the second headline line and the
wordmark's B, and the phone frame `#07080B`. The same thin coral arc runs along every
band, and tide lines sit low on the page. There is no screenshot counter, so shots can
be added, removed or reordered without redrawing the others. Type is the app's self-hosted Archivo, rendered in Chromium at 116% width for
headlines; the renderer fails if it does not load. The wordmark is spelled
**openBacky**, with ink Backy (`static/icons/brand/whale-ink-512.png`) beside it.
The feature graphic keeps every element at least 24px inside the canvas.

## Provenance

Every phone image is a capture of the real app compiled into the static preview
(`bun run preview:build`) with its fictional sample data, at 390 × 700 CSS pixels,
DPR 3, `?controls=hide&phone=1` (the simulated Android shell), reduced motion and
the colour theme set to Dark ink and coral before the app starts. `capture.mjs` is
the November script with that theme set and the themes shot framed so all five
themes are in view; it keeps every earlier guard (no page errors, no transfer
problem, no purchase control or price on the storage page, the share sheet's roles,
guest expiry, quick link and three ways to share, the rail bubble and Original
pill), checks the theme on every screen, and checks five themes with Dark ink
selected (a capture check, not image copy). Nothing is painted over the captures.

The only photos are the preview's two marketing samples
(`marketing-site/assets/family-beach.jpg`, Natalya Zaritskaya / Unsplash, and
`family-moment.jpg`, Xavier Mouton Photographie / Unsplash; credited on the
website), which also appear in the feature graphic. Video tiles come from the
preview's sample clip. There is no customer media; every name is fictional.

These are browser captures. They do not qualify native permissions, backup,
background work, gestures or system UI.

## AI labels

The screenshots and feature graphic were composed by an AI agent (Claude) from real
UI captures and the brand assets, and the icon is generated from the approved Backy master path by
`scripts/build-brand-assets.ts`. At the operator's request all ten are labelled
**created or edited using AI** in Console (AI asset declaration, 3 December 2026).

## Reproduce

From the worktree root, with Playwright Chromium installed:

```sh
bun install --frozen-lockfile
bun scripts/build-ink-backy.ts && bun scripts/build-brand-assets.ts
bun run preview:build
bun store-assets/play-2026-12-ink/capture.mjs
bun store-assets/play-2026-12-ink/render.mjs
```

`render.mjs` writes its frame pages to a temporary folder, copies the icon,
regenerates the contact sheet and `manifest.json`, and uploads nothing.
Rerunning against newer source can change the UI and the hashes.
