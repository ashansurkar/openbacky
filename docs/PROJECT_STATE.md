# openBacky project state

Current worktree checkpoint: 2026-09-24. These V1 changes are implemented locally and are **not a released or deployed V1**. Older sections retain their original verification dates.

## Self-hosted issue fixes: download names, Auto Backup after sign-out, phone-only photos — 2026-12-26 (local)

From the public GitHub issues #2–#4.

- **Downloads keep their name and type.** Both servers now send `filename="<name>"` alone for
  plain-ASCII names (`filename*` only for other names) and a type that matches the extension in
  Android's own table (`server/download-headers.ts`, shared by the Worker). Android 14 and older
  read only a header that ends with `filename="…"`, and every Android swaps an extension that
  disagrees with the type, so self-hosted originals were saved as `download.bin`. Active content
  (HTML, SVG, XML, scripts) and unknown extensions stay `application/octet-stream`. Edited photos
  are named after their rendered format. The Android app also reads `filename*` itself and saves
  generic downloads under the extension's type. `tests/download-headers.test.ts` and the app's
  `DownloadNamesTest` run the same fixture, the latter through Android's real `URLUtil`.
- **Auto Backup resumes after signing out and back in** with the same account on the same server.
  Activation now returns the session's `accountId` in both runtimes, and the phone keys the kept choices
  to it; uploads still waiting at sign-out are queued again (see `docs/ANDROID_NATIVE_CONTRACTS.md`,
  Auto-connect). Needs the new Android app and server; a phone connected before the update keeps nothing on
  its first sign-out.
- **Photos can hide phone-only photos.** View options → Show has an **Include photos only on this phone** switch,
  saved on this device. Off keeps photos that are only on this phone out of Photos; backed-up
  photos keep their marks, and the Show choices narrow to Everything and Only in openBacky.
  Phone albums on the Albums page still list every photo in each phone folder.

## Invite-only Album Series — 2026-12-26 (local)

Open **Albums → Series → Create series**. In **Share**, invite openBacky accounts, then copy
one link for the group. It opens at `/albums/series/<id>` after sign-in. Only the owner and
invited accounts can see the series. A forwarded link grants no access.

- **View** can browse current and future outings. **Contribute** can also add photos or add
  an active album they own, including a new album. Albums appear in outing date order.
  Each album can belong to one series. Its owner or the series owner can change the date
  or detach the album. People keep ownership of the albums they add.
- The series owner manages membership and can allow downloads and copies for each invitee.
  The series owner can contribute to other people's albums. Downloads through the series
  are off by default. Individual album invitations, links and guest access still work separately.
- Removing a member or leaving also detaches that person's albums. Removing an album or
  deleting the series ends the related inherited access. Albums, originals and direct shares remain.

SQLite 57 and D1 `0082_album_series` keep inherited account shares distinct from direct ones.
Each inherited invitation counts toward the album owner's private share limit. Membership
changes and new outings create or revoke access in the same database transaction. See
`tests/helpers/album-series.ts` and `tests/browser/albums.spec.ts`.

## New album photos: recently updated and outside-account alerts — 2026-12-25 (local)

Uploads into an album already moved its `updated` time, but Add to album (the album page's library
picker and the Add to album sheet) and received-album contributions did not, so those albums never
joined the Albums page's Recently updated strip. One `album_items` insert trigger now moves `updated`
forward for every path in both runtimes, and the upgrade (SQLite 56, D1 `0081_album_activity`)
backfills it from each album's newest item. Outside accounts that hold a current album share (View, Contribute or Manage) now
get the same batched "added N photos" Inbox entry and push as household members. Expired shares,
disabled accounts and the contributor are skipped, and someone with both a household grant and a share
gets one entry. The entry opens the album through the recipient's current share and stops opening once
the share ends. As in the received album, only Contribute or Manage on a visible album names other
contributors: View shares and hidden collections name the album owner and show everyone else as
"Someone", and reactions reached through a share name only the owner. Tests: `tests/notification-groups.test.ts`, `tests/migrations.test.ts`,
`tests/album-uploaders.test.ts`, `tests/hosted-tenancy.test.ts`.

## Version-free self-hosting guides and a shorter README — 2026-12-14 (local)

The README, the install guide and its agent prompt download
`releases/latest/download/compose.release.yaml` and name no version. `scripts/self-hosted-publish.ts`
stamps the attached file with `${OPENBACKY_VERSION:-<version>}`, so it runs its own release; an
`OPENBACKY_VERSION` or `OPENBACKY_IMAGE` set by the operator still overrides it, and the source copy that
panels deploy from GitHub `main` still requires `OPENBACKY_VERSION`. Upgrading means downloading the newer
file. The update notice says only "follow the release notes", which cover each path: download the newer
file, or change `OPENBACKY_VERSION` in a panel that deploys from GitHub `main`. Setting the version
alone on a downloaded file would keep an older file that lacks newer settings. The v0.3.0 asset was published unstamped and replaced on 2026-12-15 with a
stamped copy (sha256 `f07188ca…`), so the latest link works now. The README keeps only the pitch, screenshots, quick start, privacy, upgrade and
backup pointers, limits, license and forks; build, development and architecture notes moved to
`docs/DEVELOPMENT.md`.

## Make a card: Christmas, New Year and Season's greetings — 2026-12-11

Make a card has three seasonal templates, right after Birthday in the picker:
**Christmas** ("Merry Christmas" / "and a joyful New Year", pine green, the photo
in a cream border under the gold Ribbons & bows, a Christmas tree and a gift),
**New Year** ("Happy New Year", the photo edge to edge over midnight, gold and
silver Confetti edge, sparkles and a party popper) and **Season's greetings**
(light colours, an arch photo, sage Botanical line art, a star and a candle, for
mixed-faith families). They reuse existing frames, stickers and fonts. The words
name no year, so the templates never go stale, and New Year suggests no
champagne. The Festival sticker group, which Christmas opens on, gains Gift and
Star. No server or schema change. Tests: `tests/card-layout.test.ts` (every
template fits every size and frame, plus the seasonal suggestions) and
`tests/browser/card-designer.spec.ts`.

## Album pages: Date taken, Copy or move, Reveal in Files — 2026-12-10

An album's **View options** now filters by **Date taken** as well as Date added,
in both runtimes and in received albums; the album request sends local-midnight
offsets for Date taken only. Selecting your own photos in an album offers
**Copy or move**: a sheet with Copy to album and Move to album. Copy adds them
to any albums you can add to; Move picks one album, adds them there first and
then takes them out of this one. Other people's photos are left out, and no
file is duplicated or deleted. In the viewer, **More → Reveal in Files** on your
own album photo opens its folder in Files with the file scrolled to, outlined
and focused; Back returns to the album. Album listings include the folder and
storage only on rows the viewer owns. No schema change.

## Household sharing follows the album model everywhere — 2026-12-10 (local)

Household access to folders and files now works like albums: it lasts until
removed, and the Household tab no longer asks for a duration. Roles stay as
before: View, Contribute or Manage for folders, View for files.
- Existing household folder and file shares keep their expiry until it lapses,
  and the owner can still change it, so nobody gains longer access silently.
- Storage is unchanged. Albums keep `album_grants`; folders and files keep
  household `recipient_shares`, now created without an expiry.
- The API still accepts an expiry for API callers.

## Email guests for files, on the folder invitation system — 2026-12-10 (local, hosted)

Files can now have email guests, view only. They use the folder invitation
system rather than a third one:
- `folder_guest_invites`, keyed by entry.
- The `/folder-guest/<invite>` page, which lists the shared file as its only item.
- The owner routes `/api/files/<id>/(access|guests)`, the same shape as folders.

The invite and code emails say "file" for files. D1 migration 0074 lets the
ownership trigger accept files with View only, and adds a trigger that keeps
file guests view-only. Album guests stay in `album_guest_invites`, with their
own album page. Uploads, entries and commit triggers reference both tables, so
merging them would mean rebuilding applied tables without changing behaviour.
Self-hosted has no email guests; its file access route returns none.

## Contacts: one list for accounts and email guests — 2026-12-10 (local)

