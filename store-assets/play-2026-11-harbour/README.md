# openBacky Google Play listing pack — harbour teal and apricot

Prepared on 27 November 2026 for Android 0.4.24 (version code 36). The app
code is `7fd96e9` (main `310ae35` plus the 0.4.24 release change); the captures
come from the tree of `122f5a9`, which adds only the preview fixtures below. It replaces the
mid-upgrade set in `play-2026-11/`, which was captured before the album cover
hero, option B album controls, the G2 glass bar with its accent tab and apricot
mark, the A3 header and the header gutter fix. `play-2026-11/` stays as a record.

**Nothing here is uploaded.** Upload, the AI labels and review submission are
the operator's. The 0.4.24 release notes are in `docs/PLAY_STORE_OPEN_TESTING.md`,
"Release preparation — 27 November 2026", which also records the approved
listing copy below.

On 27 November 2026, after market research, the user approved new positioning.
The listing now leads with **bring your own cloud storage** (the hosted app on
storage you own, with no server to run) and **fully featured sharing**. Two new
screenshots open the set.

## Upload contents and order

There are ten upload assets. Upload the eight phone screenshots in this order.

| File | Pixels | Shows |
| --- | --- | --- |
| `app-icon.png` | 512 × 512 | Approved whale on `#0D5A55`; same pixels as `static/icons/android/play-store-icon-512.png` |
| `feature-graphic.png` | 1024 × 500 | Shell with arched edge, white whale and **openBacky** wordmark, "Your photos. Your own cloud.", Backy carrying files across the harbour |
| `01-own-cloud.png` | 1080 × 1920 | Storage locations: openBacky storage (Default) and the fictional "Family cloud" Backblaze B2 bucket, **Connected** |
| `02-sharing.png` | 1080 × 1920 | Album share sheet: Jamie **Manage**, Sam **Contribute**, an email guest **View** until a date with downloads off, an active quick link, and Household / People / Link |
| `03-photos.png` | 1080 × 1920 | Photos mid-scroll with the rail's month bubble |
| `04-albums.png` | 1080 × 1920 | Album cover hero, option B icon row, two contributors ("2 people can add") |
| `05-files.png` | 1080 × 1920 | Files, All files, two pinned folders above Folders |
| `06-backup.png` | 1080 × 1920 | Backup while uploading: confirmed counts, route and steps |
| `07-viewer.png` | 1080 × 1920 | The viewer on a large photo, with the **Original** pill |
| `08-themes.png` | 1080 × 1920 | You > Appearance > Colour, the four themes with harbour selected |

All ten are opaque RGB PNGs, well under Play's limits. `manifest.json` records
each one's size, mode, bytes and SHA-256. `listing-preview.png` (2500 × 910) is
the review contact sheet and `demo/` holds the raw captures; neither is an upload.

Tablet screenshots are **skipped**: this pack only qualifies the phone layout,
and the preview's tablet rendering was not reviewed for the store.

## Headlines

| Shot | Eyebrow | Headline | Subline | Status |
| --- | --- | --- | --- | --- |
| 01 Own cloud | Bring your own storage | Your photos. / Your own cloud. | Keep originals in your Backblaze B2 account. We run the app. | Approved by the user 2026-11-27 |
| 02 Sharing | Fully featured sharing | Share it / your way. | Albums, folders or files. Choose who can view, add or manage, and for how long. | Approved by the user 2026-11-27 |
| 03 Photos | A home for your memories | Every memory. One home. | Photos, videos and files, together in your private library. | Headline: October `play-2026-10` line, reused |
| 04 Albums | Make more of your moments | Good moments. Better together. | Albums the people you choose can see and add to. | Headline: October line, reused |
| 05 Files | The useful things, too | Your files. Close at hand. | Folders for paperwork and plans. Pin the ones you open most. | Headline approved by the user 2026-11-27 |
| 06 Backup | Back up your phone | Your phone. Backed up. | Automatic backup on Android. See each photo arrive safely. | Headline approved by the user 2026-11-27 |
| 07 Viewer | Enjoy every detail | Every detail. Every original. | Enjoy your photos and favourites. Open the original with one tap. | Headline: October line, reused |
| 08 Themes | Make it yours | Your colours. Your way. | Pick one of four colour themes for the app on each device. | Approved by the user 2026-11-27 |

