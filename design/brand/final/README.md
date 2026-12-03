# openBacky asset pack

Approved on 2026-10-16: **openBacky** spelling; Harbour Fold Backy with gentle
smile and small expressive almond eye; Daylight Archive colours. Prepared assets
are separate from the current application. Nothing has been deployed or installed.

## Files

| Directory | Contents |
|---|---|
| `marks/` | Standalone Backy in teal, graphite and white; SVG + transparent PNG |
| `logos/` | Horizontal, stacked and wordmark-only SVG/PNG; primary, reversed and monochrome treatments |
| `icons/` | Square SVG master; RGB PNGs from 16 to 1024px; maskable icons, Apple touch icon, multiresolution favicon; adaptive layer sources |
| `android/res/` | Vector foreground/monochrome, teal background colour, API26/API33 adaptive resources, five legacy raster densities |
| `ios/AppIcon.appiconset/` | Default legacy iPhone/iPad/marketing catalog with RGB PNGs and Contents.json |
| `fonts/` | Official Source Sans 3 Semibold font and its redistribution license |
| `source/` | Editable vector path data and reproducible export script |

`PREVIEW.png` shows the identity, reversed logo, icon masks and actual small-size
studies. Rounded/circular masks in that sheet are previews only; square masters
have full-bleed backgrounds and no baked-in corners.

## Usage

- Prefer `logos/openbacky-horizontal-primary.svg` on white or warm paper.
- Use `logos/openbacky-horizontal-reversed.svg` on teal or sufficiently dark surfaces.
- The white variants are transparent white artwork; preview them on a dark surface.
- Logos have outlined text from **Source Sans 3 Semibold (600)**. They do not rely
  on font loading, embedded raster images or external resources. Keep the bundled
  font license when redistributing the source pack.
- Use the SVG master for arbitrary dimensions; PNG logos are high-resolution exports.
- Leave clear space of at least the whale's eye-to-mouth distance around a logo.
  At favicon sizes the silhouette matters more than the eye; use the supplied
  full icon, not a wordmark compressed into a square. Do not distort proportions.
- Web mappings: 192/512px icons, maskable-192/512, apple-touch-icon.png and favicon.ico.
- Android resources use conventional launcher names; merge resources into the
  existing project rather than overwriting unrelated resources or manifests.
- The iOS catalog is a default flat raster set. Newer layered/Icon Composer,
  dark and tinted treatments require platform configuration and verification;
  these are not certified by a raster export. Separate foreground/background
  sources can be derived from the SVG master during integration.

## Rebuild

Install `fonttools` and `Pillow` into your preferred Python environment and make
`rsvg-convert` available, then run `python3 source/build.py` from this directory.
Committed `source/backy-path.json` is the vector master: rebuilding does not
retrace the concept board. An initial retrace additionally requires OpenCV/numpy
and the approved concept board one directory above this pack. The approved raster
is flattened to the selected solid colours; generated texture is not part of the mark.

Checks cover SVG/XML parsing, independent outlines, raster dimensions/alpha,
font identity/weight, catalog references, and foreground safe areas. They do not
establish real-device launcher caching, native compilation, store acceptance or
trademark clearance. Integrate and verify those separately.

Platform references consulted: [Android adaptive icon guidance](https://developer.android.com/codelabs/basic-android-kotlin-compose-training-change-app-icon),
[Apple app icon guidance](https://developer.apple.com/design/human-interface-guidelines/app-icons/).
Font source: [Adobe Source Sans](https://github.com/adobe-fonts/source-sans).
