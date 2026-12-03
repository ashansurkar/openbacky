# UI upgrade feature checklist

Companion to [UI_UPGRADE_PLAN.md](UI_UPGRADE_PLAN.md). Built 2026-11-26 from
every page view in `src/routes/+page.svelte`, every component in `src/lib/`,
the other routes, and every dialog. Each row needs a confirmed new home
before its phase closes. Update **Status** as phases land, starting it with
its colour:

- 🟢 **Done**, with the commit.
- 🟡 **In progress**, including partly done (for example server done, UI
  still to come), with what is left.
- ⚪ **Not started**.
- 🔵 **Changed**, with the reason.

The coordinator updates this file when each phase merges; phase workers
report row statuses in their handoff instead of editing it.

The plan's [design specification](UI_UPGRADE_PLAN.md#design-specification)
defines each new home.

## Progress

| Area | 🟢 Done | 🟡 In progress | ⚪ Not started | 🔵 Changed |
|---|---|---|---|---|
| Navigation and app shell | 10 |  |  | 1 |
| Photos (Library media view) | 16 |  |  |  |
| Files (Library documents and all files) | 8 |  |  |  |
| Viewer | 11 | 1 |  |  |
| Albums | 6 | 2 |  |  |
| Sharing | 11 |  |  |  |
| Backup (Android) | 1 | 7 |  |  |
| You page sections | 17 | 2 |  |  |
| Entry | 3 | 1 |  |  |
| Cross-cutting rules | 6 | 2 |  |  |
| **All 105 rows** | **89** | **15** | **0** | **1** |

## Navigation and app shell

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 1 | Mobile bottom bar: Library, Albums, Backup (Android), Menu | `+page.svelte`, `AppNavigation` | Floating bar: Photos, Albums, Files, Shared, Backup on Android, search button | 2 | 🟢 Done (`62ce984`): floating bar with Photos, Albums, Files, Shared, Backup where native sync runs, and Search. Phone check pending |
| 2 | Navigation drawer with every destination | `AppNavigation` | You page from the header avatar | 2 | 🟢 Done (`62ce984`): You page from the header avatar, gated like the sidebar (`shell-destinations.ts`) |
| 3 | Desktop sidebar, groups, Inbox badge, storage card, account and sign out | `+page.svelte` | Sidebar with Library (Photos, Files), Albums, Shared, You | 9 | 🟢 Done (`3495fd3`): rail from 720px, sidebar from 1024px, same gating as You |
| 4 | Page headers, titles and subtitles | `+page.svelte` | Arched shell header | 2 | 🟢 Done (`62ce984`): `ArchedHeader`, condensing on scroll |
| 5 | Transfers entry (Backy icon and badge) and dialog | `Transfers`, `WhaleTransferStatus`, `TransferItem`, `TransferProgress`, `NativeUploadRow`, `BackupTransferSummary` | Upload status line in the header opening the same dialog | 2 | 🟢 Done (`62ce984`): `UploadStatusLine` opens Transfers; `WhaleTransferStatus` removed |
| 6 | Header search dialog and the Search page | `ArchiveSearch`, `GlobalSearch`, `LibrarySearch` | Search button in the bar, results page | 8 | 🟢 Done (Phase 8c merge): search sheet and Search page restyled; recent searches per account |
| 7 | Refresh page action, pull to refresh | `+page.svelte`, `PullToRefresh` | Pull to refresh on each tab | 3 | 🟢 Done (`af12972`): Backy pull to refresh on every tab that mounts it |
| 8 | Old addresses and native Back | `native-back-navigation.ts`, `route()` | Route table in the plan; every old address redirects | 2 | 🔵 Changed (`62ce984`): route table in `shell-routes.ts`; the Android home is Photos instead of Albums, at the user's request |
| 9 | Loading Backy, skeletons, empty and error states | `WhaleLoader`, `LibrarySkeleton`, `ContentSkeleton` | Restyled per page | 2, 8 | 🟢 Done: shell (`62ce984`), loaders (8c) and page states with Backy (`0473842`) |
| 10 | PWA install and update status, offline snapshot | `PwaStatus`, `OfflineSnapshot`, `offline.ts` | You page and a quiet banner | 8 | 🟢 Done (Phase 8c merge): quiet offline banner wired, install status on You |
| 11 | Toasts and confirmation dialogs | `+page.svelte`, `AppDialog`, `dialog.ts` | Restyled | 2, 8 | 🟢 Done: toasts (`62ce984`); dialogs are Back layers on the harbour look (Phase 8c); phone check pending |

