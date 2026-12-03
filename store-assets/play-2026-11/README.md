# November 2026 Play screenshots — harbour teal and apricot

Prepared on 27 November 2026 for Phase 10a of the UI upgrade
(`docs/UI_UPGRADE_PLAN.md`). Not uploaded to Play Console. Upload, labels and
review submission are for the operator.

**Superseded** by `../play-2026-11-harbour/` (final harbour UI, 0.4.19). Kept as a
record of the mid-upgrade set.

| Upload file | Size | Shows |
| --- | --- | --- |
| `01-photos.png` | 1080 × 1920 | Photos: thumbnail rule, Favourites and Recently added chips, Backup tab |
| `02-viewer.png` | 1080 × 1920 | The photo viewer with its action bar |
| `03-albums-sharing.png` | 1080 × 1920 | An album page, and the selection share sheet with New shared album first |
| `04-files.png` | 1080 × 1920 | Files, All files, with two pinned folders above Folders |
| `05-backup.png` | 1080 × 1920 | Backup while uploading: confirmed counts, route and steps |

`screenshots-preview.png` is a contact sheet, not an upload file. The five
uploads are opaque RGB PNGs well under Play's 8 MB limit. Size, count and layout
follow `play-2026-10/` (five phone screenshots). The live listing currently uses
the six images in `play-2026-10-daylight/`; replacing them with these five is the
operator's choice. The October feature graphic, app icon and listing copy are
not replaced here.

## Design

Harbour tokens from `DESIGN.md`: shell `#0D5A55` with an arched edge, page
`#F2F6F5`, secondary text `#C8E6E1`, apricot `#FFB164` used only as a mark. Type
is the app's self-hosted Archivo; the frames render in Chromium so no other font
is substituted. The wordmark is spelled **openBacky**, as on the website, with
the approved whale (`static/icons/brand/whale-512.png`) shown white. Headlines
for Photos, the viewer and albums reuse the October set's lines; Files and
Backup have new lines for the user to review.

## Provenance

Every phone image is a capture of the real app compiled into the static preview
(`bun run preview:build`) with its fictional sample data, at 390 CSS pixels wide,
DPR 3, `?controls=hide&phone=1` (the simulated Android shell, so the Backup tab
shows) and reduced motion. Backup uses the preview's `backup=uploading` state.
The only photos are the two marketing samples the preview already ships
(`marketing-site/assets/family-beach.jpg` and `family-moment.jpg`, Unsplash,
credited on the website); there is no customer media and no CC BY-SA prototype
material. Nothing is painted over the captures. Pinning two folders and selecting
three photos are done through the app's own controls inside the preview.

## Reproduce

From the worktree root:

```sh
bun install --frozen-lockfile
bun run preview:build
bun store-assets/play-2026-11/capture.mjs
bun store-assets/play-2026-11/render.mjs
```

`capture.mjs` fails on any page error or if the header reports a transfer
problem. `render.mjs` writes its frame pages to a temporary folder and fails if
Archivo does not load. Playwright Chromium must already be installed.