Contacts shows people you invited by email next to accounts, with the same
Remove and Undo. Storage stays in two tables; see [Contacts](CONTACTS.md#one-contact-list-2026-12-10-local).

## Shared: Albums & folders lists every way you share — 2026-12-10 (local)

**Shared → Your links** has a third section, **Albums & folders**. It lists
each album, folder and file you share, with every way it is shared:
- household members and accounts;
- email guests (hosted);
- links and the album link;
- an open add-photos link with its closing date (both editions as of the 2026-12-16 local implementation);
- photographer links (hosted).

Waiting access requests are highlighted, with a count on the section button.
Each row opens the album or folder.

`GET /api/sharing/overview` serves both runtimes from `server/sharing-overview.ts`.
It returns counts only, for the signed-in account's own albums and entries, at
most 200 of each. No schema change.

## One link control for albums: people with access, anyone can view, anyone can add photos — 2026-12-10 (local)

An album's Link tab now asks who can use the link.

**People with access** is one album link (`/a/<token>`) for a group chat:
- It opens the album for everyone already shared with, at their own level.
  Household members land on `/albums/<id>`; outside accounts land on their
  `/received/<share>` view.
- Signed-out visitors are asked to sign in and return to the link.
- Signed-in people without access can **Ask for access**, once per album. They
  are limited to 20 requests a day, and can ask again a week after a decline.
- The owner gets an `access-request` notification. The album page shows
  "N people are asking for access · Review".
- **Approve** gives access through the sheet's own household grant, or an
  account share for someone outside the household. The request is marked
  approved only once that access exists.
- The link grants nothing by itself. Chat previews show "An openBacky album"
  unless the owner turns on "Show the album's name and cover in chat previews".
- The owner can stop requests, replace the link or turn it off. Every failure
  reads like an unknown link.

The album Link tab opens with the active address for each link type. Creating another
**Anyone can view** link keeps the others working. Owners can save a new expiry and download
setting on an active view link while keeping its address and password. A people-with-access
link or a guest upload link has one active address per album. Replacing it requires confirmation.
Guest upload visibility and deadline changes save together and keep the address. Changing
only the deadline preserves the current gallery and its viewing permissions.

**Anyone can add photos** lets the owner open an album for guest uploads for 1, 7 or 30 days.
Both hosted and self-hosted offer the link without a Beta label. Owners share it from an active,
visible album. Owners can also find, copy and close an active guest upload link in **Shared → Links**.
Owners see album previews on guest upload rows. Links default to the last link change, newest first,
falling back to the link creation time. Date created and Name are also available. Date grouping and
filters follow the selected date. SQLite 53 and D1 0079 start tracking upload link dates. Older links
without a recorded date appear last. SQLite can recover the last successful settings change from activity.
Guests can add an optional name. The browser remembers the name or the choice to leave it
blank for that link. Guests can change or clear it for future uploads. Only the album owner
sees the supplied name beside a **Guest** label on the original album's photos and videos.
The name is self-reported and grants no access. SQLite 54 and D1 0080 preserve it after upload cleanup.
Selecting a file again in the same browser resumes an interrupted upload only if the name
or anonymous choice still matches. **Retry** keeps the original choice. Completed originals
go to the owner's selected folder on disk or a connector. Closing stops in-flight uploads,
and reopening issues a fresh link. SQLite schema 49 adds the self-hosted link and reservation
metadata. SQLite 50 and D1 0076 add an optional gallery for each new upload link.
SQLite 51 and D1 0077 track the link that received each upload, independently of its visibility.
SQLite 52 and D1 0078 record the guest notice when an upload starts and version visibility changes.
Transfers started on older pages stay private. Hosted connector originals require matching storage metadata.
New links default to private. Owners can change visibility without changing a link, QR code or deadline.
Sharing includes earlier and future completed contributions through that link. Enabling sharing
or original downloads shows the owner how many existing uploads will become available.
In a shared guest gallery, visitors can zoom into a photo preview. When the owner allows original
downloads, visitors can also choose **View original** to load the photo at full resolution. Opening
or zooming the preview does not request the original. Videos keep their preview and download controls.
Switching back to private revokes gallery access. Closing and creating a fresh link starts an empty gallery.
Other album items, uploads through earlier links and older files with no verified link stay out.

The QR sign and delivery remain part of the hosted Event collection.

Supporting changes:
- Album links run on both runtimes (`server/album-links.ts`).
- SQLite schema 48 and D1 migration 0073 add the link and request tables.
- Hosted serves `/a/*` through the Worker first.
- The Android app opens `https://app.openbacky.com/a/...` links (hosted only).
- `access-request` joins the native inbox kinds; older apps show the generic
  push text.

Real WhatsApp previews and App Link verification on a phone remain to be checked.

## One rule set for links — 2026-12-10 (local)

Links for albums, folders and files now share one rule set (`server/link-rules.ts`)
and one Link panel (`src/lib/LinkPanel.svelte`):
- Durations run from 5 minutes to 30 days, or until revoked.
- A password is optional everywhere.
- Downloads are on unless turned off.
- A new link is copied at once and has **Send…**.

Album links gain until-revoked and passwords. File and folder links gain the
short durations. The album sheet lists and revokes every link to the album,
including ones made through the older `/api/shares` path. That path now creates
album links through the same code, so household Managers can no longer make
public album links through it; only the owner or an administrator with album
access can, as the sheet already said. Links a Manager made earlier keep working
until that Manager loses Manage. **Copy** on an album link keeps its address;
**Replace** (`/links/<id>/replace`) issues a new one. No schema change.

## Marketing home: send it in a chat — 2026-12-11 (local, unpublished)

openbacky.com's home page gains a card after the film, "Sharing in WhatsApp is
easy. So we fit right in.", for the Android share flow: a 30-day quick link, or an album whose
added people can put their photos in. A sample chat beside it shows the link
preview with the description shared links really send, the address and the
whale site icon. The four rooms are cut to three one-line points each, about 40% fewer
words. Their cards now draw what the lists used to say: the share sheet's
Household, People and Link tabs with role pills, an end date and the download
switch; chips and a month on Photos; the Documents and All files switch on
Files. Sharing's points are "One link for the chat", "Collect everyone's photos"
and "Who can see it". Also, the FAQ adds "Can I still share in WhatsApp?", and the meta
description mentions one link. Guest uploads without an account stay off the
site while Event collection is Beta. Not published: one-tap **Send link** needs
an Android build newer than 0.4.32. The operator shared a WhatsApp screenshot of a
quick link on 11 December 2026: the preview showed the photo, the "Shared by"
title, the description, app.openbacky.com and the site icon. Album links and
other chat apps are not checked. See `marketing-site/README.md`.

## Share an album from the Android share flow — 2026-12-11 (local)

Gallery → Share → openBacky → **Album** now offers **New album** and, after the
upload is queued, **Share the album**: see who has access, add people by contact,
@username or email (*Can view* or *Can add photos*), and send the album link with
its name and cover in the chat preview. **Send link** now waits for the first
photo's preview (Copy works at once), because chat previews never update. Owners get both steps, Managers can add
household members, and contributors see the plain upload screen. The web uses the
native share sheet only on builds reporting the new `shareSheet` capability, so
Play 0.4.32 copies links instead of crashing. No server or schema change. See
[Android sharing](ANDROID_SHARING.md#share-an-album-from-the-share-flow).

## Send as link and chat link previews — 2026-12-10 (local)

Shared links now preview in WhatsApp and other chat apps with the album or file
name and its cover thumbnail. Password, unknown, expired and revoked links get
one generic preview. Both runtimes serve this, and hosted routes `/s/*` through
the Worker. On Android, Gallery → Share → openBacky offers **Send link**. It
uploads the originals into a hidden collection with a 30-day quick link, with
downloads on. **Send link** works at once through the new `ShareSheet` plugin, and
the screen says when the first photo's preview is ready for the chat preview. The
link's page says when more photos are on the way and refreshes itself. Hidden
collections may now start empty; unlinked ones are still pruned after 24 hours.
Sending needs a new APK; older apps copy the link instead. See
[Android sharing](ANDROID_SHARING.md#send-as-link). WhatsApp rendering of the
WebP thumbnail and the physical share sheet are not yet checked on a phone.

## Photographer camera-card handoff pilot — local implementation

Hosted album owners can open **Event collection → Photographer handoffs**, enter several photographers and their cards, and create the private links together. Each card has its own seven-day link, source inventory and verification receipt. The photographer chooses a folder and can reselect it after an interrupted transfer. The managed upload path checks each 8 MiB part against its source hash. Originals count toward the owner's quota and stay outside the event gallery.

The studio downloads the original folder tree, rereads its extracted copy, and can replace individual missing or changed files. Both views show the first successful studio verification time. Pilot limits are 2,000 files and an 800,000-byte inventory per card folder, plus the hosted plan's per-file limit. D1 migration 0071 adds card records. Field testing with a working studio is pending.

## Household space in Admin → Storage; owner stars in shared albums — 2026-12-10

**Storage gifts** move from Configuration to **Admin → Storage** (hosted
superadmin). Each active account card has **Change space**: an inline editor
that looks the household up fresh, shows the plan base, extra space and use,
and steps the extra space in whole GB. Saving asks for confirmation; reducing
space also needs a reason (1–500 characters), which the Worker requires and
keeps in `household_storage_gift_changes` (D1 migration 0072, schema 72) with
each committed change. The editor shows the last change and its reason. An
**Extra space** list shows households with extra space. Self-hosted has no
household gifts.

**Shared albums** now show the album owner's stars to the other people in the
album, as the Favourites highlight already counts them: album and received
album listings add `owner_favourite` for non-owners (both runtimes), except in
archived albums and hidden collections. Tiles show it as an outlined star named
"Favourite of <owner>". Other members' stars stay private. The album's Favourites filter
includes your stars and the owner's (user decision, 10 December 2026); your
own star and the toggle are unchanged.

## Hosted event collection pilot — 2026-12-10 (local implementation)

Any hosted album owner can name an event, print its guest upload QR sign, collect photos and videos until a deadline, and issue a separate private link to a curated offline album. Recipients can verify the saved originals and confirm delivery. New links use the event URL format; previously printed wedding QR codes and previously issued download links still work. The pilot uses the hosted upload path and D1 migration 0070. Physical-phone and live-provider rehearsal are pending. See [Event collections](MEDIA_AND_USERS.md#event-collections-on-hosted-openbacky).

## Camera RAW photos open in the photo editor — 2026-12-10 (local implementation)

A camera RAW in the Library now shows **Edit photo**. The server prepares the
picture the editor works on: the camera's own embedded JPEG when it is at least
85% of the sensor's long side, otherwise a LibRaw decode with the camera's white
balance (full size up to 26 MP, half size above, so a decode fits the hosted
media container's memory), within the editor's 48 MP limit. **Save copy** renders
the same picture with the recipe and adds an edited JPEG (`<name>-edited.jpg`)
beside the RAW, which never changes. Editing a RAW in place is not offered: an
edited RAW would need a decision on what Download returns. New routes:
`GET /api/entries/:id/edit-source` (owner, download access; hosted throttled per
household) in both runtimes, and `/photo-source` in the media container; the
container's `/photo-edit` takes `raw:true`. No schema change and no new container
files. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Photo editor: Light, Colour and Detail tabs, Sharpness, Clarity and zoom — 2026-12-09

The editor's **Adjust** tab becomes **Light** (Auto, Restore, a brightness
histogram, Exposure, Contrast, Highlights, Shadows, Whites, Blacks), **Colour**
(Warmth, Tint, Vibrance, Saturation) and **Detail** (Sharpness, Clarity,
Vignette, Grain). The editor zooms (double tap, pinch, Ctrl-scroll, **Zoom to
100%**) and draws the visible part sharp; in Detail the zoom follows the chosen
control (100% on the subject, the whole photo for Vignette). Undo, compare, zoom
and the other photo tools float over the photo in slim translucent pills, so the
photo is larger on phones. The preview and the saved render share one banded
implementation, pixel-identical without straightening. Recipes using the new
settings are version 5; the media container image ships the new
`photo-edit/detail.ts` and `pixels.ts`. No schema change. RAW files stayed
read-only in the editor until the 2026-12-10 change above. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Restore balances midtones — 2026-12-07

**Restore** no longer turns a magenta-faded print green. It now takes the
average colour of the photo's darkest 1%, middle half and brightest 1% (by
brightness) and makes all three neutral, using a per-channel midtone curve
alongside the black and white points. Edits made this way are version 4
recipes; a media container that predates them refuses them with a retryable
error instead of saving without the curve. Restore edits saved earlier keep
their version 2 levels and render unchanged.

## Card frames — 2026-12-07

**Make a card** gets frames in the Design tab: Hand-drawn, Film strip,
Scrapbook, Ribbons & bows, Confetti edge, Botanical line art, Art Deco gold,
Marigold toran and Mandala corners, picked from 2026 trend research. One at a
time, drawn to fit every card size, with colour choices; the words keep clear of
the frame. Ships together with stickers. See
[photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Card stickers — 2026-12-07

**Make a card** gets a **Stickers** tab: 48 bundled Fluent Emoji stickers in six
groups. Templates suggest a few, which can be replaced in place, moved, resized,
tilted or removed like words, and more can be added. Keys pressed in the card
designer no longer reach the photo viewer behind it (Delete had been its Trash
shortcut and arrows changed photo). See
[photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## More card templates — 2026-12-07

Six more card templates, each with its own layout: Congratulations, Anniversary
(instant-photo frame), Welcome baby, Festival (Happy Diwali by default, works
with Hindi and Marathi), Get well soon (side by side) and Graduation. Eleven in
all. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Card follow-ups: tilt, centre guides, Save the date, view-only albums — 2026-12-07

Card words can be tilted up to 20° and snap to the card's centre lines while
dragged. A **Save the date** template adds a round portrait. Cards made from an
album shared with you for viewing (when download is allowed) now save to your own
Photos' Uploads folder. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Straighten a print — 2026-12-07

**Crop → Straighten a print** flattens a print, album page or document
photographed at an angle: drag four handles onto its corners and it becomes a
rectangular picture with its real proportions, which the other edits then apply
to. Together with **Restore** this digitises old family photos. Version 3 recipes;
the container image ships the new `photo-edit/perspective.ts`. See
[photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Edit in place with Revert to original — 2026-12-07

**Save** in the photo editor now edits the photo itself; **Save as a copy**
remains. The original file is never changed (phone backup matching reads it); the
recipe and one full-size edited version are stored beside it. Everyone who sees
the photo sees the edit, downloads offer Edited and Original, copies carry the
edit, and **Revert to original** restores the photo. The edited version counts
towards storage. Schema: self-hosted 47, hosted D1 0069 (edit columns, an
`edit_cleanup` table and triggers). Hosted photos in a connected bucket stay
copy-only for now. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Make a card — 2026-12-06

**More → Make a card** turns a photo into a greeting card or invitation without
another app: Photo and words, Birthday, Invitation and Thank you templates; Square,
Portrait and Story sizes; words in five self-hosted typefaces (three with
Devanagari), with colour, size, alignment and a shadow or box; framing of the
photo; and a pen. The card is drawn in the browser and uploaded as a new 2160 px
wide JPEG through the normal upload path: into the album it was made in when you
can add to it, otherwise where Photos uploads go. It is offered only where the
photo may be downloaded and there is a place to save it (albums shared for viewing
only do not offer it). No server or schema change. See
[photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Photo editor: Restore, copy and paste edits, subject-aware crops — 2026-12-06

**Restore** fixes faded or tinted photos such as old prints and scans with one
tap, by stretching each colour channel to the full range. **Copy edits** and
**Paste edits** carry a look and light and colour settings to another photo
(Restore is measured again for each photo). In the Library, new crop ratio
frames start on the photo's subject using the focus point openBacky already
keeps. Edits with Restore are version 2 recipes, so a media container that
predates Restore refuses them (a retryable error) instead of saving a copy
without it. Pasting onto many photos at once waits for in-place editing. See
[photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Photo editor opens full screen in the viewer's style — 2026-12-06

**Edit photo** now fills the screen on the app background, like the viewer it
opens from, instead of a boxed dialog with a dark letterbox. The top bar holds
close, the file name with its output size, and **Save edited copy**. Undo,
redo, Compare and Rotate sit under the photo. One floating panel holds the
active tool above labelled Crop, Filters and Adjust tabs on phones; from 900px
it sits beside the photo with all six sliders shown. On phones, Adjust shows one
slider at a time, picked from chips that carry each value. Every colour follows
the chosen theme, including Dark ink. Recipes, rendering and saving are
unchanged. See [photo editor interactions](PHOTO_EDITOR_INTERACTIONS.md).

## Highlights become photo stories — 2026-12-05

Automatic Favourites highlights are no longer rendered as videos. They play in
the app as timed photo stories (four seconds a photo, progress segments, tap to
step, hold to pause, swipe down to close) built from the album's previews, so
they cost no encoding or storage and always match the album. The album header
crossfades the highlight's photos; Photos tiles and album cards open the story.
Sharing with members and leaving photos out are unchanged. **Create video**
remains for on-demand MP4 exports. Highlight videos rendered before stories are
released by background cleanup. See [Media and user management](MEDIA_AND_USERS.md).

## Album highlights for members, vertical films and highlight placement — 2026-12-05

Automatic Favourites highlights are vertical (720 × 1280) when most photos in a
chapter are portrait, with each photo over a blurred copy of itself. Photos shows
highlights as a row of 9:16 tiles under a date-style heading; an album with a
ready highlight gets a taller header with **Play with sound**. Everyone an album
is shared with in openBacky (household grants and account shares at any level)
can watch its automatic highlight while the owner keeps **Share with album
members** on (the default); access is checked on every play and saving the MP4
follows each person's download setting. Email guests, public links and hidden
collections are excluded, and custom cuts stay owner-only. Owners can leave a
starred photo out of the highlight. A full 256 MiB video cache drops the
least recently played videos and remakes them on demand. Schema: self-hosted
46, hosted D1 0068. Notifications for highlight updates are deferred. See
[Media and user management](MEDIA_AND_USERS.md).

## Phone albums on Albums; On this phone retired — 2026-12-04 (local, unpublished)

On the Android app, Albums lists the phone's media folders as phone albums with
backed-up counts. Each opens a page to back the album up once (optionally into a
matching openBacky album), keep it in Auto Backup, and browse its photos with
backup marks. Device backup is now Auto Backup only; old On this phone links open
Albums. Photos Add opens the system photo picker. The Albums toolbar matches
Photos: a Favourites chip and the All, Yours and Shared chips, with Select and
View options as round icon buttons on phones. See
[DEVICE_BACKUP_UX.md](DEVICE_BACKUP_UX.md).

## Android Photos viewer — 2026-12-03 (local, unpublished)

Phone-only photos and backed-up photos share the full-screen viewer and follow
the visible timeline when swiping or using Previous and Next. Never-backed-up
photos can display the original from MediaStore. A backed-up phone tile can
open its verified original even before the corresponding server entry appears
in the timeline. Displaying a phone original hides the redundant quality toggle.

## Preview-first photo originals — 2026-12-03 (local, unpublished)

The signed-in photo viewer can upgrade its current preview to a verified
Android local original, an authorized cached copy, or the full file from
storage. Both server editions support a metadata-only version check on the
existing download grant. The Original control remains available. Network and
device-storage limits are documented in [Media and user management](MEDIA_AND_USERS.md#opening-a-photo).

## Harbour emails and plan-change notices — 2026-11-30 (local, unpublished)

Every hosted email now uses the harbour teal and apricot design from one
template module (`cloudflare/email.ts`): sign-in and signup codes and links,
household invitations, album and folder guest invitations and codes, storage
recovery notices, and billing emails. Account, guest and notice emails share a
teal logo band, a single primary action or code and a quiet safety note. Email
copy spells the brand openBacky, and production pins the sender to
`openBacky <hello@openbacky.com>` in `infra/production-config.ts`.

Hosted billing emails use the harbour teal and apricot layout: a hero with live
headline text, a three-step checklist with the plan-specific next step (connect
your bucket, upload, or invite your family), a plan facts grid and a sign-off
from Ashish as founder. Plan changes on an active subscription now send one
email per applied change through a new outbox (D1 0061, hosted schema 61);
see `docs/HOSTED_BILLING.md`. Self-hosted has no billing and is
unchanged. Rendering was checked in headless Chromium at 375 and 600 px only;
Gmail, Outlook and Apple Mail rendering remain unverified until a real send.

## Archive Fold page redesign — 2026-11-16 (local, unpublished)

Web-only redesign of the main pages to the approved Archive Fold concept; no
API, schema, permission or Android changes. Library and Recent share a square
grid with an Add menu (Upload files, New folder), a Favourites toggle and an item
count. Albums gain All/Yours/Shared chips and a Recently updated strip; Shared
with me gains kind chips; Shared links shows Links and People as two tabs.
Trash shows days left per item, Activity is grouped by day with kind chips,
System status has an overall chip, Household groups members by state and
Plans & billing leads with the current plan and usage. Storage links to Free up
space, Trash and Device backup; Account has a section jump bar. On this phone
replaces its three-way chooser with one landing (see
[DEVICE_BACKUP_UX.md](DEVICE_BACKUP_UX.md)). Add to album can create an album
in the same dialog. Sign-in, setup and onboarding show an abstract Archive Fold
illustration beside the form from 1100px. Several counts and filters cover only
loaded pages (shown with "+"); Activity kinds are inferred from the request path.
Chromium browser suite qualified; Firefox, WebKit and physical Android remain
unverified.

## Bulk device matching and scan caches — 2026-11-08 (local, unpublished)

Room 7 persists revision-bound local fingerprints and bounded remote catalog
snapshots. Both API runtimes implement batches of 25 matching checks and indexed
cloud manifest identities, with forward SQLite 40/D1 0058 migrations. Unchanged
catalogs reuse snapshots; changed catalogs refresh them. Existing verified chunk
vectors can acquire the index without another cloud byte read. Positive matches
retain fresh provider and policy checks. Cached scans avoid per-file credential
decryption and retain cancellation/account-change checks. Older hosted APIs
continue through the existing fallback.

The signed diagnostic APK is installed on the wireless Samsung phone with
automatic uploads off. A complete unchanged repeat checked 3,779 sources in
3.031 seconds (2.032 seconds in the engine); a second repeat took 3.036 seconds.
Both reused all results and found 384
backed-up files with no error or queued upload. The earlier implementation took
36.296 seconds for 3,776 sources. Automated validation covers both runtimes, Room migration
and native debug/release tests. The new bulk API and D1 migration have not been
published; physical timing against the current server qualifies only the native
improvements. Full bulk-path cold-scan qualification remains a release gate.
See [ANDROID_NATIVE_CONTRACTS.md](ANDROID_NATIVE_CONTRACTS.md#matching-performance-caches-room-7-local-2026-11-08).

## Background incremental device matching — 2026-11-08 (local, unpublished)

Android queues uploaded-file matching after media permission/enrollment and
continues through WorkManager independently of automatic uploads. Room 6 stores
source and remote revisions plus batched progress. Repeat scans list metadata
and reuse unchanged results; changed sources or remote candidate groups are
rechecked, with a 24-hour maximum result age. Both API runtimes expose restricted
own-media matching routes to enrolled devices. Cached counts replace duplicate
foreground scans on new bridges; older servers retain the legacy fallback.
Cleanup still verifies copies afresh before destructive actions. The wireless
foreground matcher’s receipt-induced cancellation and transient network-read
failure are also fixed locally. Hosted rollout, an updated APK and physical
background/killed-process qualification remain pending.

## Hosted Google authentication — 2026-11-05 (local, unpublished)

Web GIS and Android Credential Manager now support Google sign-in/sign-up.
Verified Gmail/Workspace accounts link to an existing exact email in place,
preserving their account and household. New accounts use the existing signup,
quota and onboarding rules. Email-code fallback and self-hosted password login
are preserved. Migration 0057 adds identity mapping and one-use challenges.
Production public client IDs are configured; no Google secret or staging client
is required. Automated tests use synthetic provider credentials. Production
release and real Google/connected-phone testing are still pending.
See `docs/GOOGLE_AUTH.md`.

## Frontend error tracking — 2026-10-30 (local, unpublished)

PostHog frontend reporting now covers consented browser/WebView JavaScript
exceptions, SvelteKit client errors and unexpected main-API network/5xx errors.
Fresh v2 consent, privacy signals and route exclusions gate every report.
Payloads contain fixed error categories, hashed application stack locations,
a build release hash, and optional random correlation/server request IDs.
Raw messages and private context are discarded; replay, console capture and
Cloudflare logging settings remain unchanged. Both API runtimes validate and
echo request correlation IDs without replacing server-generated audit IDs.
Native background failures and queue/provider trace propagation are outside
this slice. Source-map upload is not configured. See `docs/ANALYTICS.md`.

## Optional hosted analytics — 2026-10-28 (local, unpublished)

The app and all marketing pages share a consent-gated PostHog integration.
A separate openBacky organisation and US Cloud project 693393 are configured on
the capped Free plan. Explicit events cover acquisition, sign-in/onboarding,
storage, albums, sharing and upload summaries. Private URLs/content are filtered;
autocapture, session replay and location enrichment are off. Self-hosted,
development and staging origins remain untracked by default. See
`docs/ANALYTICS.md` for event definitions, build steps and limits.
Account setup is complete; this frontend and the privacy disclosure are not deployed.
Android uses a separate default-off switch under You → Privacy with a quiet,
six-month review reminder in You; website consent is never inherited. The
floating consent controls remain on web surfaces only. Reminders never enable
analytics and are suppressed after opting in or when privacy signals block it.
The 29 October deletion check adds a reference-bearing email-draft flow under
Privacy/Analytics choices and an explicit operator procedure for account-linked
and anonymous erasure. Withdrawal is immediate locally; historical erasure is
manual and verified asynchronously. No customer data was deleted in the check.
See `docs/ANALYTICS_DELETION.md`.

## Shared Hono search pilot — 2026-10-27 (local, unpublished)

Self-hosted and hosted search JSON endpoints now use one scoped Hono router and
one contributor lookup query, with existing session/device checks and runtime
database adapters. Uploads and media delivery remain outside the pilot. The
runtime dispatch code shrinks by 77% in non-whitespace characters; total affected
backend source grows by 21 lines / 578 bytes. The paired regression set passes
259 tests, type/Svelte checks pass, and the full Cloudflare dry run passes using
Colima, including both configured media container image builds. No
deployment or migration is included. See [HONO_PILOT.md](HONO_PILOT.md) for scope,
measurement definitions and limits; further API migration is a separate decision.

## Optional passkeys — 2026-10-26 (local, unpublished)

Both runtimes support opt-in passkey sign-in through Better Auth, alongside the
existing password/OTP flow. The UI offers an optional invitation after sign-in,
remembers Not now per account/origin, and lets users add/list/remove their own
passkeys in You. Roles and resource grants are unchanged. Forward migrations add
credential/challenge tables while preserving existing sessions. Hosted passkeys
require the optional stable BETTER_AUTH_SECRET and schema 52; self-hosted uses a
persistent per-data-directory secret and a secure origin. Android builds enable
WebView Credential Manager with release-certificate Digital Asset Links; app lock
and device-backup credentials remain separate. See AUTHENTICATION.md for setup
and hardware acceptance requirements. This task is prepared for staging review and has not been deployed.
The staging job forwards the optional STAGING_BETTER_AUTH_SECRET Actions secret;
the workflow change requires manual PR merge. Current-base checks passed: 287
staging tests, 83 focused regressions and 38 desktop/mobile browser checks, plus
the production build and Worker dry run. Physical credential prompts remain
unverified.

## Better Auth compatibility core — 2026-10-26 (local, unpublished)

Both API runtimes now delegate existing password credential sign-in and browser
session creation/lookup/logout to Better Auth through a compatibility adapter.
Hosted email OTP, signup allowances, Play review access and outstanding link
redemption retain their existing policy and establish the same scoped sessions.
Self-hosted setup, temporary passwords, administrator resets and password changes
keep their existing records and revocation behavior. Existing cookies and session
rows survive without re-enrollment, password conversion or schema migration.

No new authentication capability or UI is enabled. Generic Better Auth HTTP
routes are unmounted; Google remains future work; the later optional passkey slice is described above. The adapter does
not cache authorization or renew session expiry. Native backup credentials,
app lock and guest/public access keep their separate contracts. See
[AUTHENTICATION.md](AUTHENTICATION.md#better-auth-compatibility-core) for the
compatibility boundary and future framework-secret/adapter requirements.

Local verification passed: 368 focused tests, 21 desktop/mobile browser checks
(one existing WebKit cache-persistence skip), repository check, standalone
strict authentication-module compilation, production build and full Worker dry
run with Colima. Real local workerd/D1 authentication and an arm64 self-hosted
image passed smoke checks, including cookie continuity after restart. Colima's
image build used a temporary test Dockerfile with reduced package-download
concurrency; the repository Dockerfile is unchanged. Both review findings were
corrected and covered by regressions; security review found no actionable issue.
Physical Android and live email delivery remain untested. No commit, PR,
remote migration or deployment is included.

## On this phone status caching and destination priority — 2026-10-30 (local, unpublished)

Room schema 5 adds display-only backup status hints. The phone can show recent
Uploaded/Not uploaded badges immediately after navigation or restart while fresh
checks run. Cache identity includes the browser account, native server/session,
source revision and upload receipts; hints expire after 24 hours and native
sign-out/profile changes clear them. Cached ticks never authorize device cleanup.
The forward migration preserves settings, pending jobs and completed receipts.

Existing-copy recovery checks the configured automatic-backup destination,
including subfolders, before all owned storage, and publishes each recovered match
immediately. Availability checks use four rolling workers so one slow response
does not hold a completed card. Targeted native media queries use indexed IDs
rather than rescanning the full photo catalog for every recovered match. Older
Android bridges keep fresh checks without persistent badge caching. No server
schema change, hosted publish or phone installation is included.

## Administrator album sharing — 2026-10-26 (local, unpublished)

Account administrators with an existing household album grant can create, update
and revoke external account access and public quick links. Hosted administrators
can also invite, resend, renew and revoke email guest access. View, Contribute or
Manage album access is required; account administration alone does not expose
private or foreign-household albums. Ordinary member managers retain household
access management only. Album deletion, content editing and upload destination
permissions remain tied to their existing album roles.

New account shares and quick links retain the original album owner for visibility,
quota accounting and revocation. Removing the administrator's grant blocks further
sharing changes; existing external access remains under the album owner's control
until revoked or expired. Hosted share and guest mutations check the current
actor, session, household and album grant in the same SQL write; guest duration
changes and their session updates commit in one transaction. This closes the
revocation gap across awaited D1 calls. No schema change or deployment is included.

## Hosted email OTP — 2026-10-26 (local, unpublished)

Hosted sign-in and account verification now request six-digit email codes in the
same app/browser, with ten-minute expiry, five atomic attempts, one-use
redemption, global per-email resend limits and existing session/tenancy checks.
Forward D1 migration 0051 stores only challenge and code hashes. Existing hosted
sessions retain their provider identity; outstanding links remain redeemable
while new emails use codes. Member invitation emails point to normal sign-in.
No remote migration, deployment or physical Android acceptance is claimed.

## Folder manager invitations — 2026-10-22 (local, unpublished)

Household folder managers can invite existing openBacky accounts by username or
exact account email as viewers or contributors. Only the owner appoints or
changes managers. Grants stay owned by the folder owner and survive the inviting
manager’s removal; the owner can revoke them independently. Both runtimes record
and display the inviting manager for new grants. Existing grants retain unknown
attribution. Hosted delegation rechecks household membership at mutation time.
Self-hosted schema 36 and hosted migration 0048 add nullable inviter attribution;
no remote migration or deployment has been performed. Hosted household managers can also invite email-only guests with View or Contribute
access and a bounded duration; guest downloads default off. Guest grants remain owned
by the folder owner, who manages roles, downloads, renewals and revocation. Managers
can see guest status and inviter attribution. Public share links remain owner-managed.
Self-hosted email delivery remains unavailable.

## Automatic self-hosted publishing — 2026-12-12 (needs Gitea secrets)

After production deploys a `main` commit, `publish-self-hosted` publishes the version in
`self-hosted-release.json` when Docker Hub and GitHub lack it: amd64 and arm64 image (built with
`CHANNEL=release`), the gitleaks-scanned public source and `v<version>` tag, `verify-release`, then
the GitHub release with `compose.release.yaml` and the changelog section. Finished versions are
skipped, so ordinary deploys do nothing; a version another commit already published is refused.
The secret scan runs before the image push; the release is a draft until its Compose file is attached;
the Docker Hub login is a private temporary file. Changes to the version file, publishing, export or
verify scripts, Dockerfile or `.dockerignore` need manual merging. It stays off until
`SELF_HOSTED_PUBLISH_ENABLED=true` and its Docker Hub and GitHub tokens are set; not yet run.

## Self-hosted version selection and update notices — 2026-12-12

The You and Account pages show the server's version in both editions (`GET /api/release`,
signed-in browsers only; device tokens are refused). Release images ask GitHub's latest-release
API twice a day and show administrators, only, a notice naming the newer release, its release
notes and the `OPENBACKY_VERSION` to set; members and the public `server-info` never see it.
Pre-releases are not announced. Only images built with `CHANNEL=release` check by default;
self-built images report `0.3.0-dev` and stay quiet. `OPENBACKY_UPDATE_CHECK=0` turns the check off;
`OPENBACKY_RELEASES_URL` serves forks and must be https. Pages ask again when their answer is
over 10 minutes old. The release Compose file picks the image with
`OPENBACKY_VERSION` (or a full `OPENBACKY_IMAGE`), with or without Dokploy. The rc.1 Compose
file still requires `OPENBACKY_IMAGE`, so install docs keep it until the next release.
`scripts/verify-release.ts` compares a Docker Hub release's amd64 and arm64 source files with its
GitHub tag; 0.3.0-rc.1 matched on both (81 of 81 files).

## Self-hosted beta preparation — 2026-10-18 (local, unpublished)

Docker Hub is the selected registry; its owning namespace remains unconfirmed.
The local candidate preserves MIT licensing, packages browser/runtime notices,
uses a dedicated server dependency install and provides a version-pinned release
Compose file. Connector revocation now applies to received metadata/media,
inherited destinations and final copy/move publication. Concurrent copies reserve
quota, and a separate SQLite lifetime lock supports SIGKILL/PID reuse recovery
without allowing a second API/backup owner. Application schema remains 34.

Focused regressions and the corrected Gitea/staging factory contract pass
(216 tests, followed by the expanded packaging checks). Sharp, devalue and source-map-js resolutions include security patches.
Remaining dependency findings require triage and are not accepted exceptions. Selected browser journeys pass 33 checks with two explicit WebKit
cache-persistence skips. Final arm64 and emulated amd64 images pass synthetic
setup, account isolation, uploads/ranges, shares/revocation, trash, previews,
restart/SIGKILL and fresh-volume backup/restore including avatars and unfinished
uploads. HDR/poster tests pass inside both images; the Mac's FFmpeg lacks zscale.
Independent source reviews found no remaining concrete issues after fixes.
Trivy 0.76.0 rescanned both rebuilt API images after stable Debian updates and
runtime dependency reduction (123 to 46 installed packages). Each now has 1
critical / 216 high OS records without a reported fix, and zero installed npm
findings. All 164 previously fixable OS records are gone, including 56
critical/high records. Remaining findings are not accepted exceptions. Raw reports
and full CycloneDX SBOMs retain notice-only metadata; separate runtime SBOMs omit
only that metadata from inventory. Both hosted media images also build from the
repository root and pass real PNG/MP4/PDF processing locally. Final API lifecycle,
old-candidate data compatibility, connector and HDR checks pass on ARM64 and
emulated AMD64; Worker validation is a dry run. No hosted deployment occurred.

This is local qualification of an uncommitted candidate, not a public beta or
security certification. Exact corresponding-source materials (including Bun and
native dependencies), dependency vulnerability remediation/acceptance, public source approval,
registry ownership, anonymous pulls and physical Safari/iOS cache acceptance
remain open. Live provider connectors remain unqualified/experimental. See
[SELF_HOSTED_RELEASE.md](SELF_HOSTED_RELEASE.md) for acceptance and publication.

## Android biometric app lock — 2026-10-18 (local, not deployed)

After signing in, Android users can opt into biometric unlock under You → App
lock. Android confirms enable/disable and unlocks the native privacy screen with
fingerprint, face or device screen lock. Cold start and return from background
require authentication; cancellation leaves content hidden. Screenshots are
allowed after unlocking; screenshots and task previews are protected while
locked, including in the background. The setting is scoped to the installed
app/server and keeps background backup independent. No new server session,
passkey, Google provider or database migration is introduced. Existing session
expiry and account policies still apply. See [AUTHENTICATION.md](AUTHENTICATION.md).
Automated native state, contract, paired API and browser bridge checks are local
evidence; hardware biometric/lifecycle acceptance and an updated installed APK
remain outstanding.

## Received album browsing and Library contributions — 2026-11-09 (local, unpublished)

Received albums use the same cover, media cards, View options, sort/group/name,
date, favourite and tag filters as owned albums. Contribute access also exposes
scoped uploader names, uploader filters and optional colour cues; View access
keeps uploader identities private. Upload and Library-add controls follow the
current grant, archive state and export rights. Owner administration stays with
the owner. Existing media can be added from Library or inside the shared album.

Library's single and bulk Add to album pickers include active received Contribute
albums. Adding media grants an explicit album reference to a file the contributor
owns; it does not copy bytes or change storage ownership. Removing that reference
leaves the Library file intact. New upload contributions retain the existing
owner-funded destination and Trash behavior. Both runtimes recheck the grant,
session and source ownership in the insertion. Hosted migration
`0059_received_album_references` preserves existing tenant constraints and adds a
narrow active-grant exception for own-file references. Normal Library access
remains scoped to each household; foreign media is available only through its
explicit album membership. No remote migration has been applied.

## Received albums in Albums — 2026-11-09 (local, unpublished)

Active account-shared albums also appear beside owned albums in Albums, with a
“Shared by {name}” tag. Cards keep the existing received-share routes and rights;
they remain in Shared with me. Both runtime listings apply sorting, filtering,
pagination, archive visibility and hidden-collection exclusion before paging.
Revoked or expired grants and disabled senders cannot add recipient cards.
Album card titles wrap to their natural height; counts and attribution tags
flow directly below them, aligned to the start.

## Shared with me discovery and routing

The local Shared with me hub uses compact clickable rows with sender usernames, access levels, expiry and download restrictions, and bounded pagination. Recipient folder links open inside Library; recipient album links use the Album grid and viewer. Existing `/received/<grant>` invitations resolve to these views, with the original grant retained in the destination URL. Shared context identifies ownership, and folder breadcrumbs stop at the granted root. Individual supported files open directly in preview; other file types show download/copy actions when allowed. Downloads, owner-funded contributions, removal of own contributions and background Save to Library copies continue using recipient routes in both runtimes. The previous received-collection modal is retired. This change is local and has not been deployed.

## Current V1 implementation

### Daylight Archive makeover — 2026-10-16 (local, not deployed)

The shared Svelte application and marketing home/pricing/privacy now implement
Daylight Archive, local Source Sans 3, Archive Fold controls and Harbour Fold
Backy. Desktop navigation reserves a labeled sidebar; mobile retains compact
navigation and a focus-contained drawer. Search opens with results before filters,
and mobile media uses two columns. Launcher/splash/notification icons and Android
system-bar presentation match. Pricing, permissions, upload and backup contracts
are preserved. See `docs/UIUX.md` and `DESIGN.md` for the implemented system.

Focused desktop/mobile browser checks, type checks, build and Android build/unit
checks passed. Native device/emulator visual qualification remains open because
the disposable emulator could not start with available disk space. Hosted dry-run
validation needs Docker. Broader legacy-suite limitations and local before/after
captures are recorded in `factory/evidence/daylight-makeover-1016a/`; this is not
comprehensive release qualification or a deployment.

Library, Albums and Album detail now offer global search in the shared header.
Wide desktop shows a query field; at 1200px and below an accessible search button
expands a full-width field beneath the header actions. Submitting opens the
existing `/search` view with prior filters reset, while existing authorization
continues to determine visible results. Compact dismissal restores trigger focus.
Search supports the document family, including text, PDF and Office files.
Non-preview files expose permission-aware Download file and Open album actions;
shared album download restrictions also apply to previews. Submission focuses the
Search heading, short-query validation focuses the query field, and file details
restore focus to their result when closed. Applied filters remain visible and
individually removable when the disclosure is closed; date chips and the active
count reflect effective date bounds rather than an unfilled date mode.
This is a local web extension of Daylight Archive; no deployment or native
qualification is claimed.


### Household Library timeline — 2026-10-15 (local, not deployed)

Household members use the same Library layout for their own uploads and originals
shared with them. Media and Documents aggregate shared-folder descendants before
sorting and pagination, including storage and personal-favourite filters. Folder
shortcuts remain in All files; Media no longer requires opening a shared folder.
Shared cards show a small owner avatar at the bottom-left instead of the folder's
sender banner. Per-file grant routes preserve preview, download, copy, rename and
removal restrictions; mixed selections offer only common permitted actions.
Mixed deletion distinguishes owned-file trash from shared-folder removal, checks
affected audiences only for owned entries, and waits for that check before
enabling confirmation. Permanent deletion is limited to entirely owned selections.

Both runtimes use the same bounded query with owner, connector, household, expiry,
deleted-ancestor and response-field checks. No schema change is required. Local
validation passed 173 sharing/tenancy/access tests, desktop and mobile Library
flows, type/Svelte checks, and the production build. Worker dry-run passed with
unchanged containers skipped; full container dry-run could not launch Docker.

### Dedicated web billing page — 2026-10-16 (local, not deployed)

Plans & billing has its own `/billing` route and main navigation entry, with
responsive Free 10 GB / My storage / Plus / Family cards, annual tax-inclusive
prices, sandbox labeling, and Paddle security and buyer-support links. Household
members can compare plans; checkout, resume and portal remain administrator-only.
Native apps and self-hosted installations exclude the page. Unpaid plan changes
reuse one owned transaction, with serialized updates and timeout-safe retries.
No new migration is required. Actual Paddle test-card payment remains pending.

### Annual-only Paddle billing — 2026-10-15 (local, not activated)

Pricing and web account billing use Free 10 GB and annual-only USD 30/48/99
paid plans, including applicable tax. Three sandbox SaaS prices are configured;
15 country/plan price previews passed. Worker checkout, portal, signed webhook
projection and forward migration 0046 are local. Native billing stays hidden.
Actual test-card checkout/webhook delivery and storage-accounting qualification
remain pending; paid checkout is disabled without complete provider settings.
See `docs/HOSTED_BILLING.md`.

### Recovery and upload reliability audit — 2026-10-14 (local, not deployed)

D1 restore preparation now discovers the exported schema and preserves every
table's data, sequence high-water values, indexes, views and triggers. Invalid
references and hierarchy/dependency cycles fail before output publication.
Self-hosted backups now include private avatar bytes. New regressions cover
current-schema round trips, restored login/avatar access and unfinished upload
resume, plus local/provider-finalized bytes surviving failed publication and
restart with idempotent completion. No schema migration is required.

Focused validation passed 30 unit/recovery and 189 integration/migration checks,
zero-diagnostic type/Svelte checks, the build and the upload-resume browser case
in all five configured browser projects. Live hosted restore/provider/job drills
and physical Android/iOS acceptance remain pending. See [RECOVERY.md](RECOVERY.md).

### Bounded HDR video posters — 2026-10-13 (local, not deployed)

Both runtimes share a video poster recipe that emits RGB8 PNG frames at no more
than 2048px per side, without upscaling. PQ and HLG HDR frames are linearized,
tone-mapped and converted to sRGB/BT.709 before WebP generation. The intermediate
PNG limit is 16 MiB, derived from the worst-case 2048-square RGB8 raster plus
encoding overhead; output dimensions and PNG depth/type are checked before
loading the frame. Missing, oversized and invalid frames now have separate
sanitized errors. Docker builds verify the required zscale and tonemap filters;
macOS source installs need ffmpeg-full on PATH. Existing failed jobs can use
Retry preview after deployment, without reuploading originals. No schema change
or production retry is included.

### Photo viewer preview trial — 2026-10-12 (local, not deployed)

Photo viewer previews use a 1440px longest edge and WebP quality 82 in both
runtimes. Opening an existing photo queues its older viewer preview for refresh,
keeps that preview visible during processing, and changes the cache version
after successful publication. Concurrent views queue one refresh; failures retain
the usable preview and existing retry controls. Video and PDF previews retain
their existing recipe. The versioned photo derivative needs no database migration
or native Android rebuild.

### Shared-link invitations — 2026-10-09 (local, not deployed)

Successfully opened public shares offer a small Google Play link in the header
and a separate "Create your space" invitation below the shared content for
signed-out hosted visitors when the auth status advertises signup. Signup-status
failures leave sharing usable; locked and unavailable links have no promotion,
signed-in users have no signup invitation, and native apps hide the install link.
Single-file download links use direct browser navigation so SvelteKit does not
intercept them as app routes. Preview and download grants are unchanged.

### Household access and invitation fixes — 2026-10-08 (local, not deployed)

The Household page shows available member places, identifies people by name and
email in confirmations, distinguishes invitation revocation from account
disabling, explains roles and role-change sign-out, and uses 44px action targets.
Both runtimes count enabled accounts toward capacity, including pending hosted
invitations; disabling/revoking frees a place, and concurrent creation/re-enabling
cannot exceed the limit. Unchanged hosted access saves preserve sign-in sessions.
D1 migration `0042_member_invitation_status.sql` stores accepted invitations
independently of sessions and backfills legacy profile/magic-session evidence.
The migration is authored locally and has not been applied remotely.

### Android native origin isolation — 2026-10-05 (local APK fix)

Native enrollment, saved credentials and Room profiles are bound to the server
origin bundled in the APK, including uploads, push, workers and reboot recovery.
A retained connection to another origin stops with `DEVICE_ORIGIN_DENIED` before
network requests. Reconnection requires explicit native sign-out or a clean
reinstall; queued work is never moved to another server. No schema or hosted API
change. Regression fixtures prove six previous-origin requests before the fix
and zero afterward; 135 Android tests pass in each debug/release variant.

### Gitea Git history migration — 2026-10-02

All 81 published GitHub branches were copied to the private Gitea repository
`ashish/openbacky` over HTTPS, with every commit ID verified. Gitea is now
`origin`; GitHub remains `github`. Local worktrees and unfinished branches are
preserved. Provider-specific factory guidance and staging Actions are provided
on the `staging` branch for review. No historical issue/PR metadata, deployment credentials,
runner registrations or branch protections were transferred. See `docs/GITEA.md`.

### Alchemy staging infrastructure — 2026-10-02 (local, not deployed)

The `staging` branch defines an Alchemy-managed hosted environment at
`staging.openbacky.com`, with a separate D1 database, private R2 bucket,
media queue, media/video Containers and generated encryption/signing keys.
The existing hosted application and forward migration chain are reused.
Branch-scoped Gitea Actions with an explicit deploy enable flag, local checks/builds and post-deploy smoke checks
are implemented. Production commands remain unchanged. Local declarations,
migrations, hosted contracts, builds and compiled Worker routing pass;
Docker image validation and live email/media acceptance remain unverified.
No cloud resources or remote migrations were applied. See `docs/STAGING.md`.

### Hosted preview edge cache — 2026-10-01 (local, not deployed)

Generated WebP image previews, video posters and PDF first-page previews can
reuse an internal Cloudflare edge cache after every request's existing access
and active-key checks. Versioned, household/storage-scoped entries expire after
one hour and are limited to 8 MiB; originals, video ranges, HLS and temporary
fallbacks retain existing delivery. Browser responses stay private/no-store,
and the account-local browser cache remains. Cache-result headers, Server-Timing
and sanitized structured logs support later measurements. The checked-in
`OPENBACKY_EDGE_PREVIEWS=1` enables this hosted-only optimization; no schema
change or production publish is included. See `docs/HOSTED_PREVIEW_CACHE.md`.

### Admin Configuration redesign — 2026-12-04 (local, not deployed)

Admin → Configuration opens with a guided Payments panel for the live Paddle rollout. It shows a mode badge from `newCheckoutEnvironment`, live readiness, the test household by name and email (chosen by account email), and confirmations before live checkout or opening to everyone. `GET /api/admin/config` adds `payments`, a yes/no `services` checklist built from the Worker's own configuration checks, and `inUse` per setting. The API enforces the order in single-statement guarded writes:

- a real test household before live checkout;
- `all` only while it is on;
- no switching, narrowing or deleting the household while it is on;
- turning off always works.

`GET /api/admin/storage-gift` lists up to 100 gifted households with their first active administrator and allowance. Generic flags and variables are collapsed under Other settings and labelled In use or Not in use. There is no schema change.

### Hosted household storage gifts — 2026-12-04 (local)

In Admin → Configuration → Storage gifts, the browser superadmin finds an active
account by email and sets its household’s total complimentary managed storage in
whole GB. The gift is added to the effective allowance on any plan and persists
through billing changes. Entering zero removes it. Reductions must fit existing
managed files (including Trash) and active reservations. Recovery and retention
use the Free allowance plus the gift. D1 migration 0064 stores gifts separately
from subscriptions. Self-hosted installations retain their operator-set limits.

### Hosted superadmin configuration — 2026-09-29 (local, not deployed)

A configured `SUPERADMIN_EMAIL` can open `/config` to manage global feature flags and non-secret variables in D1. The API restricts reads and writes to that signed-in browser account and records audit actions without setting names or values. Existing Worker bindings continue to control behavior until individual settings are connected to D1. Migration `0039_runtime_config.sql` is authored locally and has not been applied remotely. See `docs/HOSTED_CONFIGURATION.md`.

### Album detail layout — 2026-10-01 (local, not deployed)

Album detail uses square thumbnails with three columns on mobile and responsive columns on desktop. The item count sits beneath the title; overlapping contributor avatars, sharing and overflow controls stay beside it. Mobile keeps Add media in bottom navigation, with image/video and sort/filter controls in a compact row. Library Media now follows the same gallery geometry, as described below.

### Selection-bar sharing — 2026-10-10 (local, not deployed)

The Library selection bar has a Share action. One file opens the existing file share dialog. Two or more files (up to 100) can be shared as a **hidden collection**, which is the default, accepts any file type, and is not listed in Albums or search. They can also be shared as an album, which is limited to photos and videos. Both options create the album and its items in one request (`POST /api/albums` with `hidden` and `entryIds`), then open the existing album access dialog for household, external, guest and link sharing. Files are never moved or copied. Owners can promote a media-only hidden collection with "Keep as album". Hidden collections older than 24 hours with no active grants, recipient shares, links or guest invites are pruned when albums are listed or created. Schema: SQLite v32 and D1 migration `0043_hidden_collections`.

### Shared headers and media controls — 2026-10-07 (local, not deployed)

Signed-in pages use a shared header with the compact whale and an explicit
Transfers button action. The 2026-10-08 local refinement gives every signed-in
page the same 18px, 700-weight title and pins the header while scrolling. Album
detail titles use this header and update after edits; safe-area insets, wrapped
titles, date jumps and selected-item toolbars retain clearance beneath it. Native status failures remain visible inside the panel.
USB diagnostics identified stopped native list reads resolving a command-shaped
`DEVICE_ORIGIN_DENIED` response, which crashed the panel's array rendering.
The web panel validates these responses for compatibility with older APKs;
updated native read methods reject stopped errors with their existing code.
Origin isolation and queued-work ownership remain enforced. This fix has not
been installed on the connected phone.
Album Archived browsing lives in Sort & Filter; its selected choices use Search's
accent pill styling. Library Media follows Album's square gallery with 160px
minimum desktop columns, 5px gaps, three mobile columns with 3px gaps, and 2px
corners. Date headings use the same icon and text sizes. Files keep their 8px
corners and gaps. Library toolbar controls align at 44px; Album's photo, video
and sorting icons share 18px artwork and matching button heights.

### Grouped section selection — 2026-10-07 (local, not deployed)

Selectable group headers have a right-aligned checkbox with unchecked, checked
and partial states and a 44px target. Library Media, Documents, All files and
Recent, Album lists/media, shared links, public collections and guest albums
select only loaded items eligible for the page's existing actions. Selecting or
clearing a section preserves other selections. Folders remain outside Library
bulk selection, its 100-file cap stays enforced, and view-only/archived media
keeps its existing restrictions. Album lists support Archive/Restore for selected
owned or managed albums; shared links support confirmed selected-link revocation
through existing APIs. No authorization, runtime or schema change is included.

### Device backup overview — 2026-10-01 (local, not deployed)

The Android overview uses two compact cards for the phone, source/destination, transfer counts, progress, Edit backup/Pause transfers, and backup settings. The media checkbox enables or disables automatic backup and requests missing Android access; it does not revoke system permissions. Wi-Fi only preserves other saved constraints and uses the existing unmetered-network policy. Active progress comes from confirmed upload bytes, capped at 99% until completion; idle progress reflects completed items. Waiting messages distinguish observed offline/cellular connections from unspecified device conditions. Permission management, selected-photo access, imports and troubleshooting remain under More backup options, with mobile Add opening one-time import. The existing native bridge and schemas are unchanged; physical-device permission and background qualification remain outstanding.

### Global whale transfers — 2026-10-01 (local, not deployed)

A compact whale opens Transfers from every signed-in app route: a mobile bottom
sheet and desktop right drawer group device backup, browser/collection uploads,
picked phone uploads and downloads. Progress uses confirmed bytes and stays
below 100% until completion. Browser downloads report a browser handoff, without
inventing progress. Updated Android builds expose account-scoped DownloadManager
progress, cancel unfinished downloads and open completed files; older builds
retain notification guidance. Backup counts exclude picked uploads.

The original marketing Rive writer generates navy/sky transfer poses with SVG
fallbacks. Transferring eats a file, waiting looks curious, and attention uses a
strained face with an explicit alert badge. Happy and neutral poses have no
animation tracks. Reduced motion and background state stop playback. Runtime
WASM and fallback files are bundled locally; the self-hosted shell permits WASM
compilation without permitting JavaScript eval. Physical Android background and
external file-opening qualification remains outstanding. Focused UI, contract and
Android tests pass; broader hosted device-session/push tests return enrollment
503 failures that reproduce with the unchanged base Worker. Full container
validation is blocked by an unresponsive Docker daemon; Worker-only dry run passes.

### Hosted email sign-up — 2026-09-24 (local, not deployed)

Hosted visitors can request a one-use, 15-minute email verification link. Redeeming it creates an independent household and its administrator account, then starts a magic session and profile onboarding. `ALLOWD_USER` is an optional comma-separated list of permitted sign-up email addresses; when unset, any valid new email can register. Requests for ineligible and existing emails have the same response. New households receive 10 GiB managed storage, a 512 MiB upload limit, one member initially, two connectors, and 100 private shares. Hosted administrators cannot raise allowances through the API. D1 migrations `0036_public_signup.sql` and `0038_hosted_storage_quota_10_gib.sql` are authored locally; they have not been applied remotely. See `docs/HOSTED_SIGNUP.md`.

### Hosted single entry, always an email — 2026-12-09 (local, not deployed)

Hosted sign-in and sign-up share one Continue with email entry. The server picks the email from the account state: a sign-in code, a new-account code that creates the household straight away when verified, or a no-code notice for disabled accounts. Every valid address therefore gets an email, so first-time visitors no longer wait on a code that never comes, and the screen still never reveals whether an account exists. Adds a one-time domain-typo suggestion, a "Nothing yet?" note with Google after the resend cooldown, and a new-space confirmation with a sign-out escape on onboarding. See `docs/HOSTED_SIGNUP.md` and `docs/AUTHENTICATION.md`.

### Hidden Turnstile on hosted email codes — 2026-12-09 (local, not deployed)

One invisible Turnstile widget from the Cloudflare dashboard covers production and staging. Production's site key is in source and its secret is set by hand; staging reads both from Gitea. The browser runs the check only when a code is sent and resent. Failed tokens get 403; requests with no token, or that Cloudflare can't check, share a limit of 20 an hour. Both happen before the account lookup. Self-hosted and local runs are unchanged. A secret Cloudflare rejects is logged and treated as unchecked rather than refusing visitors. The privacy policy links Cloudflare's Turnstile Privacy Addendum, which invisible mode requires.

### Guided Device Backup — 2026-09-25 (local, not deployed)

Device Backup now has a four-step local-folder setup (what, where, organize, review)
with a prefilled phone folder,
automatic device enrollment, preserved folders or a flat destination, and optional
matching OpenBacky albums. One-time imports use the system photo picker independently
of automatic backup. Room schema 3 preserves existing settings/uploads and freezes
organization per job. Both API runtimes restrict generated folders and album references
to the user's own destination. Phone deletions and renames do not propagate. See
[DEVICE_BACKUP_UX.md](DEVICE_BACKUP_UX.md) and
[ANDROID_NATIVE_CONTRACTS.md](ANDROID_NATIVE_CONTRACTS.md#guided-device-backup-and-album-import).
Physical-device picker and background qualification remain to be performed.
The 2026-10-07 local UI refinement checks each selected media type's access,
validates folder names inline, previews full destination paths, and provides
review edits. A fixed-height dialog uses one content scroller and focuses each
step heading. Existing-item selection appears in the first step; defaults remain
new items only and unmetered connections. This refinement is not yet deployed.
Selecting an existing destination folder reuses it directly on fresh setup or
reconnection, with no phone-folder name field or nested device folder. Storage
roots still default to a prefilled phone folder; organization is independent
of that optional folder creation.

### Android background picker uploads — 2026-09-23 (local, not deployed)

In the Android app, Library uploads from a connected device now hand chosen files to the Kotlin sync engine, so they continue after the app is closed or the WebView is killed, on any network, independently of automatic backup. Album, shared-collection and guest uploads, and all browser uploads, keep the existing WebView uploader because device credentials are own-space only. Room schema 2 stores picked file names. See [ANDROID_NATIVE_CONTRACTS.md](ANDROID_NATIVE_CONTRACTS.md#in-app-picked-uploads); physical-device qualification and FCM credentials (`docs/ANDROID_FCM_SETUP.md`) remain operator steps.

Since 2026-09-29 (local, not deployed), opening the signed-in Android app auto-enrolls an unconnected phone so Library picker uploads stay on the native background path. Auto-connect never turns on automatic backup, and a current-session revoke suppresses it until the user reconnects from Device backup; a plain sign-out does not, so signing back in reconnects on the next app open and revokes that phone's prior server session rather than accumulating sessions.

### Media browsing checkpoint — 2026-09-21 (local, not deployed)

The shared Svelte UI used by web/PWA and Capacitor now opens image/video previews full-screen, with scroll/swipe-up file metadata and tags below it. Library Details uses the same metadata component, including uploaded time. Existing name/size thumbnail captions include relative uploaded time. Library and Album listings request uploaded-descending order by default, with uploaded, captured/created (upload time fallback), name and type ordering across cursor pages. Album containers use their creation time because they are not themselves uploaded files. Existing date groups offer day/week/month/year and a heading date picker; jumping can fetch additional metadata pages.

Download-enabled public, account-recipient and guest collections offer Preview/Original choices for individual images, selected files and all files in the current collection. Download all includes unloaded pages, but does not recursively export subfolders or create an archive; browsers may require permission for multiple downloads. Preview means the available image derivative, up to 2048px, not a guaranteed FHD resolution. Videos have Original downloads only. Both runtimes enforce the existing download grant on preview exports. Android routes same-origin API downloads to DownloadManager; Android 10+ uses Downloads and earlier versions use the app's external Downloads directory.

Infinite loading and DOM virtualization are not implemented: listings still use cursor-backed Load more. Physical-device gesture/download acceptance remains untested; no deployment, remote migration, commit or PR is included in this checkpoint.

Both runtimes now include resumable uploads, stable pagination, albums and account sharing, owner-funded collection uploads, durable recipient copy jobs, per-media Unicode reactions, private favourites, private/album tags, authorization-filtered indexed search, a retained notification inbox, and optional session-bound browser push. External OpenBacky account recipients can receive `VIEW` or `CONTRIBUTE` album access for one hour, one day, seven days, 30 days, or until revoked; contributions use the album owner's destination and quota and remain removable only by their contributor. Album owners can create multiple independent anonymous quick links for 5, 10, 15, or 30 minutes, one hour, one day, seven days, or 30 days. Hosted owners can also create stable email invitation pages with `VIEW` or `CONTRIBUTE`; guests request a one-use 10-minute OTP, and the configured access period begins on first verification. Shared folders support account contribution/management roles, scoped contributor removal and manager invitations. Album, file and folder sharing now use one three-tab People-with-access sheet for Household, External, and Anyone-with-link access; recipient durations, export controls, existing grants, direct-link state and revocation remain visible in the relevant tab. Existing hosted folder email invitations remain manageable. The PWA applies deploys without a prompt: a waiting worker from the running build takes over in place, and an older page reloads only after 10 minutes away, while online, with no upload running or awaiting Retry and no dialog open. It also has session-only dated metadata snapshots and an explicit reconnection action.

Album owners choose a storage location or folder directly on the Album page for future uploads, including household, external account and hosted guest contributions. The shared destination tree can create a folder in place. Existing album items stay in their original locations.

Hosted connector uploads now offer direct browser-to-provider multipart transfer while keeping the Worker as the authenticated control plane. Every confirmed part is checked back against the provider for size and ETag before its durable offset advances, and completion still verifies the final object. CORS, network or provider failures fall back to the existing bounded Worker relay without abandoning the resumable session. Managed R2 and self-hosted destinations remain on relay. This Slice 2 path is implemented and locally tested but not yet deployed or qualified against the production B2 bucket CORS policy.

At that point the self-hosted schema was 24; hosted D1 migrations through `0031_folder_guest_access.sql` are authored and tested locally, but have not been applied to a deployment. Push configuration and limits are in [BROWSER_NOTIFICATIONS.md](BROWSER_NOTIFICATIONS.md).

Validation: all 164 local integration/API tests and type/Svelte checks pass. Focused Chromium browser checks cover both external account and email-only guest role selection. The earlier guest, account-recipient and icon-led sharing-summary matrix passed across Chromium, Firefox, WebKit, mobile WebKit and reduced-motion Chromium; its two WebKit offline-navigation driver errors remain unresolved. Full Container validation is blocked because Docker could not be launched. The current production build is blocked by an unrelated worktree edit that places a Svelte `{@const}` at the top level of `MediaCard.svelte`. No live provider, email delivery, push delivery, remote migration or deployment was performed in this implementation effort.

## Locked media and application-theme slices

Slice 1 is implemented in the self-hosted and hosted paths. The local Library update uses Media, Documents and All files tabs. Media remains the default photo/video grid; Documents lists PDFs, text and office files without folders, audio or archives; All files retains the full folder listing. Document filtering runs before pagination in both runtimes, with selected-folder and storage scope preserved. Storage selection stays out of the primary flow for single-storage accounts and appears only when additional storage is configured; the browser remembers the last upload destination. Albums accept photos and videos, use an aspect-preserving justified wall, expose People/Add media/More actions, and open a viewer with keyboard navigation, swipe, double-click/wheel zoom, and true two-pointer pinch zoom.

Media derivative Slice 1 is in progress. Recipe `image-v2` publishes a confirmed attention-cropped 4:3 Library/Album 420 WebP first, followed when needed by an uncropped 2048 viewer WebP at qualities 82/87. Orientation-normalized photos no larger than 420×315 reuse the Library WebP for viewer delivery instead of storing duplicate bytes; larger photos, videos and PDFs keep a separate viewer output. The redundant 1024 Album derivative is no longer generated; existing 1024 keys remain valid viewer fallbacks and cleanup targets. Hosted processing uses Bun Image for bounded decode, orientation normalization and the viewer derivative, with pinned Sharp 0.35.4 used only for the attention crop. Legacy 320/420/768 reads remain compatible. Final authenticated derivatives use a one-hour private browser cache varied by session cookie; public/bearer media and temporary fallbacks remain `no-store`. Video posters seek to roughly 10% of the duration and then use FFmpeg's `thumbnail=100` frame-cluster selection before scaling. Each user may keep one Unicode emoji reaction per album media item; choosing another replaces it atomically. Favourites are private per-user entry state, shown as an outline/solid star, and follow the original file across albums and storage moves. Hosted rollout requires D1 migration `0026_media_derivatives.sql`; it has not been applied.

Slice 2 uses a fixed application theme. The local navy/sky branding update replaces the charcoal/copper palette with white surfaces, navy text, sky actions, coral favorites and gold folders across the app and marketing site. Media overlays retain a dark navy canvas for viewing. Wave mark supplies logos/platform icons; Happy splash supplies the animated loader, website mascot and native launch illustration. No theme switch is exposed. This branding update is local and not deployed.

Media completion Slices 6 and 7 are implemented. Storage destination choices stay hidden when there is no real choice; remembered Library destinations are user-scoped and stale connector IDs fall back safely. One reaction per user accepts a complete valid Unicode grapheme, including tested ZWJ and skin-tone sequences, and the UI exposes the mobile emoji-keyboard path. PWA/browser and Android launch colours now match the fixed light navy/sky theme, key semantic colour pairs have automated WCAG contrast checks, and the app has no remote font dependency.

Media completion Slice 8 remains in progress. Automated coverage includes 2048 viewer delivery, PhotoSwipe launch, conditional/stale storage behavior, complex emoji, dark/PWA metadata and legacy Album filtering. Physical iOS/Android acceptance is assigned to the operator; real gesture arbitration, EXIF fixtures, responsive-source delivery, batch-priority coverage and live-provider qualification remain open. No hosted migration or production deployment was performed for this work.

Verified-guest album and folder contributions are implemented for hosted invitations. External account and email-only guest folder access is limited to View or Contribute; Manage is reserved for same-household accounts. Self-hosted outbound guest-email delivery, provider-aware cache administration/rebuild, remaining concurrency/entitlement acceptance, current-schema deployment/recovery acceptance, independent security review and release-candidate gates remain open. Physical-device testing belongs to the operator using [V1_DEVICE_CHECKLIST.md](V1_DEVICE_CHECKLIST.md). See [V1_PLAN.md](V1_PLAN.md) for scope and acceptance evidence.

## Historical v0.3 release snapshot

The sections below describe the September 9 release and should not be used as the current V1 delivery checklist.

## Recovered agreed direction

Open-source self-hosted SvelteKit PWA, SQLite metadata, local disk default, optional B2/S3-compatible storage. ADMIN/MEMBER accounts with first account administrator, no public signup, private member spaces, and administrator management. Instance-level connectors in OSS; user-level cloud-edition connectors remain future work. Asynchronous disposable 420px/768px WebP previews for images, video posters and PDF first pages, with legacy 320px previews readable. HTTP-range video playback with signed direct object-storage URLs where applicable; no transcoding or HLS initially.

The prior v0.2 state file incorrectly deferred multi-user accounts and omitted agreed thumbnails. This release corrects that scope.

## Implemented

v0.1: setup/authentication, folders, uploads with progress/cancel/retry, downloads, rename/move/delete, filename search, usage, expiring file shares, PWA assets and Docker packaging.

v0.2: B2/AWS/generic provider cards, credential checks, existing-bucket selection/manual fallback, encrypted credentials, cloud transfers with multipart support, exact provider version IDs, rotation and durable cleanup.

v0.3: administrator user creation, temporary passwords and forced replacement, role/disable/reset controls, private spaces, connector assignments, async media jobs and bounded disposable cache, protected thumbnail routes, video ranges and private signed playback. SQLite migration preserves the prior owner as administrator.

## Historical remaining work

Real-provider, Docker, browser/mobile smoke tests; resumable uploads; pagination; folder sharing; bucket creation/import; optional offline file caching; AWS delegated credentials; cloud edition; automatic backup and SFTPGo integration. These are not represented as completed features.

Run `bun install --frozen-lockfile`, `bun run check`, `bun run build`, and `bun test`. Preserve the full data directory and encryption key during upgrades; keep one API process per data directory. See README and MEDIA_AND_USERS for operational limits.

### Sharing UI recovery and recipient clarity

- Album role and download edits preserve account and guest expiry. Only an explicit duration change renews account access.
- Folder External sharing resets unsupported Manage access to View and submits the displayed role. Hosted folder sharing can invite an email guest with View or Contribute, a verification-based duration, and a separate download setting.
- Album quick-link creation and replacement refresh access even if copying fails. The current address stays available for manual copying and clipboard retries; replacing a link explicitly warns that the previous address stops working.
- Household recipient chips include usernames to distinguish duplicate display names. External file and folder recipient radios stay compact on desktop and mobile, and album sharing names the selected album.

### Device backup controls and Instant Backup — 2026-10-20 (local, not deployed)

Device backup exposes confirmed queue clearing beside transfers, separates the
automatic switch from Photos/Videos/Documents checkboxes, and places album import
outside More backup options. Instant Backup reuses What/Where/Organize/Review
without enabling automatic backup; its saved setup exposes Choose files and
confirmed per-folder uploads. Document backup scans only explicitly granted
Android document folders. Native validates folder revisions and current device
ownership, reuses matching uploads and preserves streamed completion. Manual
uploads disclose mobile-data use; automatic Wi-Fi conditions remain unchanged.
See ANDROID_NATIVE_CONTRACTS.md for new additive native capabilities, commands,
preference persistence and provider-metadata limitations. Local verification and
physical-phone qualification are tracked in this task's private factory evidence.

The device-backup transfer list also displays original filenames from native
job summaries, with a generic media/file label only when a name is unavailable.
Progress, retry and cancel labels identify the same file.

### Reviewed phone cleanup (local implementation, 2026-10-20)

Android 11+ exposes a navbar cleanup hint, a shared review page and local native
reminders. Users choose years/months (two years by default), review eligible
photos/videos, deselect files or monthly groups, then approve batches in Android
before files move to the phone recycle bin. Unknown dates, recent edits and
unavailable/incomplete backups stay. Each batch rechecks own-account backup
availability, source revision, native session and saved age rule. Backed-up
originals stay independent. Eligible size is distinct from recovered storage.
Reminders invite review, respect dismissal/weekly limits and can be disabled or
snoozed. No background or permanent phone deletion is introduced. This describes
local source implementation; physical-device notification/trash/restore testing
and deployment are separate qualification steps.

### Shared backup workspace — 2026-10-21 (local, not deployed)

Device backup consolidates native Backup and On this phone tabs, with URL-backed
phone navigation and legacy device-Library redirects. Local browsing reuses
Library media cards/selection/menus and accessible small upload-status icons;
manual picker, folder and album imports live on the phone tab. Automatic
settings, cleanup and transfer controls stay under Backup. Device backup and
header Transfers share summaries, progress and native file rows.

Folder rows and both Instant/Automatic setup/edit flows expose current-revision,
destination-scoped historical completed receipt counts. Unknown counts remain
unavailable, including older bridges; cleanup still independently checks remote
availability, account/session ownership, revision and Android consent. No API,
Room, SQLite or D1 schema change. Verification and remaining qualification are
recorded in `factory/evidence/backup-shared-ui-1020c/assertions.md`; browser bridge
fixtures do not establish physical Android qualification. No publish is claimed.

### Phone gallery responsiveness and actions — 2026-10-21 (local, not deployed)

On this phone renders local cards before remote receipt verification completes,
shares Library's grid/selection/menu styling, and offers a working upload-review
button. Whole-folder Instant Backup has an explicit disclosure. The old Find
backup action is labelled Check for existing copy and only appears when a file
has no confirmed backup; it remains a content-verified recovery path.
Thumbnails use bounded concurrent loading and an ephemeral revision/size cache;
the Android bridge supports density-sized JPEGs and indexed, permission/revision
checked lookups. Cleanup uses the same thumbnail scheduler without changing its
safety checks. Evidence and qualification limits are recorded locally under
`factory/evidence/phone-media-1021d/`. Native benefits require a new app build;
physical-phone performance/quality has not been qualified by browser fixtures.

Hosted Admin keeps Configuration at the existing /config address. Its Analytics
section reads seven-day aggregate visitor IDs and pageviews from the openBacky
US PostHog project (693393). To connect it, provision POSTHOG_QUERY_API_KEY
as a Worker secret using a PostHog personal key limited to that project and
Query Read. Only the browser account selected by SUPERADMIN_EMAIL can request
the report. Missing credentials show a setup state; collection works independently.
The report compares successive rolling seven-day windows, excluding the
superadmin's identified events. It includes the five leading marketing sources
(by pageviews), distinct app-link clickers, signup-to-backup activation, weekly
repeat backup accounts, and reported failed files/affected accounts. Browser
retry successes count completed files after a manual retry or a retried upload
chunk. Historical periods without retry-capable reports display a dash.
A failed report logs `admin_analytics_failed` with PostHog's HTTP status, error
type/code or the error class (for example `TimeoutError`), never the key or
response text.
Since 2026-12-04 (local, not deployed) the report covers 7 or 28 days
(`?days=7|28`, anything else returns 400). It shows one funnel from visitor to
first backup, with step conversion and change against the prior period. Changes
are absolute amounts until the prior value reaches 20, points for rates, and gold
when worse. "Backed up again" compares the period with the equally long period before it.
The tab merges up to eight marketing sources across both periods, with names merged
after the length cap. One PostHog query covering both periods counts pricing views,
Android and self-host clicks, storage connections, albums, shares, finished onboarding,
active identified app accounts and app `$exception` reports. That makes six queries
in two rounds of three. The click-to-signup step shows no conversion, because clicks
include anonymous visitors and signups count only opted-in people. Separately, and with
or without a PostHog key, `cloudflare/admin-activity.ts` counts from D1 new households
(by `households.created`), how many had an account upload its own file within seven days
of creation (guest and other accounts' contributions excluded), accounts added to existing
households, and new households per rolling week for 12 weeks. First-backup changes have no
good/bad tone, because recent households can still back up. A D1 failure is logged as
`admin_activity_failed` and shown in place of those counts. These superadmin-only aggregates
include every account and do not depend on analytics consent. The period switch is disabled
while a report loads, and a failed switch keeps the range on screen.

Hosted Admin’s Storage tab (`GET /api/admin/storage`, `cloudflare/admin-storage.ts`)
shows managed usage, BYO usage and file counts for the 500 accounts using the most
storage. The totals cover all hosted accounts and include files in Trash. The
location counts show where accounts actually store files, independent of their
available allowance. The managed total includes a 30-day B2 storage cost estimate.
The BYO breakdown groups configured connections, accounts with files, file counts
and bytes by provider. Horizontal bars show each provider’s share of total BYO
bytes, with usage and percentage labels. Each account counts once per provider
it uses. A connected provider with no files shows zero usage. The report exposes aggregate connector
metrics and basic account identity to the hosted superadmin. Self-hosted
administrators can see per-member usage on their Users page.
Since 2026-12-04 (local, not deployed) the tab lists accounts as ranked rows that
stay readable on a phone, with search, location and Disabled filter chips, sorting
and a CSV export that neutralises spreadsheet formulas (web only). Each row adds
bytes in Trash, the last upload and the household's plan, enforced managed usage
and limit, from the same `entitlements()`, `managedHouseholdUsage` and recovery
check as that household's Storage page; the report resolves at most 50 households,
largest accounts first. The summary adds Trash, file-type bytes and plan counts. The
5-minute cron records one row of totals per UTC day in `admin_storage_snapshots`
(D1 migration `0063_admin_storage_snapshots.sql`, kept 400 days, not backfilled), and
the tab draws the last 90 days of managed storage after 7 days and a 90-day B2
cost projection after 14. The migration has not been applied remotely.
Activation is attributed to the signup week and can mature for seven days.
Background Android work is included when the existing opted-in status observer
reports it; fully offline/background activity can be missed.

### Photos Jump to a date knows every year — 2026-11-28 (local, not deployed)

Photos' Jump to a date no longer limits its year chips to the loaded pages.
`GET /api/library-feed/months` counts feed items per local calendar month under
the active date sort, reusing the feed's own visibility rules (owners, shares,
expiry, deleted ancestors, kept-out folders, household tenancy) and filters in
both runtimes. The sheet then lists only years that hold items plus the current
year. The Photos picker follows the active sort for its scroll label, available
months and day or month destination. Date taken uses camera wall time for photos
and local capture time for videos, with the upload time as a fallback. Date added
uses the local upload time. The server uses the viewer's time zone at the month
boundary. The sheet disables empty indexed months and can still search unloaded
device items. Counts are reused for two minutes per account and listing and
refreshed when an upload lands.

Date jumps load 200-item pages, and a jump farther than two screens moves to one
screen short of the target before springing. A tile's first thumbnail load is
cancelled when it scrolls out of range and restarts on return, so a scrub or a
long jump no longer queues the previews it passed. Albums and the album picker
share the faster scrolling but still build their year chips from loaded pages.