## Photos (Library media view)

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 12 | Media view across folders, date groups | `+page.svelte`, `library-feed` | Photos tab | 3 | 🟢 Done (`af12972`): Photos tab on the new tiles |
| 13 | Storage picker | `LibraryStoragePicker` | Storage chip (Photos and Files) | 2 | 🟢 Done (`62ce984`): pill storage chip on Photos and Files |
| 14 | Favourites toggle | `+page.svelte` | Favourites chip | 3 | 🟢 Done (`af12972`): Favourites chip |
| 15 | Recent page | view `recent` | Recently added chip, `/recent` redirects. Must use `/api/library-feed` sorted by date added, not `/api/entries?view=recent`, which ignores Keep out of Photos | 3 | 🟢 Done (`af12972`): Recently added = library feed sorted by date added; `/recent` redirects |
| 16 | View options: sort, group, layout, type, date, tags, clear filters, active-filter chips | `CollectionControls` | View options sheet | 3 | 🟢 Done (`af12972`): View options sheet everywhere |
| 17 | Media cards: preview, video mark, favourite, menu, reactions, uploader badge and strip, owner avatar, status hint | `MediaCard`, `FavouriteButton`, `OwnerAvatar`, `Thumbnail` | Thumbnail corner rule | 3 | 🟢 Done (`af12972`): thumbnail corner rule, no sticky hover on touch |
| 18 | Item menu: rename, move, copy, add to albums, preview, download, details, share, delete | `+page.svelte` row menu | Long-press sheet and accessible More actions control | 3 | 🟢 Done (`af12972`): long-press sheet and accessible More actions |
| 19 | Select mode, select loaded, group checkbox, long-press select, 100-item warning | `BulkActionBar`, `GroupSelectionCheckbox`, `section-selection.ts` | Selection mode and bottom action bar | 3 | 🟢 Done (`af12972`): selection mode, bottom action bar, long press and drag |
| 20 | Bulk move, copy, share, add to album, download (quality), trash | `+page.svelte` dialogs `bulk-*` | Action bar buttons and their sheets | 3, 6 | 🟢 Done: bulk flows behind the selection bar (`af12972`); New shared album first (`05ce7d0`) |
| 21 | Pending, paused and unfinished uploads in the grid | `PendingLibraryItem`, `library-pending.ts` | Centre state on tiles | 3 | 🟢 Done (`af12972`): centre state on tiles |
| 22 | Scroll rail, month label, date jump, stop | `MobileTimeline`, `media-date-navigation.ts` | Rail and Jump to a date sheet | 3 | 🟢 Done (`af12972`): rail and Jump to a date sheet; month bubble opens it, calendar button removed (2026-11-27) |
| 23 | Add: upload files, choose destination, new folder | `+page.svelte` dialogs `add`, `upload`, `folder`; `DestinationTree`; `upload-preference.ts` | One Add sheet; Uploads folder default; remember last folder | 3, 5 | 🟢 Done: Photos Add (`af12972`) and Files Add (`abd9826`) |
| 24 | Drag files onto the page to upload | `+page.svelte` | Kept on tablet and desktop | 9 | 🟢 Done (`3495fd3`): drop to upload with the Add sheet's destination; shared folders where Add is allowed; real OS drag untested |
| 25 | Recover interrupted uploads | `Recovery` | Restyled, linked from the status line | 8 | 🟢 Done (`0473842`): unfinished-uploads banner and header link |
| 26 | Batch move and copy progress | `+page.svelte` batches | Restyled progress card | 8 | 🟢 Done (`0473842`): file operations panel |
| 27 | Device cleanup hint in Library | `DeviceCleanupHint` | Backup page and You page | 7 | 🟢 Done (`0473842`): cleanup hint moved to You under Free up space |