**Approved:** on 27 November 2026 the user approved the whole pack: all eight screenshots' eyebrows, headlines and sublines, the feature graphic line "Your photos. Your own cloud.", the listing copy and the 0.4.24 release notes.

**What the two new shots cannot show.**

- *Own cloud:* the frame shows Storage locations. The "10 GB included" figure is
  on the usage card higher up the same page and does not fit in one phone frame
  beside the B2 card. The managed location reads "Managed storage included with
  your account."
- *Sharing:* the per-person downloads switch is inside each row's editor. Opening
  one pushes Household / People / Link out of the frame, so each person's
  downloads setting appears as text ("Downloads & copies on", "Downloads off").
  The row editor's Revoke button also renders with an invisible label (white on
  transparent) in 0.4.24. That is a UI bug to fix separately; it is not in frame.
- The roles are labelled as the app labels them: View, **Contribute** (add) and
  Manage. The email guest's expiry is 29 days after capture, so the date moves
  with the capture day.


**29 November 2026:** `02-sharing.png` was re-captured at staging `d7340e4` after the share sheet's "By email" tab was renamed **People** (`cdc72b5`). The other seven screenshots are unchanged.

## Approved listing copy (2026-11-27, revised 2026-12-01)

Paste each field exactly as written. `docs/PLAY_STORE_OPEN_TESTING.md` records the same text.

**Revised on 1 December 2026, before the production release.** openBacky does
not sell plans through Google Play, so the listing no longer mentions plans or
payment. Two sentences were removed from the full description: "No card
needed." and "Connecting your own storage requires the My storage plan". The
plan sentence was also inaccurate: new hosted accounts can connect up to two
storage locations without a paid plan (`cloudflare/worker.ts`, signup
entitlements). The name, short description, screenshots and feature graphic
are unchanged.

