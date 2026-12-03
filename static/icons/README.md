# openBacky brand exports

The approved Harbour Fold Backy contour and outlined Source Sans 3 Semibold
wordmark live in `design/brand/final`. Rebuild runtime exports with
`bun scripts/build-brand-assets.ts` (Bun, Sharp and ImageMagick required).

`brand/` supplies transparent teal marks, horizontal lockups and social card.
`web/` supplies favicon, ordinary/maskable PWA icons and Apple touch icon.
`android/` includes adaptive foregrounds, monochrome/notification silhouettes,
launcher and splash resources; these are also exported into the Android app.
`ios/` is a supplied asset catalog, not an implemented iOS application.
Light/dark-named files are asset variants; the application theme is fixed light.

The opaque icon background is the harbour shell #0D5A55 (the masters in `design/brand/final` keep the older teal #116A63; the generator recolours it). UI/splash background is warm paper
#F7F5F0. The square artwork lets each platform apply its own mask. Adaptive
artwork stays in the central safe region. Notification artwork uses a white
silhouette. Transfer status uses the same approved mark and accessible text,
with a small CSS breath during activity and static reduced-motion presentation.
Legacy raster masters and Rive expressions have been retired.