## Files (Library documents and all files)

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 28 | Documents view | `+page.svelte` | Files, Documents | 5 | 🟢 Done (`abd9826`) |
| 29 | All files view, grid or list, breadcrumbs, folders first | `+page.svelte`, `FileName` | Files, All files | 5 | 🟢 Done (`abd9826`): folders first, sliding breadcrumbs, storage tags |
| 30 | Folder actions: rename, move, copy, delete, share, people | `FolderAccess`, `FolderPeople` | Folder header and folder settings sheet | 5, 6 | 🟢 Done: folder header and settings sheet (`abd9826`); folder sharing on the shared share sheet (`05ce7d0`) |
| 31 | Folders shared with you inside the library | `library-shares.ts`, `SharedContext` | Files folders with owner tag | 5 | 🟢 Done (`abd9826`): owner names on folders shared with you |
| 32 | Upload into a shared folder | `CollectionUpload` | Add in that folder | 5 | 🟢 Done (`abd9826`) |
| 33 | Pinned folders (new) | `server/pinned-folders.ts`, `/api/pinned-folders` | Pinned section in Files | 1, 5 | 🟢 Done (`abd9826`): Pinned row, pin from header or sheet |
| 34 | Keep this folder out of Photos (new) | `/api/entries/<id>/keep-out-of-photos`, `server/library-feed.ts` | Folder settings sheet. Gap: the old Recent view and in-folder media ignore it by design | 1, 5 | 🟢 Done (`abd9826`): owner-only switch, locked with a reason for others and for subfolders |
| 35 | Move to folder with pinned first (new wording) | `+page.svelte` `move`, `bulk-move` | Move sheet | 5 | 🟢 Done (`abd9826`): pinned first, "Moved, not copied" |

## Viewer

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 36 | Photo, video, PDF and text preview; morph from tile; swipe; zoom | `MediaViewer`, `viewer-morph.ts` | Viewer | 4 | 🟢 Done (`a1e4548`, `d7d6a19`): open, close and swipe on `src/lib/animation`; PDF and text kept. Phone gesture check pending |
| 37 | Original or preview, download preview or original | `MediaViewer` | Details sheet, More sheet | 4 | 🟢 Done (`a1e4548`): Details, More and the Download options |
| 38 | Slideshow with controls | `MediaViewer` | More sheet | 4 | 🟢 Done (`a1e4548`): in More |
| 39 | Favourite, rename, delete with impact | `MediaViewer`, `DeleteImpact` | Action bar and More | 4 | 🟢 Done (`a1e4548`, Library wiring in the Phase 2C merge follow-up): Favourite, Share, Album and Trash on the bar; Rename and Move or copy in More |
| 40 | Details: dates, size, dimensions, path, codec, preview retry | `MediaMetadata` | Details sheet | 4 | 🟢 Done (`a1e4548`) |
| 41 | Custom thumbnail focus | `ThumbnailFocusEditor` | Details and More | 4 | 🟢 Done (`a1e4548`): in Details and More |
| 42 | Private tags | `Tags` | Details sheet | 4 | 🟢 Done (`a1e4548`): in Details |
| 43 | Reactions in albums | `Reactions` | Above the viewer action bar | 4 | 🟢 Done (`a1e4548`): chips above the action bar |
| 44 | Save to Library for shared items | `MediaViewer`, `ShareSaveCopy` | More sheet | 4 | 🟢 Done (`a1e4548`): in More |
| 45 | Video player: play, seek, skips, volume, quality, fullscreen, shortcuts, Media Session | `CustomVideoPlayer`, `VidstackVideo`, `video-player.ts` | Video controls panel and Playback sheet | 4 | 🟢 Done (`a1e4548`): light panel and Playback sheet with Original. Phone check pending (fullscreen, Media Session) |
| 46 | Who can see it, In albums (new) | `/api/entries/<id>/audience` (`server/deletion-impact.ts`) | Details sheet. Gap: a folder's audience covers the folder and its parents, not its contents | 1, 4 | 🟡 In progress: Details shows it to the owner (`a1e4548`); the folder-contents gap remains |
| 47 | Black screen on tap (new) | none | Viewer | 4 | 🟢 Done (`a1e4548`) |

