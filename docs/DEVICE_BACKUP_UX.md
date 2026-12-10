# Device backup setup

Approved product scope, 2026-09-25. This extends the original Android plan's
deferred folder rules and automatic album grouping.

- Automatic backup and occasional one-time photo imports remain independent.
- Setup is a four-step flow: what to back up, where to save, how to organize,
  then review and enable. Each step uses brief labels and a focused heading;
  the header and actions stay fixed around one scrolling area. Android access
  is checked for each selected media type; partial access is labelled honestly.
- Default to all accessible local folders, photos and videos, preserved folder
  structure, and, when selecting a storage root, a device subfolder prefilled
  with the user's name plus "'s phone". Selecting an existing destination folder
  uses it directly, including when reconnecting, without another name field
  or device subfolder. Folder organization and device-folder creation are
  independent choices. Matching OpenBacky albums are an independent choice.
- Default to new media only and an unmetered connection. Including existing
  media is an explicit choice in the first step or later from settings. Counts
  describe existing items available, rather than promising they will be uploaded.
- The organization step validates the phone folder name inline and previews the
  full destination path and selected phone folders. Review summarizes sources,
  organization and connection rules, with Edit actions returning to review.
- Enabling backup enrolls this device when needed. Saving setup changes must
  not enroll twice or silently change already queued jobs' destinations.
  Removing a source folder stops its pending automatic uploads; files already
  backed up remain in the library. One-time imports are unaffected.
- A one-time import uses the system photo picker and works after setup or with
  automatic backup off. It returns selected files, not a subscription to the
  source album; no curated album list or ongoing provider access is invented.
- Folder and album creation is additive and restricted to the account's own
  destination. Album membership references confirmed files without copying
  bytes. Phone deletion, permission loss, moves and renames do not delete or
  rewrite confirmed OpenBacky originals. Existing OpenBacky names are preserved.
- Source folders use volume and path/bucket identity, never a display label
  alone. Paths are organizational metadata; native reads still use content URIs.
- Normal use shows status, edit setup, pause/resume, and import. Diagnostics,
  cancellation, reconnection and individual constraints live in details.

The existing app palette and system type remain. Use one left-aligned setup
surface, a small step indicator, selectable folder
rows and a destination preview. Copy is limited to labels, outcomes and guidance.

## Phone albums replace On this phone — 2026-12-04 (local)

Device backup is Auto Backup only; the On this phone tab is retired. Its parts moved:

- Phone folders are phone albums on Albums (Android app only): an On this phone
  row with item and backed-up counts, and a page per album at
  `/albums/phone?folder=<native key>` with Back up album, Saved to, Keep backing up
  new photos (Auto Backup `sourceFolders`) and the photo grid held to that folder.
- Back up album uploads the album's photos and videos once. Its confirmation asks
  each time whether to also add them to a matching openBacky album; files already
  backed up are not added. Whole document folders are no longer a one-time upload;
  Auto Backup still covers document folders and Files Add picks single files.
- Not uploaded and browsing everything are Photos' Show filters. Pick photos and
  videos is Photos Add (system photo picker); Pick files is Files Add.
- The one-time upload setup starts at Where to save, because an album always
  uploads its photos and videos.
- `/device-backup?tab=phone` (with any `task`) and `/library?storage=device`
  open `/albums`.

The sections below describe the retired tab as it was.

## On this phone landing — 2026-11-14 (local)

On this phone no longer opens with a three-way chooser. The tab is one landing:
a summary of photos and videos not yet uploaded with Review and Browse buttons
(both open the phone gallery, Review pre-filtered to Not uploaded), a "Send
something once" group (Pick photos and videos for the system photo picker, Pick
files, and the saved destination with Change), and an always-visible Phone
folders list. The upload setup opens only when asked; closing it returns focus
to the control that opened it. `task=upload` links open the landing.

The summary count appears only when account-wide background matching has
finished, because per-destination counts would overstate what is missing. Its
wording says "uploaded", matching the folder rows: the numbers are local
receipts, not fresh remote verification.

## Shared backup workspace — 2026-10-21 (local)

Native Device backup has URL-backed Backup and On this phone tabs, using the same
shared segmented track, selected fill, icons and focus styling as Library. Backup owns
Automatic settings, transfer status, queue controls and Free up phone space.
On this phone owns Choose files, whole-folder Instant Backup, Import from an
album, and local browsing. Library's storage picker lists stored locations only;
legacy `/library?storage=device` links open `/device-backup?tab=phone`; browsers show Android app guidance.

Instant folder rows and both setup/edit flows show uploaded and remaining counts
for the selected media types and destination. These are historical completed
local receipts for the current source revision, not fresh remote verification
or permission to remove originals. Missing capabilities, failed queries and
successful older responses without counts show unavailable; pending requests
show checking. Remote availability and revision checks still gate cleanup.

The local gallery reuses Library media cards, selection and responsive action
menus. Preview, upload, Check for existing copy, details and Android-confirmed trash remain
native-specific. Small labelled status icons replace upload-status whales.
Device backup and header Transfers share summaries, progress and file rows,
retaining destination, filenames, confirmed progress, retry and cancel actions.
The Daylight Archive palette, Source Sans 3, Archive Fold and Harbour Fold Backy
identity remain unchanged. Browser bridge captures do not qualify Android system
permissions, background work or physical-device presentation.

### Local gallery responsiveness and controls — 2026-10-21 (local)

Whole-folder upload has a bordered disclosure row with a folder icon and a
chevron that turns when expanded. Local cards share Library's grid, circular
selection faces and bottom-right action menus. An upper-right upload button
opens upload review for unconfirmed or failed files; uploaded/checking/unavailable
icons describe status. Selection mode hides the status/action overlay and menu.
“Check for existing copy…” is a recovery search for files without a confirmed
receipt, including uploads made before reinstalling. Its presence does not mean
that a remote copy exists. It is omitted for verified, checking or active uploads;
only an explicit full-content comparison can recover a completed receipt.

Local metadata and thumbnail requests render before own-account remote backup
checks finish. Pending receipts show Checking backup, never Uploaded; fresh
remote availability and revision/session checks still gate upload and cleanup.
Folder discovery runs alongside gallery loading. Thumbnails load near the
viewport, with four bridge requests at most and a per-gallery, revision/size-keyed
cache bounded to 64 entries and 8 MiB of encoded characters. The cache is cleared
when the view closes. Pixel requests follow tile width and screen density, bounded
to 256–1024 pixels; the updated Android bridge uses JPEG quality 88 and indexed
MediaStore ID lookups rather than rescanning the entire catalog per thumbnail.
Older bridges ignore the optional size field and keep their prior image quality.
These source changes need a new Android build for native lookup/quality benefits;
browser fixtures do not establish performance or image quality on a real phone.
