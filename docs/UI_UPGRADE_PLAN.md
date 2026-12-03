# openBacky UI upgrade plan

PLANNED. Written 2026-11-26 from source commit `1bad461` (equal to
`origin/staging` at the time). Nothing here is implemented. This plan replaces
the Daylight Archive / Archive Fold look and reorganises the mobile app while
keeping every existing feature, permission and data rule. Mobile comes first;
tablet and desktop follow in their own phase.

The clickable prototypes and research behind it are local evidence, not part
of the repository: `/Users/ashish.ansurkar/Documents/openbacky/factory/evidence/ui-upgrade-study-1126a/`
(`prototype/harbour-features.html`, `prototype/thumbnails.html`,
`prototype/viewer.html`). They contain CC BY-SA photos from Wikimedia
Commons, so never copy them into the repository. This document is the
normative specification; the prototypes only illustrate it.

## Agreed with the user (2026-11-26)

- Look E, **harbour teal and apricot**, light theme only. No dark mode.
  Update 2026-12-03: the user added **Dark ink and coral** as a fifth colour
  theme (`data-theme=ink`), chosen like the others; it is not a dark mode and
  Harbour (light) stays the default. See DESIGN.md "Themes".
- Curves inspired by Collect: arched page headers, rounded cards and sheets,
  a round main action button (a 60px circle since 2026-11-27, 52px on compact
  phones since 2026-11-29; first a soft "blob").
- **No paper texture.** It is barely visible under photos, warm against the
  cool palette, and costs a 584 KB image on every page.
- Navigation: **Photos, Albums, Files, Shared** in a floating bottom bar with
  a separate search button. The account avatar opens a You page that holds
  everything else.