## Albums

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 48 | Album list: All, Yours, Shared; Recently updated; archived albums; selection and archive | `Albums` | Album list with mosaic covers | 6 | 🟢 Done (`75cc1d3`): album cards with intentional single covers and the lead mosaic |
| 49 | Create, edit, archive, delete album | `Albums` dialogs `create`, `edit`, `delete` | Album sheets | 6 | 🟢 Done (`05ce7d0`) |
| 50 | Album page: cover, title, count, people, kind filters, uploader filter and colours | `Albums`, `album-uploaders.ts` | Album page; uploader filter dims others | 6 | 🟢 Done (`05ce7d0`): "Nothing is copied", uploader filter dims others |
| 51 | Add media: upload new, add from library | `Albums` dialogs `add-media`, `add` | Add sheet, library picker with "In album" marks (`include=in-album` server support done in `73cca02`). Gap: albums shared with you (`/api/received/<id>/candidates`) have no In album mark yet | 6 | 🟡 Built: add sheet and full-page picker with In album marks in both runtimes (`05ce7d0`); phone check of the picker rail pending |
| 52 | Album upload destination | `Albums` dialog `destination` | Upload new, Change | 6 | 🟢 Done (`05ce7d0`) |
| 53 | Remove from album, save a copy, set cover | `Albums` dialogs `remove`, `save-copy` | Selection bar and More | 6 | 🟡 In progress: remove, cover and save a copy on the album selection bar (`05ce7d0`); Save a copy shows there only when you can also remove |
| 54 | Add to album and create album from the library | `+page.svelte` dialogs `album`, `bulk-album` | Add to an album sheet, New album first, several albums | 6 | 🟢 Done (`05ce7d0`): New album first, several albums, skipped documents |
| 55 | Hidden collections | `Albums`, selection share | Share just these | 6 | 🟢 Done (`05ce7d0`): Share just these |

## Sharing

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 56 | Album access: household, external accounts, guests, quick links, roles, durations, downloads | `Albums` dialog `access`, `SharingTabs`, `HouseholdChips`, `RecipientPicker`, `RecipientIdentity`, `SharedPeople`, `AccessRoleSelect` | One share sheet: people list, then Household, By email, Link | 6 | 🟢 Done (`05ce7d0`) |
| 57 | File sharing and links | `FileAccess` | Same share sheet | 6 | 🟢 Done (`05ce7d0`) |
| 58 | Folder sharing, inherited access | `FolderAccess` | Same share sheet | 6 | 🟢 Done (`05ce7d0`) |
| 59 | Selection share (one file, hidden collection, album) | `+page.svelte` `bulk-share`, `share` | Selection share sheet, New shared album first | 6 | 🟢 Done (`05ce7d0`): New shared album first, mixed-selection rule |
| 60 | Shared with me hub, received albums and files | `ReceivedHub`, `ReceivedFile`, `received.ts` | Shared tab, From others | 6 | 🟢 Done (`05ce7d0`): From others grouped by sender |
| 61 | Shared links page, links and people tabs | `SharedLinks` | Shared tab, Your links | 6 | 🟢 Done (`05ce7d0`) |
| 62 | Public share page, downloads, media tools | `PublicShare`, `ShareHeader`, `ShareDownloadActions`, `MediaCollectionTools` | Restyled public page | 8 | 🟢 Done: public share page restyled (Phase 8c); it stays anonymous ("Shared with you"), as the user decided on 2026-11-27 |
| 63 | Guest album and folder pages | `GuestAlbum`, `GuestFolder` | Restyled guest pages | 8 | 🟢 Done (Phase 8c merge) |
| 64 | Share import into openBacky | `routes/share-import`, `shared-import.ts` | Restyled | 8 | 🟢 Done (Phase 8c merge); share-into-openBacky needs a phone check |
| 65 | Contacts page | `routes/contacts`, `ContactsManager` | You page or Shared | 8 | 🟢 Done (Phase 8c merge) |
| 66 | Deletion impact wording naming albums | `DeleteImpact` | Delete sheet | 6 | 🟢 Done (`05ce7d0`): names your albums; others' albums reported without name or count |