**Revised again on 2 December 2026:** the beta notice moved from the end to the
first line, with the support address ("openBacky is in beta: tell us what isn't
working at support@openbacky.com."), so people can report problems before
leaving a review.

- **App name** (30 of 30 characters): `openBacky: Photo & File Backup`
- **Short description** (80 of 80 characters):
  `Back up photos to your own cloud. Share albums and folders your way. 10 GB free.`
- **Full description** (1,684 of 4,000 characters):

```text
openBacky is in beta: tell us what isn't working at support@openbacky.com.

openBacky backs up your photos, videos and files to storage you own, and lets you share them exactly the way you want. Connect your own Backblaze B2 storage and your originals live in your own account, at full quality, at your provider's rates. We run the app, so there is no server to set up.

Not ready to connect storage? Start with 10 GB of managed storage, free forever.

Your storage
• Keep originals in your own cloud. Connect Backblaze B2 storage for more space. Your free 10 GB remains available alongside it. B2 provider charges apply separately.
• Back up photos and videos from your Android device automatically, and see each one arrive safely.

Share it your way
• Share an album, a folder, a single file or just a few photos.
• Invite people from your household, by email, or with a link, and use several at once.
• Give each person view, add or manage access, with an optional expiry and a separate downloads switch.
• Shared albums others can add to, with who added each photo.
• Check who can see any photo, and find everything shared with you in one Shared tab.
• Send photos from your gallery's share menu straight into a folder or a shared album.

Your library
• Browse by month, search, open full originals and play videos.
• Collect photos in albums without duplicating originals.
• Keep photos and paperwork together. Pin the folders you open most, and keep scans and receipts out of Photos.
• Pick one of four colour themes.

Private by default, with no ads. openBacky is open source under the MIT licence.

Create an account with your email and sign in using a private, one-use link.
```

Policy notes:

- No prices, plans or payment, and no steering to outside payment. openBacky
  does not sell plans through Google Play.
- The Android app never sells plans: Plans & billing and every checkout control
  are hidden on the native platform (`src/lib/shell-destinations.ts`,
  `src/lib/Billing.svelte`, `src/routes/+page.svelte`), and no purchase control
  is in any screenshot.
- No competitor names.
- No "cheaper", "end-to-end encrypted" or "export everything" claims.

## Design

Harbour tokens from `DESIGN.md`: shell `#0D5A55` with its arched edge, page
`#F2F6F5`, secondary text `#C8E6E1`, ink `#10272A` for the phone frame, and
apricot `#FFB164` only as a mark (the eyebrow dot and the feature graphic's
short bar). Type is the app's self-hosted Archivo, rendered in Chromium; the
renderer fails if it does not load. The wordmark is spelled **openBacky** with
the approved whale (`static/icons/brand/whale-512.png`) shown white. The
feature graphic reuses `backy-harbour.svg` (kept in this pack since the sign-in
illustration was retired on 2026-12-04; it was `static/auth/backy-harbour.svg`), unchanged and uncropped at half size against the right edge; its
sun and folder are part of that artwork. The illustration's first pixel column
is stretched to its left, so open sky and sea keep Backy's tail clear of the
shell's arched edge. Every element stays at least 24px inside the canvas
(revised after coordinator review on 27 November: the first render clipped a
cloud at the top edge and let the tail run into the shell).

## Provenance

Every phone image is a capture of the real app compiled into the static preview
(`bun run preview:build`) with its fictional sample data, at 390 × 700 CSS
pixels, DPR 3, `?controls=hide&phone=1` (the simulated Android shell) and
reduced motion. Backup uses the preview's `backup=uploading` state. Pinning the
two folders is done through the app's own folder settings. Nothing is painted
over the captures. The capture fails on any page error, a transfer problem in
the header, horizontal overflow on Photos, or a missing rail bubble, Original
pill or contributor line. It also fails if the B2 location is not Connected, a
purchase control or price is on the storage page, or the share sheet's roles,
guest expiry, quick link or three ways to share are not in view.

The only photos are the preview's two marketing samples
(`marketing-site/assets/family-beach.jpg`, Natalya Zaritskaya / Unsplash, and
`family-moment.jpg`, Xavier Mouton Photographie / Unsplash; credited on the
website). Video tiles come from the preview's own sample clip
`preview/samples/weekend.mp4`, added with the preview in `e92c852`. There is no customer media and no
CC BY-SA prototype material.

Two preview fixtures changed for this pack, both in `preview/api.ts`. Production
code is unchanged, and every name is fictional.

- The first sample album returns its contributors (Alex and Jamie Morgan) in the
  shape `server/albums.ts` returns, so the hero shows its people.
- The second sample album, "Family favourites", returns access in the shape the
  hosted worker returns:
  - household grants: Jamie Morgan, Manage; Sam Taylor, Contribute;
  - an email guest, `robin.lee@example.test`, View for 30 days with downloads off;
  - an active 7-day quick link.

  Its contributors are Alex, Jamie and Sam to match.

The B2 location is the preview's existing sample connector ("Family cloud",
bucket `sample-archive`, prefix `photos/`). There are no real bucket names, keys
or accounts.

These are browser captures. They do not qualify native permissions, backup,
background work, gestures or system UI.

## AI labels

Earlier packs labelled all assets AI-created or edited with operator
approval. For this pack: the screenshots and feature graphic were composed by
an AI agent (Claude) from real UI captures and existing artwork, so label all
nine **AI-created/edited**. The icon is the unchanged approved master that was
labelled before; keep its existing label. The labels are the operator's choice
in Console.

## Reproduce

From the worktree root, with Playwright Chromium installed:

```sh
bun install --frozen-lockfile
bun run preview:build
bun store-assets/play-2026-11-harbour/capture.mjs
bun store-assets/play-2026-11-harbour/render.mjs
```

`render.mjs` writes its frame pages to a temporary folder, copies the icon,
regenerates the contact sheet and `manifest.json`, and uploads nothing.
Rerunning against newer source can change the UI and the hashes.