- **Library stays one library.** Photos and Files are two doors onto it (see
  [Library model](#library-model)).
- Thumbnails show state only. Item actions move to selection, a long press
  and the viewer. A long press to favourite on phones is acceptable.
- Favourites stay in the viewer. Photos has **Favourites** and **Recently
  added** chips next to the storage chip. The separate Recent page goes away.
- The viewer design is locked, including the black screen when a photo is
  tapped (see [Viewer](#viewer)).
- Sharing model: three rules (see [Sharing model](#sharing-model)). Sharing a
  selection of photos leads with **New shared album**.
- New features: **Pinned folders** and an optional **Keep this folder out of
  Photos** switch.
- The design must look good with ordinary, badly lit or cluttered photos,
  screenshots and receipts, not only with polished pictures.

## Decisions (recommendations accepted 2026-11-26)

The user accepted the recommended option in each item below.

1. **Styling approach.** Recommended: new tokens and components on the
   existing plain CSS, removing old rules screen by screen. Alternative:
   Tailwind 4 with shadcn-svelte. With 419 `!important` rules in unlayered
   CSS, Tailwind utilities would lose to old rules for most of the
   migration, so the alternative only makes sense after the old CSS is gone.
2. **Font.** Recommended: Archivo (SIL Open Font License, self-hosted)
   everywhere, retiring Source Sans 3 and the album-name Lora. Alternative:
   keep Source Sans 3.
3. **Android Backup tab.** Recommended: a fifth bottom-bar tab when native
   sync is available, because backup is the main reason to install the app.
   Alternative: reach Backup from the upload status line and the You page.
4. **Marketing site and Play Store screenshots.** Recommended: align them in
   the final phase so the public site matches the app at release.
5. **Keep this folder out of Photos.** Recommended rules:
   - Only the folder's owner can switch it. It is off by default.
   - It applies to subfolders.
   - It hides the folder's photos and videos from the Photos timeline and
     from Recently added, for everyone who sees that folder.
   - Favourites, Search, Albums and Files are unaffected. A favourite stays
     a favourite and still appears in the Favourites view.
6. **How phases reach staging.** Gitea auto-merges `agent/` PRs into
   `staging`, and staging auto-deploys. Recommended: an integration branch
   that phase branches merge into, with a PR to staging at three milestones
   (A: Phases 2–4; B: Phases 5–7; C: Phases 8–10). In practice the
   integration branch is this worktree's `ashishventures/UI-upgrade`; at each
   milestone it is pushed as `agent/ui-upgrade` (`git push origin
   HEAD:agent/ui-upgrade`) for the staging PR, so Gitea treats it like other
   agent PRs.
   Alternative: every phase PR goes straight to staging, which requires each
   phase to leave the whole app coherent.

## Design specification

### Colour tokens (light only)

| Token | Value | Use |
|---|---|---|
| `shell` | `#0d5a55` | Arched headers, selection bar |
| `on-shell` | `#ffffff` | Text and icons on the shell |
| `shell-muted` | `#c8e6e1` | Secondary text on the shell |
| `accent` | `#0c6660` | Buttons, links, selected tabs, focus |
| `on-accent` | `#ffffff` | Text on accent |
| `signal` | `#ffb164` | In-progress marks, favourite stars, scroll handle |
| `on-signal` | `#2a1500` | Text on signal fills |
| `bg` | `#f2f6f5` | Page background (no texture) |
| `surface` | `#ffffff` | Cards, sheets, bottom bar |
| `tint` | `#dbefeb` | Selected chips, quiet buttons, icon wells |
| `ink` | `#10272a` | Main text |
| `muted` | `#4e6366` | Secondary text |
| `line` | `#dce5e3` | Dividers, card outlines |
| `danger` | `#b4232c` | Trash, delete, failed |

**Signal rule.** Apricot is for fills and marks only, never for text on the
light background; it fails contrast there. Text on an apricot fill uses
`on-signal`. All text pairs above pass 4.5:1.

### Shape and type

- Archivo for all text (pending decision 2). Page titles 30px/700, section
  headings 18px/650, body 16px, labels 12–14px/600.
- Radii: tiles 6px; chips and pills fully rounded; cards 24–28px; sheets 36px
  at the top; icon wells 14–16px.
- Page headers are the shell colour with an elliptical arched bottom edge. When a
  header condenses on scroll, the arch flattens into a bar with rounded bottom
  corners (`--radius-card`) at the same height (user decision 2026-11-27,
  "A3"; a clip path eased by the condense progress, snapped under reduced
  motion). On an album with a cover the title sits large at the cover's
  bottom-left on an ink scrim and moves into the condensed bar on scroll.
- The main action button is a true 60px circle in the accent colour (user
  decision 2026-11-27, replacing the soft blob shape): equal width and height,
  `border-radius: 50%`, no blob path. A press squashes it and it springs back
  round; the container transform into the Add sheet starts and ends as a circle.
- Remove the Archive Fold chamfers, the paper texture and their CSS.
- Shadows: the bottom bar, floating buttons and sheets only.

### Navigation and routes

Phones: a floating bottom bar with Photos, Albums, Files and Shared, a
search button, and Backup as a fifth tab on Android if decision 3 is
accepted. Since 2026-11-27 (user decision, "G2", replacing the pill beside a
separate 64px search circle) it is one frosted-glass pill with a 46px search
icon at its end after a thin divider. Since the phone polish of 2026-11-27 the
glass is dense (88% surface, 28px blur) so text behind it blurs away, tabs are
muted, and the active tab is `accent` with a bold label and a small apricot
(`signal`) mark above its icon that springs between tabs (user decision,
replacing the apricot bubble). See `DESIGN.md`. The avatar in each page header opens the You page:
profile and sign-in, devices, storage, free up space, trash, household,
plans and billing, activity, system status, admin and settings.

Every existing address keeps working:

| Today | New home |
|---|---|
| `/library` and `/library?mode=media` | Photos |
| `/library?mode=documents` | Files, Documents view |
| `/library?mode=files`, `/library/<folder>` | Files, All files view |
| `/recent` | Photos with Recently added on |
| `/received`, `/received/<id>` | Shared, From others |
| `/shares` | Shared, Your links |
| `/albums`, `/albums/<id>` | Albums (unchanged) |
| `/device-backup`, `/device-cleanup` | Backup (tab on Android, also from You) |
| `/storage`, `/storage/free-up-space`, `/trash`, `/users`, `/billing`, `/activity`, `/operations`, `/account`, `/config`, `/inbox` | You page sections (Inbox also from the bell) |

`src/lib/native-back-navigation.ts`, deep links, the static preview routes and
notification links must use this table.

### Library model

The Library is one collection. Photos and Files show it two ways; both use
the same storage chip (All storage, openBacky storage, each connected
storage).

- **Photos** is today's Media view: every photo and video across folders,
  newest first, with the scroll rail. Chips: storage, Favourites, Recently
  added (sorts by date added). View options keeps sort, grouping, type and
  date filters.
- **Files** is today's Documents and All files views, as a two-way switch.
  All files has folders, breadcrumbs, and a storage tag on each folder when
  All storage is chosen. **Pinned** folders sit at the top.
- Folders shared with you appear in Files with the owner's name, and their
  photos appear in Photos with the owner's avatar, as today.
- Add in Files uploads into the open folder or creates a folder.

**Where an upload from Photos is saved** (keeps today's
`defaultUploadDestination` order; accepted changes marked):

1. If the storage chip names one storage location, save to that location.
2. Otherwise use the destination used last. Today only the storage location
   is remembered and files land at its top level; accepted change: remember the
   last folder too.
3. Accepted change: when nothing has been chosen before, a top-level
   **Uploads** folder in openBacky storage, created on first use. Today this
   is the top level of openBacky storage itself.

Tapping Add opens one sheet: "Saving to: openBacky storage / …" with Change,
and a Choose photos button. Accepted change: the destination line and the picker
button share one step instead of today's separate "Choose upload
destination" step first. The sheet says the photos will appear in Photos
wherever they are saved, because Photos shows every photo across folders.
If the chosen folder is kept out of Photos, the sheet says so. Album uploads
keep using the album's own upload destination, and automatic backup keeps
the destination chosen in its setup.

### Thumbnail rule

At rest a thumbnail shows only facts. Each corner always means the same:

| Position | Shows |
|---|---|
| Top left | Selection circle, only while selecting. At rest on the Android app's Photos, where it lives: a 26×14 pill, phone half and Backy half, lit where the item is (apricot dot when only on the phone); while selecting it moves beside the circle. Phone tiles select too; the selection bar then shows "N selected · a phone only · b on both" with Back up, Free up, Share and Delete… (this phone, openBacky or everywhere), as `src/lib/phone-actions.ts` plans them |
| Top right | Favourite star (apricot), or backup state on On this phone |
| Bottom left | Owner or uploader avatar, plus reactions such as "❤ 3" |
| Bottom right | Video length |
| Centre | Upload progress, Paused or Unfinished |

Marks sit on small dark blurred discs so they read on white receipts and dark
photos. Selected tiles shrink inside a teal ring. Filtering an album by
person dims other people's photos instead of using colour strips.

On phones the star and the "…" menu leave the tiles. Their actions move to:

- **Selection**: tap Select or long-press. Holding a tile for about 450ms
  selects it at once, with the press-in, and releasing keeps selection on and
  never opens the viewer (user decision 2026-11-27, phone feedback round 2).
  From there a sideways drag selects across tiles and a vertical swipe
  scrolls. The bottom action bar shows Share, Album, Move, Download, Trash and
  More, all visible without scrolling, and steps aside while a drag-select runs.
- **Action sheet** (the former long-press sheet): Favourite, Share, Add to
  album, Move or copy, Rename, Download, Details and Move to Trash. It opens
  from each tile's accessible More actions control and, on desktop, from a
  right-click; a long press no longer opens it.
- **The viewer**, which has the star and every file action.

Keyboard and screen-reader users must not depend on gestures. Each tile keeps
an accessible "More actions" control that opens the same sheet. On desktop,
hover reveals the star and menu, and both are reachable by keyboard focus.

### Scroll rail and jump to date

On Photos, in Files and inside albums a thin rail appears while scrolling,
whenever the content scrolls at all, and fades after about 1.6 seconds. Since
phone feedback round 2 (2026-11-27) it reserves no gutter: it floats over the
content on a transparent track, and only the handle and the month bubble
show, with an edge and shadow that read over photos. It ends above the Add
button and the selection bar, and steps aside while a drag-select runs. Its apricot handle can be dragged and shows the
month being passed. Since 2026-11-27 (user decision, option B) the handle
carries a **month bubble** instead of a separate calendar button: a dark pill
("Jul 2026 ▾") naming the section at the top of the view; with Recently
added that is the month the items were added. It shows whenever the rail does and fades with it. A tap
on it opens **Jump to a date** (year chips and a month grid, empty months
greyed out) and keeps the rail up until the sheet closes; a drag that starts
on it scrubs like the handle. Its name is "Jump to a date, currently ‹Month
Year›". Keyboard users reach the same sheet from **Jump to a date** in View
options (and the Photos month headings). Behaviour otherwise matches
`MobileTimeline` (loaded items, date jump, stop).

### Viewer

Photo:

- Top: back, then the date with where the photo lives (or "Album · 4 of 28"),
  then a details button. Since 2026-11-27 (user decision) an **Original**
  pill sits just before details for photos whose original differs from the
  1440px preview (larger, or a format the preview converts such as HEIC or
  RAW) when the original may be downloaded. A tap loads it (a small ring
  turns meanwhile); pressed, the pill keeps the label "Original" with a check
  on the accent (2026-11-30, user decision), and Details reads "Loaded at
  W × H" from the decoded original. Another tap returns to the preview. More
  and Details keep Show original, in step.
- The photo on the light background. Pinch and double-tap zoom as today.
- Move between items by swiping, with the arrow keys, or with the next and
  previous buttons on wider screens. **No thumbnail strip**: it was removed
  on purpose on 2026-11-09 (`8c199c7`) and stays out. The prototype in the
  evidence folder still shows one; ignore it.
- Action bar: Share, Favourite, Album, Download, Trash, More. The favourite
  star turns apricot and a short "Added to favourites" note appears.
- Shared albums: "Added by Jamie · 2 days ago" and reaction chips above the
  action bar.
- Tapping the photo hides all controls and shows it on black. Another tap
  brings them back.
- Details sheet: date, file name with rename, size and dimensions, where it
  is saved, **who can see it** (including **In albums**), preview or
  original, thumbnail focus, private tags, uploader, technical details. Leave
  room for the V2 discussion panel (`docs/V2_PLAN.md`).
- More sheet: slideshow, rename, move or copy, show original, download
  options, thumbnail, album cover, tags, details. Save to Library stays for
  items shared with you.

Video: the same top and action bar, floating over the video on black. The
controls are a compact dark glass bar laid over the bottom of the video (user
decision 2026-11-27, replacing the earlier light panel under the picture): seek
bar with loaded range and apricot handle, play, volume, quality, fullscreen
(no 10-second buttons since phone feedback round 2: double tap, J/L and the
seek slider skip). While playing, the glass bar and the viewer's bars fade
after 3 seconds so the video fills the screen. A tap plays or pauses and
brings them back (user decision 2026-11-27). The user reviewed this glass bar
and kept it as it is (2026-11-27). A Playback sheet offers Auto, 1080p, 720p and Original, plus volume, remembered
on the device. Everything in `docs/CUSTOM_VIDEO_PLAYER.md` remains, including
keyboard shortcuts and the Media Session.

### Sharing model

Three rules the interface teaches:

1. Everything uploaded lives once, in the Library.
2. Folders are where things live. Albums are lists that point at photos;
   adding never copies and removing never deletes.
3. You share an album or a folder, not the whole library. A link is for a
   one-off.

Interface changes:

- Sharing a selection opens one sheet. Options in order: **New shared
  album**, **Add to an album**, **Share just these** (today's hidden
  collection), **Send a link**. For mixed selections, albums are unavailable
  and "Share just these" leads. One file keeps today's file sharing.
- Album pages explain "Nothing is copied" in the Add sheet's first line and the
  empty album, not on the page (user decision 2026-11-27, option B "one icon
  row"). The cover carries the count line ("12 items · 2 people can add",
  "Shared by Jamie"; never "Yours") and the people avatars at its bottom right;
  without a cover both take a row under the header title. Under the cover one
  row of 44px circles: Add (solid accent), Share, Select (pressed while
  selecting, "Done"), View options (an apricot dot with an ink ring when the
  view differs from the defaults), a media type chip such as "Videos ✕", then
  More. Photos/Videos moved into View options as "Show: All · Photos · Videos";
  hidden collections keep the full file type list. The avatars open the person
  chips in a row under the icons (a Back layer; Escape closes it). Wide screens
  keep the order with labels beside the icons.
- The album, file and folder share sheets share one design: a list of
  everyone with access, each with their role (view, add, manage), expiry and
  a separate downloads switch, then **Household**, **People** (2026-11-28: was By email; people are found
  by email or @username) and **Link**
  to add more. Several ways can be active at once.
- The viewer's Who can see it lists albums by name, people and links.

**Adding to albums** uses one picker in both directions:

- *From an album* (Add in the album header) a sheet offers **From your
  library** first ("Pick photos you've already uploaded. Nothing is
  copied.") and **Upload new photos** second, showing the album's upload
  folder with Change for people allowed to change it. Uploads by
  contributors to albums shared with them work as today.
- *From your library* opens full screen and looks like Photos already in
  selection mode: storage, Favourites and Recently added chips, search, day
  groups and the scroll rail. Accepted change: photos already in the album stay
  visible but dimmed with an "In album" mark (today they are hidden), so the
  timeline keeps its shape. The bottom bar says "Add 12 to Sunday at
  Gran's".
- *From Photos* (Album in the selection bar, the long-press sheet or the
  viewer) a sheet titled "Add 12 photos to an album" lists **New album**
  first (name it inline, then Create and add), then albums you can add to,
  most recently updated first, with search. Accepted change: tick more than one
  album; the button reads "Add to 2 albums". Today the bulk sheet takes one
  album.
- After adding, a note offers Open album, and for a new album, **Share it**,
  which leads into the album share sheet.
- Albums hold photos and videos only. If a selection includes documents, the
  sheet says how many will be skipped and offers Share just these instead.
- Deleting something that is in albums names those albums.

**Privacy rule.** Membership in someone else's album is reported without
naming that album or its audience, exactly as `server/deletion-impact.ts`
does today.

### Files, pinned folders and keep out of Photos

- Pin or unpin a folder from its header or its long-press sheet. Pinned
  folders are per person and appear first in Files.
- A folder settings sheet holds Pin, Keep out of Photos (owner only, see
  decision 5) and Share folder.
- Move to folder from a Photos selection lists pinned folders first and says
  the files are moved, not copied.

### Backup

- The Backup page leads with a tracking card: confirmed counts ("3 of 8
  photos"), time left, a curved route from the phone to the destination,
  and the steps Found, Uploading, Safe. Below: Arrived today, history, and
  What's backed up.
- Setup keeps the four steps (What, Where, Organize, Review) and every
  choice: media types, existing and new items, folders with upload counts,
  destination tree, keep or combine folders, matching albums, Wi-Fi only and
  the other conditions.
- On this phone keeps its filters (All, Not uploaded, Uploaded), the folder
  switcher and per-photo backup marks.
- Progress uses confirmed work only. Native permission, background and
  account-change states stay as they are.

### Motion

Added 2026-11-26 at the user's request: soft, modern motion wherever it helps
people follow what changed, plus quiet moments of delight. The user asked
for a **new motion system rather than the existing one**, so the upgrade
replaces `src/lib/motion/` (`tokens.css`, `transitions.ts`,
`viewer-morph.ts`, `sheet-drag.ts`, `moments.css`, `preferences.svelte.ts`)
and the patterns in `docs/MOTION_PLAN.md`. Old code is removed as each phase
moves its screens across, and the folder is deleted once nothing imports it.

**Principles**

- **Continuity.** Things grow from where they came from and return there:
  a thumbnail becomes the photo, a button becomes its sheet, a folder tile
  becomes the folder page.
- **Physical and interruptible.** Movement uses springs, not fixed curves.
  Any animation can be caught mid-way by a finger or a new tap, and a
  gesture's speed carries into the spring when it is released.
- **Instant response.** Feedback starts on the first frame; nothing waits
  for an animation to finish before accepting input.
- **Calm effects, lively space.** Fading and colour changes never bounce;
  movement and size changes may settle with a little bounce; real bounce is
  kept for small rewards such as a favourite.
- **Felt as well as seen.** ~~On Android, key moments get a light haptic tick.~~
  Haptics are off by user decision (2026-11-27): no component calls them and
  there is no setting. The module and the `@capacitor/haptics` dependency were
  removed for Android 0.4.19 (2026-11-27); the haptic mentions in the Patterns table are not active.

**Motion tokens.** One source file defines springs by perceived duration and
bounce, the way current platform design systems do, and generates both CSS
`linear()` easings and the values the JavaScript spring uses. Starting set:

| Token | Duration | Bounce | Use |
|---|---|---|---|
| `space-fast` | 0.35s | 0.15 | Small moves: chips, pills, ticks, the tab indicator |
| `space` | 0.5s | 0.2 | Sheets, cards, shared elements, page moves |
| `space-slow` | 0.7s | 0.15 | Large moves: folder to page |
| `open` | 0.45s | 0 | Photo to full screen from its tile (quicker, no overshoot; user decision 2026-11-27) |
| `fade-fast` | 0.15s | 0 | Hover, press, colour |
| `fade` | 0.25s | 0 | Crossfades, controls appearing |
| `reward` | 0.45s | 0.4 | Favourite, Shared, Safe |

**Building blocks** (new modules, replacing `src/lib/motion/`)

| Module | Job |
|---|---|
| Spring engine | A damped-spring solver that keeps velocity, reverses smoothly when interrupted, and drives the Web Animations API or a frame loop |
| Shared-element transitions | The View Transitions API for thumbnail to viewer, cover to album, folder to page and tab changes, with direction (forward, back, sideways); a spring-driven fallback where it is unavailable; skipped instantly when the user acts |
| Gestures | Pointer tracking with velocity, axis lock and rubber-banding, handing off to the spring engine: sheets, viewer swipe and drag down, pull to refresh, the date rail |
| Presence | Enter and exit for sheets, menus, toasts and popovers using CSS `@starting-style` where supported, otherwise the spring engine |
| Scroll-linked effects | Header condensing and rail visibility with CSS scroll-driven animations where supported, otherwise a light frame loop; excluded from "wait for animations" checks because scroll timelines never finish |
| Haptics | Off by user decision (2026-11-27). The `@capacitor/haptics` module and dependency were removed for Android 0.4.19 |

**Patterns**

| Where | Motion |
|---|---|
| Tabs | Direction-aware page slide with fade; the active pill springs between tabs; labels shift weight using Archivo's variable axes |
| Arched header | Condenses as you scroll: the arch flattens and the title moves and scales with `transform`. Archivo's width axis is not animated (it is not a cheap property); the condensed state may use a narrower width as a settled style |
| Blob button | Container transform: the button morphs into the Add sheet and back; it softly squashes when pressed |
| Search | The search button at the end of the bar expands into the search field |
| Thumbnails | Each photo resolves from a soft blurred placeholder; sections reveal gently as they scroll into view, never as a page-load parade |
| Selecting | Tiles spring into their ring; the check draws; haptic tick; the action bar rises from the bottom bar and the count rolls |
| Long press | The tile sinks slightly under the finger and is selected while still held (round 2 phone feedback); no haptics |
| Favourite | Reward spring on the star with a small apricot spark; haptic tick |
| Sheets | Follow the finger with velocity hand-off and snap to medium or full height; the page behind recedes slightly |
| Toasts | Stack at the bottom; swipe to dismiss; newer ones push older ones back |
| Scroll rail | Fades in on scroll; the handle grows when grabbed; the month bubble rides along; haptic tick on each month |
| Jump to a date | A quick spring scroll to the month |
| Upload status | Progress springs forward; a soft apricot sheen only while uploading; a success tick when everything is safe |
| Viewer | Shared-element open and close from the thumbnail; drag down scrubs the close; swipe carries velocity to the next photo; the background eases to black; the photo lifts as Details rises |
| Albums | The mosaic card morphs into the album page; covers sink when pressed |
| Files | The folder tile morphs into the folder page; breadcrumbs slide by direction; a pinned folder springs into the Pinned row |
| Sharing | Options arrive in a short cascade; Shared and Link copied draw a check with a reward spring |
| Backup | The dot travels the curved route while uploading; steps fill in order; arriving thumbnails slide into Arrived today; Safe draws its check with a haptic tick |
| Pull to refresh | Rubber-band pull with Backy; haptic at the refresh point |
| Numbers | Counts and storage figures roll digit by digit |

**Rules that remain** (they protect people and performance, not style):

1. **Reduced motion is respected.** With the system setting on, movement
   becomes an immediate change or a short crossfade, and haptics follow the
   app setting.
2. **Motion never delays input** and never hides or fakes confirmed state.
3. **Only cheap properties move**: `transform`, `opacity`, `clip-path` and
   `filter`. Nothing in a grid animates layout. Loops pause while the app is
   hidden.

Gentle idle loops are allowed where they add life, within those rules. A new
`motion` browser spec replaces the current one and checks interruption,
reduced motion and that no transition blocks a tap; the `reduced-motion`
Playwright project runs every phase's specs.

## Phases

Each phase runs in its own worktree from the integration branch (or
`origin/staging`, per decision 6), follows the factory workflow in
`AGENTS.md`, captures before-and-after evidence at 390px and 1440px, saves a
memory summary, and keeps the static preview working
(`docs/VISUAL_PREVIEW.md`).

**Test scope (user decisions, 2026-11-26).** Phases and tasks run
`bun run check`, `bun run test`, `bun run build` and `bun run preview:build`,
and no browser tests. They still update the browser specs their change
affects and list which ones they changed. All browser testing happens once
at the end of the upgrade: the full Chromium suite, compared with the Phase 0
baseline below, plus every changed spec in `mobile-webkit` and the motion
specs in `reduced-motion`. Later on 2026-11-27 the user narrowed the final run
to **Chrome only** (`--project=chromium`): known failures that appear only in
the other projects are recorded as not run. On 2026-11-27 the user confirmed that the final browser run waits until **all** implementation is finished, including the phone-feedback rounds and Phase 11; the first final-run attempt (10c) was paused with its fixes kept. The final run uses four-way parallelism (`--workers=4`, or `--shard=i/4` with merged blob reports when split across processes), without changing `playwright.config.ts`: specs start their own servers on port 0 with temporary data folders, so files are isolated. Failures that appear only under parallel load are re-run alone before they count.

### Phase 0: preparation

- Commit or ship the uncommitted Impeccable 4.11.0 update and refreshed docs
  on `ashishventures/UI-upgrade`, so phase branches start clean.
- Build the **feature checklist** (appendix) into a tracked table with an
  owner phase per row, and review it with the user. Done:
  [UI_UPGRADE_CHECKLIST.md](UI_UPGRADE_CHECKLIST.md).
- Record the **test baseline**: run `bun run check`, `bun test` and
  `bun run test:browser` on the starting commit, and list the tests that
  already fail, so later regressions are not confused with old failures.
- Update the locked-style rules: the UI section of `AGENTS.md`, `DESIGN.md`,
  `docs/UIUX.md` and `PRODUCT.md`, replacing Daylight Archive with this
  direction. Mark it in progress.
- Capture "before" screenshots of every page from the static preview.

Exit: the user approves the checklist, the open decisions are settled, and
the baseline is recorded.

**Baseline recorded 2026-11-26** on `537a09a` plus documentation commits:

- `bun run check`: 0 errors, 0 warnings.
- `bun run test`: 1002 pass, 4 fail, all environmental: two video poster
  tests (local FFmpeg lacks `zscale`), "serves the PWA shell" (needs a
  production build first), and the self-hosted password replacement test
  ("database is locked").
- `bunx playwright test --project=chromium`: 561 pass, 12 fail, 5 skipped.
  Failing: all nine `marketing-archive.spec.ts` tests;
  `core.spec.ts` "Library and Albums retain square thumbnails without
  stretching sparse rows" and "Library loaded selection respects visible
  files, filters and pagination in every layout"; `library-controls.spec.ts`
  "media card reactions stay top left and yield to selection controls".
- The full five-project run (2,890 tests, one worker) takes many hours here,
  so other projects are checked per phase with the affected specs. The full
  Chromium suite runs only at the end (see "Test scope" above).

### Phase 1: server features (no visible change)

Load `dual-runtime-parity` and `migration-safety`.

- **Pinned folders**: a per-user table and API (list, pin, unpin) in
  `server/` and `cloudflare/worker.ts`. SQLite `SCHEMA_VERSION` 41, D1
  migration `0060`.
- **Keep out of Photos**: a folder flag, owner-only write, applied to
  subfolders, excluded in `server/library-feed.ts` and its Worker
  equivalent. SQLite 42 or the same version as pinned folders; D1 `0061` or
  the same migration.
- **Who can see it**: a read-only audience endpoint for an entry that returns
  album names for the owner's albums, people, guests and links. Reuse the
  `deletion-impact` queries and keep its privacy rule and the D1 limit of
  five branches per compound SELECT.
- **In album marks**: the album candidates request can return photos already
  in the album with an `in_album` flag instead of hiding them (opt-in
  parameter, so today's picker keeps working).
- Work split: one worker owns pinned folders and keep-out (one SQLite
  version 41 and one D1 migration `0060` covering both); a second owns the
  audience endpoint and In album marks (no schema change). The coordinator
  merges both and runs the combined checks.
- Tests: `tests/*.test.ts` and `tests/hosted-*.test.ts` for both runtimes,
  tenancy and permission boundaries, migrations, and subfolder inheritance.
- Add matching fixtures to `preview/api.ts`; the preview smoke test fails on
  unhandled requests.

Exit: both runtimes pass the new tests and `bun run cf:check`. No UI change.

**Done 2026-11-26** (merge `cd13661`, workers in Orca run
`run_499405ef0844`):

- Pinned folders: `GET /api/pinned-folders`, `PUT` and `DELETE
  /api/pinned-folders/<folderId>`; idempotent, 50 per person, inaccessible
  pins skipped and pruned.
- Keep out of Photos: `GET`, `PUT` and `DELETE
  /api/entries/<id>/keep-out-of-photos` (owner-only writes, returns
  `{keepOutOfPhotos, inherited}`); `keep_out_of_photos` on folder listings;
  the Photos feed hides kept subtrees for every viewer except with the
  favourites filter.
- Audience: `GET /api/entries/<id>/audience`, owner only, returning `albums`,
  `inOtherAlbums`, `people`, `guests` and `links`, each with its access route.
  Never names another owner's album; never returns token material.
- Album candidates: `include=in-album` adds `in_album`; the default response
  is unchanged.
- Schema: SQLite version 41, D1 `0060_folder_preferences.sql` (additive).
- Checks: `bun run check` clean; `bun run test` 1015 pass, 3 known
  environmental failures; Worker dry run with `--containers-rollout=none`
  passes (4540 KiB). The full `cf:check` container step needs a running
  Docker engine with buildx, which this Mac does not have.
- Known gaps for later phases: the older Recent view and in-folder media
  ignore keep-out; a folder's audience covers the folder and its parents,
  not its contents; received-album candidates have no In album mark.
- The `visual-preview` mobile Safari video test is flaky on unchanged
  staging too (it failed three of four runs there).

### Phase 2: theme and app shell

- **Motion foundation**: the motion tokens, spring engine, shared-element
  transitions, gestures, presence, scroll-linked effects and haptics, with
  their own unit and browser tests. Add `@capacitor/haptics`. Done in `16d2802`
  (`src/lib/animation/`, documented in `docs/ANIMATION.md`): View
  Transitions capture every tap, so the library skips a running transition
  on pointer down and re-sends the tap; call `presence()` at mount for
  `@starting-style` exits; physical-device haptics still need a phone test.
- Tokens, Archivo, radii, arched header and blob button as shared
  components. Remove the texture, chamfers and the eight hard-coded teal
  values in `src/`. Theme done in `438a88c` (tokens, Archivo variable
  weight and width, radius tokens, texture and chamfers removed; contrast
  table in `DESIGN.md`). The sign-in panel shows `static/auth/backy-harbour.svg` (Backy
  carrying files across a calm harbour), replacing the folded-prints art. That art
  was retired on 2026-12-04 for the theme-coloured `AuthArt` panel (`DESIGN.md`).
  Left for later: tile radii stay until Phase 3;
  `preview/browser.ts` and Android `layout/app_lock.xml` still carry old
  colours and fonts. Apricot (`signal`) is 1.6:1 on `bg`, so an apricot mark
  on a light surface needs a dark outline or an `on-signal` glyph to reach
  3:1.
- **Phone check and fixes (2026-11-27).** A real-phone check of the merged
  shell and viewer (findings in
  `factory/evidence/ui-upgrade-phone-check-1126/`) led to the fixes merged in
  `e88270b`: `src/lib/system-bars.ts` keeps Android bar icons readable over
  light layers (viewer with controls, search); `registerBackLayer()` in
  `native-back-navigation.ts` makes Back close only the top layer, and `Sheet`,
  the viewer sheets, the viewer and search register with it; `Sheet` closes by
  dragging its grip or header and by tapping the backdrop; header titles shrink
  to 22px before wrapping. The touch-drag root cause (a child's lost pointer
  capture read as a cancel) is fixed in `src/lib/animation/gesture.ts`. Still
  open: the viewer's Delete confirmation is not a Back layer (Phase 8 dialogs),
  and the hands-on phone checks (pinch zoom, haptics, fullscreen, Media
  Session, finger drag) wait for the user.
- Bottom bar, avatar and You page, search button, the upload status line in
  the header (replacing the unlabelled whale button but keeping Transfers),
  the storage chip, and the route table.
- Android: system bar colours; check the launcher, splash and notification
  colours still fit.
- Tests to update: `navbar-drawer`, `page-headers`, `library-segments`,
  `approved-ui`, `quiet-archive`, `visual-preview`, and other specs that
  match Daylight colours or the old bottom bar.
- Qualify on a phone with `install-on-phone` (back button, safe areas, bars).
- Motion: direction-aware tab changes and pill, header condense with
  `transform`, blob button container transform, search expansion, sheets
  with detents, stacked toasts, status-line progress and sheen.
- **App shell done on `ashishventures/ui-p2-shell`** (Phase 2C):
  - Route table in `src/lib/shell-routes.ts` (unit-tested): `/`, `/library`
    and `?mode=media` are Photos; `?mode=documents|files` and every
    `/library/<folder>` are Files (a folder always opens All files);
    `/shared` (From others) and `/shared?show=links` (Your links) are Shared,
    with `/received` and `/shares` rewritten there and `/received/<id>`
    kept as the detail address; `/recent` highlights Photos; You sections
    highlight nothing; `/device-backup` and `/device-cleanup` are the Backup
    tab only where native sync runs. Native Back from a You section without
    history goes to You.
  - **Android home is Photos** (user decision during Phase 2C, superseding
    "keep Albums"): Back on the plain Photos home exits, Back on `/albums`
    goes to Photos. Defined once as `nativeHomePath`/`isNativeHome`.
  - Gating lives in `src/lib/shell-destinations.ts`, read by both the
    sidebar and You, so they cannot drift. Device backup stays native-only
    on You, matching the drawer.
  - Components in `src/lib/shell/`: `ArchedHeader`, `BottomBar`,
    `BlobButton`, `Sheet` (shared sheet with detents and drag to close),
    `UploadStatusLine`, `YouPage`, `ToastStack`. `WhaleTransferStatus` is
    gone; `statusLine()` in `transfer-state.ts` never says "All safe" unless
    the whale status was up to date. (2026-11-28: the user dropped the "All
    safe" copy; finished transfers now rest as the Transfers icon.)
  - Tab, You and section changes navigate at once and then spring the page
    in by direction; an earlier View Transition version let a quick Back act
    before history was pushed.
  - The Android app shows a Refresh page button in the header in place of
    the drawer's.
  - Left for later: after both Phase 2 and Phase 4 merged, `src/lib/motion/`
    is still used by `Albums` (`liftCover`, Phase 6), `AppDialog`
    (`sheetDrag`) and `Recovery` (`notice`) (Phase 8), the contacts and
    share-import routes, and its `tokens.css` and `moments.css` in
    `+page.svelte`; each phase removes the uses on its screens; the launcher background is still the older teal
    (`#116A63`, Phase 10); a toast opened by a dialog still replaces the
    one before it, as today.

### Phase 3: Photos

- New thumbnail rule in `MediaCard.svelte`; owner and uploader marks;
  pending uploads.
- Favourites and Recently added chips; Recent page redirect.
- Selection mode with the full bottom action bar; long-press sheet;
  accessible More actions per tile.
- Scroll rail restyle and the Jump to a date sheet.
- Tests: Library, selection, favourites, timeline, pending-upload and
  `mobile-timeline` specs.
- Motion: blur-up loading, selection spring and check pop, long-press
  press-in, favourite burst, chip settle, rail fade and handle growth, smooth
  jump to a date.
- **Built on `ashishventures/ui-p3-photos`** (Phase 3):
  - `MediaCard` follows the thumbnail rule; `onMore` opens `TileActionSheet`
    (the long-press sheet, gated like the old tile menu) and `onDragSelect`
    selects by long press and drag. Without `onMore` (Albums, guests, device)
    a long press still selects. The viewer's tile hook is unchanged.
  - `SelectionActionBar` replaces the bottom bar while selecting on Photos;
    Files keeps `BulkActionBar` until Phase 5.
  - Recently added is Photos sorted by date added (`sort=uploaded`); `/recent`
    redirects there and Recent left the sidebar and You.
  - `CollectionControls` is a `Sheet` everywhere (Albums and Shared links too).
  - `MobileTimeline` has the Jump to a date sheet (`date-grid.ts`), also opened
    from each Photos month heading.
  - `PhotosAddSheet` and `upload-preference.ts` implement the destination order
    with a remembered folder and a single-flight Uploads folder. Files keeps
    its Add sheet until Phase 5.
  - Pull to refresh (shared `PullToRefresh`, Android only) is restyled with
    Backy on every tab that mounts it: Photos, Files, Albums, Shared, Search,
    Inbox and the Recovery pages. The Backup tab has none.
  - Left for later: drag selection does not auto-scroll at the edges.

Merged in `af12972`. Polish found at merge: the sheet close button's focus
ring is clipped at the top in the long-press and Jump to a date sheets
(Phase 8 dialogs and sheets). Phone checks are listed in the worker report
under `factory/evidence/ui-upgrade-phase3-photos/REPORT.md`. Milestone A
(Phases 2 to 4) is complete on the integration branch.

### Phase 4: viewer

- Photo and video viewer per the specification, including the details and
  More sheets, the black tap state and the Playback sheet. No thumbnail
  strip.
- Who can see it uses the Phase 1 endpoint.
- Motion: shared-element open and close, drag down that scrubs the close,
  velocity swipe between photos, controls fade, ease to
  black, photo lifting with the details sheet, favourite reward.
- Tests: `photo-viewer-controls`, `photo-zoom`, `custom-video-player`,
  `preview-back`, `motion`. Phone qualification for gestures and fullscreen.

Done in `2b94d75` (merge of `a1e4548`..`73a0811`), run in parallel with the
Phase 2 shell. New viewer-only modules: `viewer-sheet.ts`, `viewer-motion.ts`,
`ViewerDetails.svelte` and `src/viewer.css`. Still open:

- Done after the shell merge: the Library's `<MediaViewer>` in
  `+page.svelte` passes `onShare`, `onAddToAlbum`, `onMove` and `onCopy`
  behind the tile menu's access gates, and each sheet opens above the viewer
  (checked by hand in the static preview at 390px and 1440px).
- The static preview's share dialog throws `Cannot read properties of
  undefined (reading 'filter')` in `FileAccess` from the tile menu too: a
  preview fixture gap to fix with sharing in Phase 6.
- `src/lib/motion/viewer-morph.ts` keeps only `liftCover` for opening an
  album; delete it when Phase 6 moves that to `src/lib/animation`.
- The shell should import `src/lib/animation/tokens.css` and
  `animation.css`; the viewer imports them itself for now.
- Phone checks for gestures, fullscreen and Media Session are listed in the
  report.
- For the final browser run: `album-uploaders.spec.ts:84` and the
  `core.spec.ts` guest album test fail on `mobile-webkit` before Phase 4 too.

### Phase 5: Files and folders

- Files tab with Documents and All files, folders, breadcrumbs, storage tags.
- Pinned folders and the folder settings sheet, Keep out of Photos (owner
  only), Move to folder with pinned folders first.
- Motion: folder tile morphing into the folder page, pinned folder spring,
  direction-aware breadcrumbs.
- Tests: `library-all-files-accessibility`, `library-storage-preview`,
  `library-navigation`, plus new specs for pinning and keep-out.
- **Built on `ashishventures/ui-p5-files`** (Phase 5):
  - `folder-preferences.ts` orders pins (most recent first, as the server),
    gates Keep out of Photos (owner only; locked with the owner's name for a
    shared folder, locked as inherited under a kept-out parent, hidden in an
    administrator's view of another space), words it, lists Move destinations
    (pinned first, only where the tree allows) and gives breadcrumb direction.
    It calls `/api/pinned-folders` and `/api/entries/<id>/keep-out-of-photos`
    unchanged; a non-owner never requests keep-out (the read would be 404).
  - `FolderHeader` (sliding breadcrumbs, Pin, Folder settings),
    `FolderSettingsSheet` (Pin, Share folder, Keep out of Photos, Rename, Move,
    Copy, Details, Delete and People, gated as the old folder menu; Share opens
    today's `FolderAccess`), `PinnedFolders` and `MoveSheet` (move, copy and
    their bulk forms; the Photos selection bar and tile sheet use it too).
  - Folders shared with you show their owner: `/library-shares` has no person,
    so the client joins `/recipient-shares?direction=received` by share ID.
    Inside such a folder the page shows `SharedContext`.
  - Files Add is `PhotosAddSheet` with Files wording, a New folder action and
    the open folder as the destination; the old Add options sheet and the
    Choose upload destination dialog are gone. Shared folders keep
    `CollectionUpload` in the header.
  - A folder page's title is the folder name. A folder tile or pinned card
    grows into it with `sharedTransition` (a page slide without View
    Transitions; nothing with reduced motion).
  - File rows keep their existing Actions menu; only folders moved to the
    settings sheet.
  - Left for later: iOS Safari has no long press on file and folder rows
    (Android and desktop use `contextmenu`; the More control works everywhere).

Merged in `abd9826` (`FolderHeader`, `FolderSettingsSheet`, `PinnedFolders`,
`MoveSheet`, `folder-preferences.ts`; the old Add options and Choose upload
destination dialogs are gone). Open: Files selection still uses
`BulkActionBar` rather than the Photos selection bar; long file names wrap
awkwardly in the two-column folder grid; phone checks are in the worker report
under `factory/evidence/ui-upgrade-phase5-files/`.

### Phase 6: albums and sharing

- Album list with mosaic covers (title on the card, never on the photo).
- Album page wording; the shared share-sheet design for albums, files and
  folders; the selection share sheet with New shared album first.
- Deletion wording naming albums.
- Motion: mosaic card morphing into the album page, option cascade in share
  sheets, check draw and reward spring on Shared and Link copied.
- Shared tab: From others (received) and Your links.
- Tests: `albums`, `album-uploaders`, `sharing-ux`, `sharing-recovery`,
  `shared-links`, `received-hub`, `shared-import`, and `selection-share`,
  which asserts the old hidden-collection default and must change with it.

Merged in `05ce7d0`: `AccessSheet` (one share-sheet design for albums, files
and folders), `AlbumAddSheet`, `AlbumLibraryPicker`, `AddToAlbumSheet`,
`SelectionShareSheet`, `ShareCheck`, and the pure modules `selection-share.ts`,
`album-add.ts`, `delete-wording.ts` and `access-rows.ts`. Server, both
runtimes: `include=in-album` on received-album candidates, and `favourite=1` and
`connector=` on both candidate endpoints (the caller's own favourites; the
connector must be one the caller can use; anything else is a 400; Keep out of
Photos is not applied to the picker). The role label stays "Contribute" ("Can
add photos"). Album colour strips are replaced by dimming. Open: the mosaic
shows only on the lead album card (`/albums` returns one cover); Save a copy on
the album selection bar follows `canRemove`; phone checks are in the worker
report under `factory/evidence/ui-upgrade-phase6-albums/`. After this merge
only `tokens.css` and `moments.css` remain in `src/lib/motion/`, imported by
`+page.svelte`.

### Phase 7: backup

- Backup page tracking card, setup flow, On this phone, Free up space.
- Motion: route dot, step fill, arriving thumbnails, Safe check draw.
- Tests: `device-backup`, `device-library`, `device-cleanup`, `transfers`,
  `android-refresh`; Android contract tests if bridge data changes.
- Phone qualification on a real device for permissions and background work.

Built in `ad742d9` (merge of `7274b6f`..`e06fd87`) before Phase 3, since its
files don't overlap. Progress comes only from confirmed native counts
(`src/lib/device-backup-progress.ts`); the route dot sits at the confirmed
position and never runs ahead. Setup stays on `AppDialog`, which guards busy
saves and restores focus, until `Sheet` can do both. Preview states:
`?phone=1&backup=uploading|finishing|safe|permission`. Open:
- Phone checks: whether native `uploadProgress` survives completion (otherwise
  Safe never draws), permissions, background and power saving, Wi-Fi only,
  notifications, the Safe haptic, account change, connector arrivals and
  Android's recycle-bin confirmation.
- Opened as the Backup tab, the page still shows a back arrow; the header
  status line can say "Needs attention" (web transfers) while the card says
  All safe.
- The device cleanup hint still sits in the Library header (Phase 3), and
  On this phone tiles keep their "…" menu.

### Phase 8: everything else

Search, Inbox and notifications, the You page sections (profile, passkeys,
devices, storage and connectors, trash, household, billing, activity, system
status, admin and configuration), public share pages, guest albums and
folders, share import, contacts, sign-in, setup and onboarding, app lock,
dialogs, toasts, and every empty, loading and error state.

**8a done in `638c987`** (You-section components on `src/lib/you-sections.css`
and `CountRoll.svelte`; `Recovery` off `src/lib/motion`). Left for 8b: the
inline Storage and Account pages, account deletion, sign-in, setup and
onboarding in `+page.svelte`; the recoverable-uploads banner. Polish list for
8b: the sheet close button's focus ring is clipped at the top; "Profile and
sign-in" breaks at its hyphen in the header; the `Connectors` and
`SuperadminConfig` modals are not Back layers.

**8c done** (merge after `5bd6b58`): every `AppDialog` and `focusDialog`
modal is a Back layer (busy dialogs ignore Back), so the viewer's Delete
confirmation now closes first; public and guest pages use `HarbourHeader`;
share import and contacts moved to `src/lib/animation`; `OfflineBanner` is
wired in `+page.svelte`. Open: the public share header says "Shared with you"
because the public API has no owner field (showing the owner needs a user
decision and a server change); after deleting from the search viewer, focus
falls to the page body.

**8b done in `0473842`:** Storage, the Profile and sign-in shell with account
deletion, every entry screen (`src/lib/entry.css`), the unfinished-uploads
banner and header link, the file operations panel, first-run and error states,
and the polish list (sheet focus ring, hyphenated titles, `Connectors` and
`SuperadminConfig` Back layers, search-delete focus, file names in grids, the
Backup tab arrow, the cleanup hint on You). Open: when the "N unfinished" pill
shows, the transfers icon drops to a second header row; the Backup back arrow
loses its origin after a reload; phone checks for magic-link handoff, Google
and passkey sign-in.

### Phase 9: tablet and desktop

- Sidebar with Photos and Files under a Library heading, then Albums, Shared
  and the You sections.
- Wider grids, the viewer's details as a side panel, keyboard shortcuts, and
  hover controls that are also reachable by focus.
- **Built on `ashishventures/ui-p9-desktop`** (Phase 9):
  - Breakpoints in `src/lib/shell-layout.ts`: phone up to 720px, tablet rail
    below 1024px, desktop sidebar from 1024px, meeting with no gap.
  - `ShellSidebar` (sidebar and rail) reads `sidebarSections` in
    `shell-destinations.ts`; Shared is one row (its two sides are tabs);
    Profile and Devices sit behind the account button; Backup stays in the
    tablet rail on Android.
  - `shortcuts.ts` and `ShortcutsSheet`: `/`, `?`, `u`, `g p/f/a/s/i/y`; never
    from fields, modifiers or open dialogs. Viewer keys: arrows, F, I,
    Delete or Backspace (asks first), +/−, Space, Esc.
  - `drop-upload.ts`: drops upload where Add would on Photos, Files and your
    own folders, and into a folder shared with you through its Add files to
    folder when the share allows uploads; view-only shares, Albums (list and
    album pages), Shared and You refuse.
  - Files selection uses `SelectionActionBar`; Clear, or deselecting the last
    file, leaves selection mode and brings the bottom bar back.
  - The viewer's Details is a non-modal side panel from 1024px; the photo
    resizes with a FLIP transform.

Merged in `3495fd3`. Breakpoints (`src/lib/shell-layout.ts`): bottom bar up to
720px, an 88px rail from 720px, a 248px sidebar from 1024px; the viewer's
Details becomes a side panel from 1024px. Shortcuts (`src/lib/shortcuts.ts`,
listed in `ShortcutsSheet`): `/`, `?`, `u`, `g` then p, f, a, s, i or y; in the
viewer arrows, F, I, Delete, +/-, Space and Esc. Drop to upload refuses the
Albums list, album pages, Shared, You and view-only shared folders. Polish for
Phase 10: deselecting the last photo leaves the Photos bar at 0 selected
(Files exits); the Details panel's "In albums" list should cap with "and N
more"; the guidelines review items not fixed are in
`factory/evidence/ui-upgrade-phase9-desktop/guidelines-review.md`.

### Phase 10: brand surfaces and release

- Marketing site and Play Store screenshots (decision 4), app icons if
  needed, and `THIRD_PARTY_NOTICES.md` for Archivo.
- Accessibility pass with Impeccable `audit` and the Vercel
  `web-design-guidelines` checklist; reduced motion; forced colours; 200%
  text size.
- Full test run against the Phase 0 baseline; Android native qualification;
  final docs.
- Delete `src/lib/motion/` once nothing imports it, and mark
  `docs/MOTION_PLAN.md` as superseded.

**10a merged in `e358cf9`** (without the icon proposal): the marketing site on
the harbour design with self-hosted Archivo and the samples rebuilt to the new
thumbnail rule, Files and sharing; Play set `store-assets/play-2026-11` (five
1080×1920 frames from the static preview, repository sample photos only); the
preview's simulated phone answers `listDownloads`, which also explained the
Backup header mismatch. Waiting for the user: the launcher and app icon
background `#116A63` → `#0D5A55` (commit `5c57eec`, kept on
`ashishventures/ui-p10a-brand`; if approved, also bump the `?v=daylight` icon
cache-busters), and the new Play headlines "Your files. Close at hand." and
"Your phone. Backed up.". Nothing is uploaded or deployed.

**10b merged in `75cc1d3`:** `src/lib/motion/` and 386 dead Daylight-era
selectors removed (pixel-diff neutral); an Impeccable and web-design-guidelines
audit at 390, 820, 1024 and 1440px with axe clean on every screen; preview
fixtures for every new request; the polish list (Photos selection exit, In
albums cap, one-row header with the unfinished pill, Backup origin kept in the
address, intentional single-cover album cards, sidebar rows as links, drop
refusal toast). Device checks: TalkBack, Android font scale, rail links in the
Android tablet app, real OS drops, Windows contrast themes. Next: 10c, the full
browser run against the Phase 0 baseline.

**User decisions, 2026-11-27:** the icon background `#0D5A55` is approved and
merged (`45317dc`, icon cache-busters now `?v=harbour`); the Play headlines
"Your files. Close at hand." and "Your phone. Backed up." are approved; public
share pages stay anonymous ("Shared with you"), so no server change.

**Sizes confirmed by the user, 2026-11-27** (the 10c reversals of Phase 6
choices, kept because they match Photos and the touch-target rules):
- Album month headings are 20px, the same as Photos (not 15px).
- Album photo tiles are square and use the Photos grid setting
  (`--library-grid-min`), so View options columns apply everywhere.
- Photos filter chips are 44px, or 48px on touch.
- Public share header links are 44px.
- A folder tile's "…" is 48px on touch, per `DESIGN.md`; the build already
  measures 48×48 in the Files grid and list.

The album's Photos/Videos pills from that list no longer exist: option B
moved them into View options.

**Superseded for phones by compact density (user decision, 2026-11-29).** Small
screens looked big and busy, so at 720px and below the *visual* sizes are now
compact: chips 36px, month headings 17px, buttons 40px (`small` 34px), icon
circles 40px, a 74px header, a 54px bar and a 52px Add, with 15px body text.
The hit areas above stay as confirmed: at least 44px, and 48px on touch, measured
as the hit area (public header links 44px, the folder "…" 48×48 on touch). Tablet
and desktop sizes are unchanged. Tokens and the two hit-area patterns are in
`DESIGN.md` ("Compact phone density").

**10c paused and merged in `5b8479a`** (user decision: no browser tests until
all implementation is finished). It fixed twelve app regressions (desktop
dialog centring, folder addresses without `?storage=`, the share Link tab,
trimmed separator spaces, a clipped storage menu, 44/48px chip and pill
targets, selection after bulk delete and Escape, album grids and headings
matched to Photos) and updated specs for the new UI. Last Chromium full run:
612 passed, 12 failed (10 marketing-archive environment, 2 baseline or
already fixed), 14 skipped. The mobile-webkit run stopped at 324 of 576. The
triage, with the open items, is in
`factory/evidence/ui-upgrade-phase10c-browser/triage.md`; the restarted final
run starts from it.

**Location picker (user decision, 2026-11-27).** Every place that chooses a
storage or folder (Backup "Where", Add → Change, Move to folder, Save to
Library, album upload folder, share import, On this phone) uses one picker:
drill-down browsing like the Files tab, with a "Find or create a folder"
search row on top, Pinned and Recent at the root, the current folder as the
choice, and "+ New" creating a folder inside the folder being viewed. It
replaces the expandable tree with per-row plus buttons.

### Phase 11: colour themes (user decision, 2026-11-27)

People can choose the app's colours on the You page. Four light themes, built
on the same tokens as the harbour theme:

| Theme | Character |
|---|---|
| **Harbour teal and apricot** (default) | Closest to Backy; the safest default |
| **Cobalt and marigold** | Calm, trustworthy blue; yellow for things in progress |
| **Ink and coral** | Most neutral; everyday photos carry the colour |
| **Plum and tangerine** | Warmer and playful; feels like a family app |

- Light only, as agreed; no dark mode. (2026-12-03: one dark colour theme,
  Dark ink and coral, joined the picker; still no system dark mode.)
- The choice is stored **on each device** (no server change); it can move to
  the account later.
- Every theme must pass the same contrast checks as harbour, and the signal
  rule (the highlight colour never as text on light surfaces). The prototype
  values in `factory/evidence/ui-upgrade-study-1126a/prototype/` are a
  starting point and may need small adjustments.
- Switching applies at once with a soft crossfade, and sets the Android
  status bar style and the browser's `theme-color`.
- Stays harbour teal whatever the theme: the app and launcher icon, the Android
  splash, the web manifest's install colours, the sign-in illustration, and
  the marketing site.
- Starts after Phase 10c (the final browser run) and the phone-feedback fixes
  merge, since all three change the same style files.
- **Done on `ashishventures/ui-p11-themes` (2026-11-27).** Tokens in
  `src/daylight.css` (`:root[data-theme=…]`, no attribute for harbour), the
  theme list and storage in `src/lib/theme.ts` (key `openbacky.theme`, unknown
  or blocked storage means harbour, kept on sign-out), a pre-paint script in
  `src/app.html` (covered by the self-hosted CSP hash), the You > Appearance >
  Colour radio group (`src/lib/shell/ThemePicker.svelte`) with a View
  Transition crossfade, `theme-color` set to each theme's bg and the Android bar
  style refreshed through `system-bars.ts`. Token values, prototype changes and
  the contrast table are in `DESIGN.md` "Themes". Teal-tinted shadows and scrims
  now mix `ink`, `shell` or `accent`; on-photo scrims stay neutral dark. Browser
  spec `tests/browser/colour-themes.spec.ts` is written but not yet run.

## Appendix: feature checklist (seed for Phase 0)

Every row needs a confirmed new home before its phase closes. "To check"
means the item needs a closer look in Phase 0.

| Area | Feature today | New home | Phase |
|---|---|---|---|
| Library | Media, Documents, All files views | Photos; Files (two-way switch) | 3, 5 |
| Library | Storage picker | Storage chip on Photos and Files | 2 |
| Library | Favourites toggle | Favourites chip on Photos | 3 |
| Library | View options (sort, group, layout, type, date, tags) | View options sheet | 3, 5 |
| Library | Folder navigation, breadcrumbs, new folder | Files, All files | 5 |
| Library | Group selection checkbox per date | Selection mode, per section | 3 |
| Library | Pending and paused uploads in the grid | Centre state on tiles | 3 |
| Library | Shared library folders and owner marks | Files folders; bottom-left avatar | 3, 5 |
| Library | Pull to refresh (Android) | Kept on Photos, Files, Albums | 3 |
| Library | Drag files onto the page to upload (desktop) | Kept | 9 |
| Recent | Recent page | Recently added chip | 3 |
| Timeline | Scroll rail, date jump, stop | Rail and Jump to a date | 3 |
| Viewer | Photo, video, PDF and text previews | Viewer | 4 |
| Viewer | Original/preview, downloads, slideshow, rename, info, delete | Viewer bar and More | 4 |
| Viewer | Custom thumbnail focus, tags, reactions, Save to Library | Details and More | 4 |
| Viewer | Swipe, zoom, morph from tile, drag down to close | Kept | 4 |
| Albums | Create, edit, archive, cover, add media, uploader filter | Albums pages | 6 |
| Albums | All, Yours, Shared scope; Recently updated | Album list chips and mosaics | 6 |
| Albums | Save a copy, destination picker | Kept in sheets | 6 |
| Sharing | Household, external accounts, guests, quick links | One share-sheet design | 6 |
| Sharing | File and folder sharing, inherited access | Same design | 6 |
| Sharing | Selection share, hidden collections | Selection share sheet | 6 |
| Sharing | Shared with me, Shared links | Shared tab | 6 |
| Backup | Auto Backup setup (four steps) | Backup setup | 7 |
| Backup | On this phone, filters, folder switcher | On this phone | 7 |
| Backup | One-time upload, folder upload, clear queue | Backup page | 7 |
| Backup | Free up phone space, device cleanup | Backup and You | 7 |
| Transfers | Transfers dialog, pause and resume, retries, downloads | Status line opens it | 2 |
| Search | Header search dialog, filters, results | Search button | 8 |
| Inbox | Notifications, unread badge, mark read | Bell in header | 8 |
| Account | Profile, avatar, passkeys, devices, app lock, password | You page | 8 |
| Account | Analytics privacy, account deletion request | You page | 8 |
| Storage | Usage, connectors (own storage), recovery | You, Storage | 8 |
| Storage | Free up space, exact duplicates | You, Storage | 8 |
| Household | Members, invites, places | You, Household | 8 |
| Billing | Plans and Paddle checkout (hosted, web only) | You, Plans | 8 |
| Admin | Activity, System status, Admin, configuration | You, admin sections | 8 |
| Public | Shared link pages, guest album and folder, share import | Restyled pages | 8 |
| Entry | Sign-in, Google, passkey, setup, onboarding, email code | Restyled entry | 8 |
| Other | Contacts page, PWA install status, offline snapshot | To check | 8 |
| Other | Batch move/copy progress, toasts, confirmations | Restyled | 8 |
| New | Pinned folders | Files | 1, 5 |
| New | Keep this folder out of Photos | Folder settings | 1, 5 |
| New | Who can see it, In albums | Viewer details | 1, 4 |