## Backup (Android)

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 67 | Device backup hub: Auto Backup and On this phone | `DeviceBackupHub` | Backup tab | 7 | 🟡 Built: tracking card, Transfers, Arrived today, What's backed up; phone check pending (`ad742d9`) |
| 68 | Setup: What, Where, Organize, Review; edit; Wi-Fi and other conditions | `DeviceBackupSettings`, `device-backup-setup.ts` | Backup setup | 7 | 🟡 Built: setup keeps its four steps and every choice (still a dialog, which guards busy saves and restores focus); phone check pending (`ad742d9`) |
| 69 | Overall progress, counts, matching ETA, folder upload status | `OverallUploadProgress`, `FolderUploadStatus`, `matching-eta.ts` | Tracking card | 7 | 🟡 Built: confirmed-only counts, time left from matching ETA; phone check pending (`ad742d9`) |
| 70 | One-time upload, phone folders, instant upload, clear queue | `DeviceBackupSettings`, `instant-backup.ts` | Backup page | 7 | 🟡 Built: queue, Clear queue, one-time and instant upload; phone check pending (`ad742d9`) |
| 71 | On this phone library, filters, folder switcher, backup marks | `DeviceLibrary`, `DeviceMediaThumbnail`, `device-library.ts` | On this phone | 7 | 🟡 Built: All, Not uploaded, Uploaded chips and top-right marks; phone check pending (`ad742d9`) |
| 72 | Device upload hints | `DeviceUploadHint` | Backup page | 7 | 🟡 Built: upload hints restyled; phone check pending (`ad742d9`) |
| 73 | Free up phone space and device cleanup | `FreeUpSpace`, `DeviceCleanup`, `device-cleanup.ts` | Backup and You, Storage | 7 | 🟢 Done: device cleanup (`ad742d9`) and duplicates (`638c987`); phone check pending |
| 74 | Permission, paused, waiting and account-change states | `native-sync.ts` and contract | Tracking card states | 7 | 🟡 Built: blocking states win over the steps; phone check pending (`ad742d9`) |

## You page sections

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 75 | Profile and avatar | `AccountProfile`, `ProfileForm`, `AvatarEditor` | You, Profile | 8 | 🟢 Done (`638c987`) |
| 76 | Passkeys, prompt to add one | `PasskeySettings`, `PasskeyPrompt` | You, Sign-in and devices | 8 | 🟢 Done (`638c987`); the passkey list and removal need a real server to see |
| 77 | Password change (self-hosted), forced change | `PasswordForm` | You, Sign-in | 8 | 🟢 Done (`638c987`), forced change included |
| 78 | Devices and sessions | `DeviceSessions` | You, Sign-in and devices | 8 | 🟢 Done (`638c987`) |
| 79 | App lock (Android) | `AppLockSettings`, `native-app-lock.ts` | You, Security | 8 | 🟡 Built: UI restyled (`638c987`); native `app_lock.xml` already harbour; phone check pending |
| 80 | Push and browser notifications | `PushSettings` | You, Notifications | 8 | 🟢 Done (`638c987`); native notifications need a phone check |
| 81 | Analytics privacy, consent banner and reminder | `AnalyticsPrivacy`, `analytics-consent.ts`, `analytics-reminder.ts` | You, Privacy; restyled banner | 8 | 🟡 Built: restyled (`638c987`) but origin-gated, so not seen in the preview; the shared `analytics.css` also changed the marketing banner (Phase 10) |
| 82 | Account deletion request | `+page.svelte` account | You, Profile | 8 | 🟢 Done (`0473842`): account deletion as its own danger zone |
| 83 | Storage usage, personal versus household usage | view `storage` | You, Storage | 8 | 🟢 Done (`0473842`): your use versus the household's |
| 84 | Connected storage (Backblaze B2 and others) | `Connectors` | You, Storage | 8 | 🟢 Done (`638c987`); its hand-built modal is not a Back layer yet |
| 85 | Free up space, exact duplicates | `FreeUpSpace`, `storage-duplicates.ts` | You, Storage | 8 | 🟢 Done (`638c987`) |
| 86 | Trash: restore, delete permanently, empty | view `trash` | You, Trash | 8 | 🟢 Done (`638c987`) |
| 87 | Household members, invites, places | `Users` | You, Household | 8 | 🟢 Done (`638c987`) |
| 88 | Plans and billing (hosted web only) | `Billing`, `hosted-plans.ts` | You, Plans | 8 | 🟢 Done (`638c987`) |
| 89 | Inbox notifications, unread, mark read | `Inbox` | Bell in header | 8 | 🟢 Done (`638c987`) |
| 90 | Activity | view `activity` | You, Activity | 8 | 🟢 Done (`638c987`) |
| 91 | System status (operations) | view `operations` | You, admin | 8 | 🟢 Done (`638c987`) |
| 92 | Admin and superadmin configuration | `AdminPage`, `SuperadminConfig` | You, admin | 8 | 🟢 Done (`638c987`); the superadmin modal is not a Back layer yet |
| 93 | Sign out | `+page.svelte` | You page | 2 | 🟢 Done (`62ce984`): Sign out on You |

