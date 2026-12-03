# October 2026 Play rebrand assets

Prepared on 7 October 2026 in `agent/play-rebrand-1007a` from source commit
`3eb2c31c2207fbeda432b257d747725c822fe1e9`. At preparation, main and staging
both pointed to this commit. App behavior is unchanged.

| Upload file | Size | Status |
| --- | --- | --- |
| `app-icon.png` | 512 × 512 | Identical to the icon saved in Console; pending review |
| `feature-graphic.png` | 1024 × 500 | Uploaded and saved; ready to send for review |
| `01-library.png` | 1080 × 1920 | Uploaded and saved; ready to send for review |
| `02-own-storage.png` | 1080 × 1920 | Uploaded and saved; ready to send for review |
| `03-albums.png` | 1080 × 1920 | Uploaded and saved; ready to send for review |
| `04-viewer.png` | 1080 × 1920 | Uploaded and saved; ready to send for review |
| `05-sharing.png` | 1080 × 1920 | Uploaded and saved; ready to send for review |

`listing-preview.png` and `screenshots-preview.png` are contact sheets, not
upload files. All upload exports are opaque PNGs and fit Console's size limits.
The old September artwork is retained unchanged.

## Design and provenance

Navy `#00132F`, sky `#6E8CFF`, gold `#EFB94D`, warm white `#FFF8EC`, muted
`#A9B3CC`. The approved Wave mark is reused without alteration in the screenshot
headers. Wordmark casing is OpenBacky with gold Backy.

The feature graphic was generated using built-in ImageGen with the approved
Wave mark as a reference. Its original output and exact prompt are retained in
`source/`. The final image is normalized to Play's required dimensions.

The five screenshot compositions extend the repository's editable SVG/Sharp
asset workflow. Their UI pixels are fresh captures of the current built Svelte
app with local fixture data; they are not AI-rendered app interfaces. The
hosted auth UI flag enables the actual hosted presentation, including B2-only
storage availability. Storage crops the real B2 card; sharing crops the real
access dialog. No CSS changes or fake product controls were injected.

Sample images reuse the four existing September demo images and the two
marketing photos. Marketing photos retain their existing attribution:
Natalya Zaritskaya (`SIOdjcYotms`) and Xavier Mouton Photographie (`ry_sD0P1ZL0`)
on Unsplash. No private library was accessed. Sample names are fictional.

All seven listing visuals were labeled as created or edited with AI in Console
because the approved logo and some sample artwork are AI-generated. On 7 October
2026 the feature graphic and five screenshots replaced the old listing artwork.
The final screenshot order is Library, Storage, Albums, Viewer, Sharing. Console
confirmed "Change saved. Send for review in Publishing overview." No Google review
submission or rollout was performed.

## Reproduce

From this worktree root:

```sh
bun install --frozen-lockfile
bun run build
bun store-assets/play-2026-10/capture.mjs
bun store-assets/play-2026-10/render.mjs
```

Capture owns an ephemeral API on `PORT=0` and a temporary data directory, and
removes only that fixture after completion. It never uses the primary data
directory or a live provider. Playwright Chromium must already be installed.

Verification includes zero browser page errors, Library width within its
viewport, six loaded sample thumbnails, a usable original photo viewer,
four album items, the actual sharing controls, an enabled B2 button and disabled
other hosted providers. Visual QA checked the complete B2 and sharing buttons,
wordmark, typography and compositions. Project check and build passed.

Private verification is retained under `factory/evidence/play-rebrand-1007a/`.