## Entry

| # | Feature today | Where today | New home | Phase | Status |
|---|---|---|---|---|---|
| 94 | Sign-in with email code, Google, passkey; sign-up; Play review password | `+page.svelte`, `EmailCodeEntry`, `GoogleSignIn`, `PasskeySignIn` | Restyled entry | 8 | 🟢 Done (`0473842`); Google, passkey and email-code sign-in need a phone check |
| 95 | Self-hosted setup and password sign-in | `+page.svelte` | Restyled entry | 8 | 🟢 Done (`0473842`) |
| 96 | Onboarding profile | `+page.svelte`, `ProfileForm` | Restyled entry | 8 | 🟢 Done (`0473842`) |
| 97 | Magic-link handoff to the Android app | `magic-handoff.ts` | Restyled entry | 8 | 🟡 Built (`0473842`): handoff screens restyled; app-link and browser-fallback phone check pending |

## Cross-cutting rules

| # | Rule | Phase | Status |
|---|---|---|---|
| 98 | Keyboard operation, visible focus, screen-reader names; no gesture-only actions | All | 🟢 Done (`75cc1d3`): keyboard, focus, names, no gesture-only actions audited on every screen; TalkBack pass is a phone check |
| 99 | Reduced motion, forced colours, 200% text size, safe areas | All | 🟢 Done for web (`75cc1d3`): reduced motion, forced colours, 200% text, 320px reflow and safe areas; Android font scale and Windows contrast themes are device checks |
| 99a | New motion system (tokens, spring engine, shared-element transitions, gestures, presence, scroll effects, haptics) per the plan's Motion section; old `src/lib/motion/` removed | 2–10 | 🟢 Done (`75cc1d3`): `src/lib/motion/` deleted, `docs/MOTION_PLAN.md` superseded |
| 100 | Static preview fixtures for every new request (`preview/api.ts`) | All | 🟢 Done (`75cc1d3`): every preview read answered, with a Bun test |
| 101 | Hosted and self-hosted parity for server changes | 1 | 🟢 Done for Phase 1 |
| 102 | Desktop hover controls also reachable by focus | 9 | 🟢 Done (`3495fd3`): hover reveal behind hover and fine pointer, focus reveal |
| 103 | Android system bars, splash, launcher and notification colours | 2, 10 | 🟡 In progress: system bars and app lock (`62ce984`); launcher and app icon background #0D5A55 approved and merged (`45317dc`); phone check pending |
| 104 | Marketing site and Play Store screenshots | 10 | 🟡 In progress: marketing site and Play set `store-assets/play-2026-11` built, headlines approved by the user; uploading the Play set and deploying the site wait for the user |
| 105 | Compact phone density (user decision 2026-11-29): density tokens in `daylight.css`, compact visual sizes at 720px and below, hit areas kept at 44px (48px on touch) | 11+ | 🟡 Built on `ashishventures/phone-density-1129a`: tokens, shell, Photos, Albums, Files, Shared, Backup, You, sheets, viewer and public pages; tablet and desktop pixel-identical; phone check pending |
