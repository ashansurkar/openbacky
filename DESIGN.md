---
name: openBacky — Harbour teal and apricot
description: A dependable personal archive in harbour teal with apricot marks, Archivo type and soft rounded shapes.
colors:
  shell: "#0d5a55"
  on-shell: "#ffffff"
  shell-muted: "#c8e6e1"
  shell-accent: "#ffb164"
  accent: "#0c6660"
  on-accent: "#ffffff"
  signal: "#ffb164"
  on-signal: "#2a1500"
  bg: "#f2f6f5"
  surface: "#ffffff"
  tint: "#dbefeb"
  ink: "#10272a"
  muted: "#4e6366"
  line: "#dce5e3"
  danger: "#b4232c"
  control-outline: "#74878a"
  gold: "#8a4a00"
  gold-wash: "#ffeedd"
  coral-wash: "#fbeaeb"
  overlay: "rgb(16 39 42 / .4)"
typography:
  headline:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-.025em"
  title:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.375rem"
  album-name:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontWeight: 600
  album-name-mobile:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    lineHeight: 1.45
  label:
    fontFamily: "Archivo, ui-sans-serif, system-ui, sans-serif"
    fontSize: ".9375rem"
rounded:
  tile: "6px"
  checkbox: "7px"
  field: "14px"
  well: "14px"
  menu: "16px"
  card: "24px"
  dialog: "28px"
  sheet: "36px"
  pill: "999px"
spacing:
  checkbox-gap: "12px"
  mobile-gutter: "16px"
  section: "24px"
  desktop-gutter: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    rounded: "{rounded.pill}"
    padding: "11px 18px"
  button-primary-hover:
    backgroundColor: "{colors.shell}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "11px 18px"
  checkbox:
    size: "24px"
    rounded: "{rounded.checkbox}"
  checkbox-selected:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
  option-selected:
    backgroundColor: "{colors.tint}"
  navigation-selected:
    backgroundColor: "{colors.tint}"
    textColor: "{colors.accent}"
  authentication-entry:
    backgroundColor: "transparent"
    width: "min(376px,100%)"
    padding: "0"
  storage-meter:
    height: "6px"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    height: "46px"
---

# Design System: openBacky

> **Being replaced in phases.** On 2026-11-26 the user approved the harbour
> teal and apricot direction in `docs/UI_UPGRADE_PLAN.md`. Phase 2 has
> replaced the tokens above and the Colors, Typography and Shapes sections
> below. The other sections still describe the Daylight-era layout and
> components until their phases rewrite them; where they mention the paper
> texture, Source Sans 3, Lora or folded corners, those are gone.

## Overview

**Creative North Star: "Harbour"**

Calm harbour teal, a little apricot and soft, rounded shapes give personal
files, phone backups and family sharing equal consideration. The harbour teal
and apricot theme (light only), Archivo and Harbour Fold Backy are user-approved
choices (`docs/UI_UPGRADE_PLAN.md`, 2026-11-26). This record describes their
local implementation across the shared Svelte application and marketing site,
rather than a pending concept.

The application stays quiet and operational: arched page headers, rounded cards
and sheets and a round 60px main action (a true circle, user decision
2026-11-27; it was a soft blob; 52px on compact phones since 2026-11-29). Since Phase 10a the marketing site uses
the same tokens, Archivo and arched header; its Photos, Files and Sharing
samples mirror the app and hosted signup leads. This is a surface composition
within the same identity, not a layout requirement for the application.

Android shares the web interface and has matching launcher, splash, notification
and system-bar assets. This file describes the visual system as built, last
compared with the code and the rendered static preview on 27 November 2026. It is
not evidence of deployment or native certification; qualification limits are in
`docs/UIUX.md` and `docs/PROJECT_STATE.md`.

**Key Characteristics:**
- Light harbour canvas, white surfaces, deep teal text and actions, mint tint
  for selection and apricot only as a signal mark, never as text on light.
- Locally hosted Archivo and the approved expressive Harbour Fold Backy.
- Rounded cards, sheets and pill controls; no paper texture or folded corners.
- Semantic controls, visible keyboard focus and explicit selected states.

## Colors

Harbour teal carries action and state on a cool, plain background; apricot is
a mark, never a text colour. The frontmatter is the normative palette, defined
in `src/daylight.css`. Older semantic names (`--canvas`, `--surface-raised`,
`--soft`, `--selection`, `--sky-wash`, `--link`, `--blue`, `--copper`,
`--accent-hover`, `--coral`) are aliases of these tokens, so existing rules
keep working while later phases rewrite them.

### Primary
- **Accent:** primary actions, links, selected tabs and navigation, checkbox
  faces and focus outlines. Hover and pressed states use **shell**.
- **Shell / on-shell / shell-muted:** reserved for the arched page headers and
  selection bar the app shell introduces; today they appear on primary-action
  hover and the wide sign-in panel.
- **Tint:** selected chips and tabs, quiet buttons, hover rows and icon wells.
  On phones, the Photos toolbar's Select and View options are neutral surface
  circles until they are on, like the album icon row, so an idle button never
  looks chosen.

### Signal
- **Signal (apricot) / on-signal:** fills and marks only. Today it tints the
  Trash and recovery warning chips; favourite stars (still gold), in-progress
  marks and the scroll handle adopt it from Phase 3. Text on an apricot
  fill uses on-signal. **The Signal Rule:** apricot is never text on bg,
  surface or tint; it fails contrast there (1.6:1 on bg).
- **Gold / gold wash:** warning text and its wash. Gold is a dark amber that
  passes as text; the wash is a pale apricot fill.

### Danger
- **Danger / coral wash:** trash, delete and failed states, with a pale rose
  wash for adverse banners.

### Neutral
- **Bg:** page background and chrome. There is no texture.
- **Surface:** cards, sheets, dialogs, menus and fields. The bottom bar and
  sidebar still sit on bg until the app shell replaces them.
- **Ink / muted:** primary content and secondary explanation.
- **Line / control outline:** separators and card outlines; the control
  outline (3.5:1 on bg) draws field, checkbox and secondary-button boundaries.
- **Overlay:** modal and drawer scrims, an ink-tinted 40% black.

### Contrast (WCAG 2.2, measured)

| Text | Background | Ratio |
|---|---|---|
| ink | bg / surface / tint | 14.3 / 15.6 / 13.1 |
| muted | bg / surface / tint | 5.8 / 6.4 / 5.3 |
| accent | bg / surface / tint | 6.3 / 6.8 / 5.7 |
| danger | bg / surface / tint | 6.0 / 6.5 / 5.5 |
| gold | bg / surface / gold wash | 6.3 / 6.9 / 6.1 |
| on-accent | accent / shell | 6.8 / 8.0 |
| white | danger / ink (toast) | 6.5 / 15.6 |
| shell-muted | shell | 6.1 |
| on-signal | signal | 9.7 |

Non-text: control outline 3.5:1 on bg and 3.8:1 on surface; the accent focus
outline is 6.3:1 on bg and 3.1:1 on the black viewer. `tests/theme.test.ts`
enforces these pairs and the Signal Rule.

### Themes (Phase 11)

People choose one of five themes on You > Appearance > Colour: four light themes
and one dark, **Dark ink and coral** (user decision 2026-12-03: a fifth theme, not
a dark mode; Harbour stays the default). Each theme restates every colour token;
nothing else (type, shape, layout, motion) changes. Harbour is `:root` with no
attribute; the others are `:root[data-theme=cobalt|coral|plum|ink]` in
`src/daylight.css`. Aliases (`--canvas`, `--link`, `--selection` …) follow
automatically. `--shade` colours shadows and photo scrims; it is `ink` in the light
themes and near-black in the dark one, and `--overlay` mixes 40% of it. The dark
theme also restates `--overlay` and `--media-chip` and sets `color-scheme: dark`.
The choice is stored on the
device (`localStorage` key `openbacky.theme`, removed for harbour, kept on
sign-out) and applied before first paint by the inline script in `src/app.html`
(hashed into the self-hosted CSP like SvelteKit's own). `theme-color` follows
each theme's `bg`; all five shells are dark, so Android status bar icons stay
light over the header. The navigation bar, and the status bar on pages without
the header, follow each theme's `pageSurface` in `src/lib/theme.ts`: dark icons on
the light themes, light icons on Dark ink and coral.

| Token | Harbour | Cobalt and marigold | Ink and coral | Plum and tangerine | Dark ink and coral |
|---|---|---|---|---|---|
| shell | `#0d5a55` | `#182f8c` | `#1b2230` | `#4b1e78` | `#161b25` |
| on-shell | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#f3f1ee` |
| shell-muted | `#c8e6e1` | `#d3dcfb` | `#cfd5e0` | `#e2d4f3` | `#b9c0cc` |
| shell-accent | `#ffb164` | `#ffc21a` | `#ff8566` | `#ff7b2e` | `#ff8566` |
| accent | `#0c6660` | `#1f3fb5` | `#b03824` | `#5a2a93` | `#ff8566` |
| accent-hover | shell | shell | `#8c2a1a` | shell |
| on-accent | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#1a0b06` |
| signal | `#ffb164` | `#ffc21a` | `#ff8a6a` | `#ff7b2e` | `#ffb59c` |
| on-signal | `#2a1500` | `#1a1405` | `#2a0d05` | `#1f0e00` | `#2a0d05` |
| bg | `#f2f6f5` | `#f3f5fa` | `#f6f4f1` | `#f7f4fa` | `#0e1016` |
| surface | `#ffffff` | `#ffffff` | `#ffffff` | `#ffffff` | `#171a22` |
| tint | `#dbefeb` | `#e2e8fa` | `#fae6df` | `#efe6f9` | `#2c1f1d` |
| ink | `#10272a` | `#101828` | `#1a1f29` | `#21162e` | `#f1eeea` |
| muted | `#4e6366` | `#535d73` | `#585e6a` | `#625770` | `#a7adb8` |
| line | `#dce5e3` | `#dfe3ec` | `#e5e1db` | `#e6dfee` | `#272b35` |
| danger | `#b4232c` | `#b4232c` | `#a3123a` | `#b4232c` | `#ff5d8f` |
| control | `#74878a` | `#747d90` | `#7c7f86` | `#827890` | `#7a808c` |
| gold | `#8a4a00` | `#8a4a00` | `#8a4a00` | `#8a4a00` | `#f0b85a` |
| gold-wash | `#ffeedd` | `#fff3cc` | `#ffeedd` | `#ffeadb` | `#2b2111` |
| coral-wash | `#fbeaeb` | `#fbeaeb` | `#fbe8ee` | `#fbeaeb` | `#33161f` |
| focus-dark | accent | `#d3dcfb` | accent | `#e2d4f3` | accent |

Changes from the prototype palettes: cobalt's shell is darker (`#182f8c`, was the
same as accent) so primary hover still changes; coral's hover is a deeper coral
(`#8c2a1a`) instead of the near-black shell, and its danger is raspberry
(`#a3123a`) so Delete reads apart from the coral accent; `focus-dark` (the focus
ring over black video) uses the pale shell-muted for cobalt and plum, whose
accents are under 3:1 on black. Control, gold, the washes and danger were not in
the prototype and were chosen per theme.

| Pair | Harbour | Cobalt | Coral | Plum | Dark ink |
|---|---|---|---|---|---|
| ink on bg / surface / tint | 14.3 / 15.6 / 13.0 | 16.3 / 17.7 / 14.5 | 15.0 / 16.5 / 13.7 | 15.8 / 17.2 / 14.2 | 16.4 / 15.0 / 13.7 |
| muted on bg / surface / tint | 5.8 / 6.4 / 5.3 | 6.1 / 6.6 / 5.4 | 5.9 / 6.5 / 5.4 | 6.2 / 6.7 / 5.6 | 8.4 / 7.7 / 7.1 |
| accent on bg / surface / tint | 6.2 / 6.8 / 5.7 | 7.9 / 8.6 / 7.0 | 5.6 / 6.1 / 5.1 | 8.8 / 9.6 / 7.9 | 8.0 / 7.3 / 6.7 |
| danger on bg / surface / tint | 6.0 / 6.5 / 5.5 | 6.0 / 6.5 / 5.3 | 7.1 / 7.8 / 6.5 | 6.0 / 6.5 / 5.4 | 6.5 / 6.0 / 5.5 |
| gold on bg / surface / gold wash | 6.3 / 6.9 / 6.1 | 6.3 / 6.9 / 6.2 | 6.3 / 6.9 / 6.1 | 6.3 / 6.9 / 5.9 | 10.6 / 9.7 / 8.8 |
| on-accent on accent / shell / hover | 6.8 / 8.0 / 8.0 | 8.6 / 11.5 / 11.5 | 6.1 / 15.9 / 8.5 | 9.6 / 12.0 / 12.0 | 8.0 / n/a / 10.0 |
| shell-muted on shell | 6.1 | 8.4 | 10.8 | 8.5 | 9.4 |
| on-signal on signal | 9.7 | 11.3 | 7.9 | 7.2 | 10.7 |
| danger on coral wash | 5.6 | 5.6 | 6.6 | 5.6 | 5.7 |
| control on bg / surface (3:1) | 3.5 / 3.8 | 3.8 / 4.1 | 3.7 / 4.0 | 3.8 / 4.2 | 4.8 / 4.4 |
| focus-dark on black video (3:1) | 3.1 | 15.4 | 3.4 | 14.9 | 8.8 |
| signal on shell (3:1) / on bg (must stay <4.5) | 4.5 / 1.6 | 7.1 / 1.5 | 6.9 / 2.1 | 4.6 / 2.4 | 10.1 / 11.2 (dark page: rule n/a) |

On the dark theme, on-accent is near-black (bright coral fails with white), so its
checkbox tick is drawn dark; it never sits on the shell, and the Signal Rule's
contrast cap only applies to light pages (signal is still never text).
`tests/theme.test.ts` checks every theme for these pairs, the Signal Rule and
complete token coverage, and that the picker, the pre-paint script and the
stylesheet agree. On-accent stays white in every theme because the checkbox
tick is a white SVG data URI.

**Backy and the wordmark (user decisions 2026-12-03).** The whale always takes the
colour of the "openBacky" text beside it, and the wordmark's B is coral. On dark
surfaces that is **ink Backy** (`#f1eeea`, `scripts/build-ink-backy.ts` →
`design/brand/ink/` and `static/icons/brand/whale-ink-*.png`): every logo and icon
on dark uses it on the Dark ink shell `#161b25` — the app and launcher icon, the
Android adaptive and splash images (splash background `@color/splash_background`),
the Play Store icon, web/PWA icons and favicons, iOS icons, the email header and
`logo-horizontal-dark.png`, the social card and openbacky.com. In the app, Dark ink
and coral swaps every `img.backy-mark` to ink Backy, and light Ink and coral
(`coral`) swaps it to the same whale in its text colour `#1a1f29`
(`static/icons/brand/whale-ink-dark-*.png`, user decision 2026-12-03), matching
openbacky.com's light pages and their app captures. Harbour, Cobalt and Plum keep
teal Backy. Above 720px the sidebar's brand sits on a shell-coloured cap with the
phone header's arched bottom edge (user decision 2026-12-03), so on desktop Backy
is ink Backy and "openBacky" the shell text colour in every theme, light or dark.

**Stays harbour teal:** the Android window colours before the web view loads, the
web manifest's install colours and the default `theme-color` in `app.html`. (The
harbour sign-in illustration was retired on 2026-12-04; see the sign-in panel below.)

**The State Clarity Rule.** Teal and tint identify action or selection; preserve
labels, icons and semantic state alongside colour.

## Typography

**One family:** Archivo, self-hosted as a variable WOFF2 with weight (100–900)
and width (62–125%) axes, Latin and Latin Extended subsets
(`static/fonts/archivo-latin-standard-normal.woff2` and
`archivo-latin-ext-standard-normal.woff2`, about 90 KB each, loaded by
`unicode-range`), with `font-display: swap` and system sans-serif fallbacks.
The SIL Open Font License is `static/fonts/Archivo-LICENSE.txt`. No remote font
service is used. Source Sans 3 and the album-name Lora are retired; album names
use Archivo semibold. Since Phase 10a the marketing site uses the same Archivo
files and tokens, so the shared analytics banner matches on both.

Phase 2 changed the family only; sizes and weights below are unchanged. The
plan's scale (page titles 30px/700, section headings 18px/650, body 16px,
labels 12–14px/600) lands with the new page headers.

### Compact phone density (user decision 2026-11-29)
At 720px and below, visual sizes come from density tokens in `src/daylight.css`;
tablet and desktop keep their sizes (pixel-identical). One place controls density:

| Token | Desktop / tablet | Phone | Used for |
|---|---|---|---|
| `--type-root` | 100% | 93.75% (15px body) | root text scale; fields stay at least 16px |
| `--type-title` / `--type-title-min` | 1.875rem / 22px | 26px / 19px | arched and album hero titles; the condensed title scales with it (×11/15) |
| `--type-heading` | 1.25rem | 17px | month headings, card and section headings |
| `--type-small` | .875rem | 13px | helper text, chips, sheet choices |
| `--type-tab` | .75rem | 10.5px | bottom-bar and viewer action labels |
| `--hit` | 44px (48px on coarse pointers) | same | touch box of every control |
| `--control-h` / `--control-h-small` | `--hit` | 40px / 34px | painted primary, secondary and segmented pills |
| `--chip-h` | `--hit` | 36px | chips and filter choices |
| `--icon-btn` | `--hit` | 40px | header, album row and viewer icon circles |
| `--bar-h` / `--blob` | 60px / 60px | 54px / 52px | floating bottom bar and Add |
| `--header-pad-top` / `--header-pad-bottom` | 14px / 26px | 8px / 18px | arched header (88px to 74px at rest) |

Only the painted shape shrinks. Hit areas stay at least 44px, and 48px on touch,
measured as the hit area rather than the drawn shape: pills, tabs and icons paint
inside a `--hit` box; chips are drawn at `--chip-h` with an invisible `::before`
reaching out to `--hit` (wrapped chip rows keep a `--hit − --chip-h` row gap so
those reaches never overlap). Text never drops below 10.5px (`max(10.5px,…)`), and
fields stay at 16px so iOS does not zoom on focus. This supersedes the 2026-11-27 confirmations of 44/48px
chips, 20px month headings, 44px public header links and the 48px folder "…" as
*visual* sizes; their touch areas are unchanged.

### Hierarchy
- **Headline:** app page titles use semibold 1.75rem/1.2; on phones the arched
  header title is `--type-title` (26px).
- **Title:** empty-state and modal titles use 1.375rem. Library and Album group
  headings, and Album section titles, use semibold `--type-heading` (1.25rem,
  17px on phones).
- **Body:** application text follows the inherited size with 1.45 line height;
  fields use 1rem.
- **Label:** desktop navigation and tabs commonly use .9375rem;
  mobile bottom-bar labels use `--type-tab` (10.5px on phones). Library All files and Documents
  use 1rem file names and .875rem metadata, preserving user text scaling.
  File lists adapt to the file panel's available width, stacking metadata on
  tablets as well as phones. Filename stems can occupy three lines while the
  extension stays visible; assistive technology receives the complete name.
  At the narrowest text-relative sizes, lists omit the decorative file thumbnail
  to keep words readable. Mobile grids retain two columns when space permits
  and become one column with enlarged text. Video play cues stay visible at rest.
  File selectors use the rounded checkbox face inside 44px desktop and 48px
  coarse-pointer targets.

## Layout

Above 720px, a persistent labeled sidebar reserves 216px and the main shell uses
the remaining width. Application content has a 1680px maximum and 32px
horizontal gutters. Pages keep one short subtitle beside the title from 900px;
below that it stays available to assistive technology only. At 720px and below,
gutters become 16px, bottom navigation stays visible and a Bits Dialog drawer
contains focus and restores it to its trigger when closed. Its width is the
lesser of 320px and viewport minus 48px. Safe-area padding preserves space for
native system UI and bottom navigation. Mobile Library and Album media use three
columns. Media grids keep a 3px gap at every width; tiles are square-cornered on
desktop and use 3px corners on phones. Album lists use two columns with 24px row
and 12px column gaps on mobile; their desktop gaps are 28px by 18px. Albums
opens with a Recently updated strip: one lead album beside smaller ones,
stacking at 720px and below. Storage uses two columns from 1100px. Account uses
a 200px jump list beside its sections from 1024px, and a scrolling row of jump
links below that. Library uses two columns below 340px so its in-thumbnail menu
and favourite touch areas do not overlap. Selection marks sit 6px from the
upper-left corner inside 48px targets. Card container units scale visible
star/menu circles from 22px to 32px, their icons from 13px to 20px, and checkbox
marks from 18px to 24px. Painted controls keep their corner insets while
interactive targets stay 48px; video badges use the same bounded sizing
approach.

The marketing home uses a 1460px maximum wrapper with 8.2vw total outer
allowance. Its archive stage is broader: a 1520px maximum with 4.4vw total
allowance, becoming viewport minus 24px at 560px and below. On desktop the
headline and signup action form adjacent content-sized columns with a 40px gap;
the offer sits beneath them. At 800px the headline spans the row, and at 560px
the heading, action and offer stack. The folder preserves the overlapping
photos/document topology on mobile while Files and Sharing become single-column
panels. Lower editorial sections stack at 560px.

Pricing and legal pages retain the 1240px maximum wrapper with 80px total outer
allowance; that allowance becomes 40px below 800px, then 32px below 360px.
Pricing changes from four to two columns at 1100px, then to one at 560px.
These are implemented responsive rules, not universal mockup dimensions.

## Elevation & Depth

Working surfaces and actions are flat by default, separated by tone and quiet
borders. Dialogs, drawers, menus and toasts use limited functional elevation.

### Shadow Vocabulary
- **Dialog:** `0 20px 70px rgba(34,49,49,.12)`.
- **Menu / toast:** `0 8px 24px rgba(34,49,49,.12)`.
- **Controls panel:** `-12px 0 40px rgba(34,49,49,.12)`.

**The Quiet Surface Rule.** Reserve shadows for overlays; keep media and normal
working panels calm enough that content carries the page. The marketing archive
uses overlap and small rotations for material depth; its live document has a
restrained `0 9px 24px #22313112` shadow, while the folder and photographs remain
flat. This surface-specific document treatment does not extend to app panels.

## Shapes

Soft, rounded shapes replace Archive Fold. There are no chamfers or folded
corners anywhere; the `clip-path` faces are gone. Radius tokens live in
`src/daylight.css` as `--radius-*`:

- **Pill (999px):** primary and secondary buttons, collection actions, chips,
  filter chips, segmented tabs (Library views, album scope), the floating Add
  button and nav counts. Button faces are drawn on pseudo-elements that inherit
  the element's radius, so the focus outline follows the pill.
- **Field (14px):** text fields, selects, search and the magic-link notice.
- **Checkbox (7px):** native checkboxes are a 24px rounded face with a 2px
  control outline on surface; checked and indeterminate fill with accent and a
  white mark. Native checkbox semantics stay; forced-colours mode returns to the
  system checkbox. Bits UI checkboxes and file-row selectors draw the same face
  with pseudo-elements.
- **Icon wells (14px)** and **menus and dropdowns (16px)**.
- **Cards (24px):** Storage and Account cards, file panels, transfer and batch
  panels, overview folders and documents, and auth cards.
- **Dialogs (28px)** and the wide sign-in panel, which is now a plain
  accent-to-shell gradient without the folded illustration.
- **Sheets (36px at the top):** phone bottom sheets, View options and Transfers.
- **Tiles (6px)**: Photos tiles (`MediaCard`). Marks sit on 26px dark blurred
  discs in fixed corners (selection top left, favourite top right, who and
  reactions bottom left, video length bottom right; pending uploads in the
  centre). Selected tiles scale to 0.88 inside a 3px accent ring with 12px
  corners. Hover-only reveals live behind `(hover:hover) and (pointer:fine)`.
- **Files (Phase 5):** folders are 24px cards with a 44×40 tint icon well
  (`14px 18px 14px 14px` corners) in grid view and rows in one 24px rounded list
  otherwise. Media files in the grid carry the tile marks on 24px dark discs
  (favourite top right as an apricot fill, video length bottom right, owner
  bottom left); a file card's More actions sits beside its name. Storage tags
  are tint pills shown only under All storage. Pinned folders lead All files as
  76px horizontal cards.

Arched page headers and the blob action button are not built yet.

## Components

### Buttons

Teal primary actions use white text; hover darkens the surface. Secondary
buttons have an outlined sage interior, changing to raised tone on hover.
App actions use 11px 18px padding and a 44px minimum height; marketing actions
use 11px 20px and 48px. The home Start free action is 64px tall with 27px text
on wide screens, reducing to 52px and 22px on mobile. Coarse pointers increase app
controls to at least 48px. On phones the pill is painted at `--control-h` (40px;
`.small` 34px) inside that 44/48px box, and focus hugs the pill.

Library and Album everyday controls use restrained mint Archive Fold surfaces,
14px labels and 18px icons. Neighbouring controls use 8px gaps, with 12px between
control groups. Targets remain at least 44px on desktop and 48px on coarse pointers.
View options holds sorting, grouping, layout, filtering and Album uploader choices.
Applied filters remain visible as removable chips with a count on the trigger;
the permanent toolbar sort/group summary is retired. Select starts with an
unselected selection symbol and changes to Done while selection mode is active.

On Photos, the applied filters follow the Favourites and Recently added chips in
one row, without a second Favourites chip. On phones that row scrolls sideways
and fades at the edge, under storage, Select and View options; the item count
moves to the View options summary.

Press feedback moves actions down 1px. Background transitions use the 140ms
`--motion-fast` token with the standard easing, only when reduced motion is not
requested. Focus uses a 3px teal outline offset
4px. Disabled actions reduce opacity. Forced colors retains real boundaries.

### Inputs / Fields

Smooth sage surfaces, graphite content and the control-outline border distinguish
editable fields. Preserve native text/select behavior, semantic names and
visible focus. The general minimum is 46px; search query input is 50px.

### Authentication entry

The hosted welcome form normally asks only for email and offers Email me a
sign-in code. Google sign-in follows it when available, and passkey sign-in
appears where the server supports it. Reveal the Google Play review password
only when the recognized review email is entered in sign-in mode; its heading,
introduction, action and help text describe the Play Console credentials rather
than an emailed code. This hosted treatment does not replace runtime-specific
password, initial server setup or native handoff behavior.

After requesting a code, replace the entry heading with Check your email and
remove the entry introduction. Six 56px digit cells with 4px corners decorate one
real input, which keeps paste, the numeric keyboard and one-time-code autofill.
The message stays conditional: delivery depends on whether the address has
access, and it does not confirm an account exists. Keep the status announcement,
Send a new code with its countdown, and Use another email. Help states that the
code expires in 10 minutes and works once. Links already issued before codes
remain redeemable through the existing handoff.

The entry form sits directly on warm paper, with a transparent background,
no border, shadow or enclosing fold, zero inner padding and a 376px maximum
width. Desktop entry starts 76px from the top with 48px beneath the brand.
At 720px and below it uses 58px 28px 32px outer padding and a 40px brand gap.
The heading is 2rem, becoming 1.875rem on mobile; introductory text is 1rem/1.55.
Inputs render about 49px tall and the Archive Fold primary action is at least
48px. From 1100px, sign-in, setup and onboarding sit beside `AuthArt`
(user decision 2026-12-04):
- a panel in the theme's `--shell` with a faint `--shell-accent` glow and drifting tide lines;
- a large, gently bobbing ink Backy;
- openbacky.com's headline "Your photos. Your own cloud.":
  - Archivo 800 at 116% width;
  - the first line rolls through photos, videos and files every 2.6s;
  - the lines rise in on load;
  - "cloud." is in `--shell-accent`.

`--shell-accent` is display-size text on the shell only, with at least 3:1 contrast in every theme. It is:
- coral `#ff8566` in both Ink and coral themes;
- apricot in Harbour;
- yellow in Cobalt;
- orange in Plum.

Reduced motion stops every animation. The panel is hidden from assistive technology
and in forced colours. The entry
mode switch is a full-width text action separated by a quiet top rule.
Preserve native input behavior, visible focus, busy/error feedback and safe areas.


### Checkboxes and selected rows

Native inputs and Bits UI checkbox buttons retain their respective checkbox
semantics, checked/mixed state and keyboard operation. Decoration never owns
state. Native SVG faces and Bits pseudo-element faces remain 24px; Bits controls
expand to 48px on coarse pointers with the visual face inset inside the target.
Media selection and favorite controls likewise use 48px coarse-pointer targets.
Keep the forced-colors fallbacks. Quiet mint selected surfaces supplement the
check, label and semantic state; preserve separate download and independent-copy
permission choices.

Selected media, file previews and album covers use a 2px teal edge flush with
the element, following its existing radius without a gap or inner separator.
Tabs and option controls use a quieter 1px edge. The edge fades in and out
over 160ms without moving content; on media, Library tiles and album covers it
also draws out from the folded top-left corner over 280ms. Reduced motion makes
the change immediate.
Keyboard focus stays separate, and forced colors uses a system highlight border.

Selection actions use a sage toolbar with the control outline and 12px corners,
with a compact mint status row on mobile. The native folded checkbox reflects
the current selection; unchecking it clears selected items while keeping
selection mode open. Clear is labelled consistently, and Library actions pair
icons with text. Larger action sets stay on one horizontal row with scrolling.
Keyboard focus reveals the complete action in the scroll viewport. Removal
actions use the danger colour. Touch targets remain at least 44px, with a brief
reduced-motion-aware toolbar entrance and a selected count that rolls to its new
value.

### Navigation and filters

**Phones (720px and below), Phase 2C app shell.** A floating bottom bar holds
Photos, Albums, Files and Shared, plus Backup when native sync is available,
with visible labels and `aria-current` on the active tab. Since 2026-11-27
(user decision, "G2") it is one frosted-glass pill. Since the 2026-11-27
phone polish the glass is dense: `surface` at 88% with
`backdrop-filter: blur(28px) saturate(1.4)`, an inset highlight and the soft
shadow, so text scrolling under it becomes a soft blur while photos still
tint it; without a backdrop blur it is an opaque surface. The dock carries no
`view-transition-name` (a named ancestor is a backdrop root and left the
glass blurring nothing). Inactive tabs are `muted`. The active tab (user
decision 2026-11-27, replacing the apricot bubble) has its icon and bold
label in `accent`, with a short 18×4px apricot (`signal`) mark above the
icon that springs between tabs with `space-fast` (reduced motion jumps).
Apricot is only the mark, never text; accent, weight and `aria-current`
carry the state. Accent and muted labels keep at least 4.5:1 on the glass
even over black (`tests/shell-bar.test.ts`). The look is set in one block of
custom properties (`--tab-*`, "Active tab" in `src/shell.css`). Search is a 46px icon button at the end of the same
pill, after a thin divider; it still grows into the search dialog. There is
no drawer. Each page has the arched header
(`ArchedHeader`): shell colour with an elliptical bottom edge, a 30px/700
title, the Inbox bell, the avatar that opens **You**, and the upload status
line. It paints under the status bar, and on scroll the arch rises and the
title scales with `transform` only; the empty area lets taps through. As it
condenses, the arch's elliptical curve eases into a flat bar with soft
rounded bottom corners (`--radius-card`) at the same condensed height (user
decision 2026-11-27, "A3"); the shape is a clip path driven by the condense
progress, and reduced motion snaps it. On an
album page with a photo or video cover the cover fills the arch (album
hero): back and the header icons keep the top row on dark backings, and the
title sits large (30px, wrapping to two lines before truncating) at the
cover's bottom-left above the curve, on an ink scrim that is solid up to the
title's top and keeps 4.5:1 over any cover. On scroll the title glides onto a
compact copy in the top row and fades as the copy fades in (reduced motion
snaps). When
nothing is moving the status line shrinks to an icon beside the bell; the
"N unfinished" link then stays on the same row as its dot and count, its full
wording kept in the accessible name. You
lists every non-tab destination with the same gating as the sidebar
(`src/lib/shell-destinations.ts`); its sections get a Back to You button.
The 60px accent circle (`BlobButton`) replaces the old floating Add on Photos
and Files and grows into the shared `Sheet` with the same Upload files and
Create folder actions. Toasts stack above the bar and swipe away. The route
table lives in `src/lib/shell-routes.ts`; the Android home is Photos.

**Wider screens** (Phase 9, `src/lib/shell-layout.ts`): up to 720px is the
phone shell; from 720 to 1024px an 88px rail shows Photos, Files, Albums,
Shared, Inbox and You with labels under the icons; from 1024px a 248px white
sidebar lists Photos and Files under Library, then Albums, Shared and Inbox,
then the other You groups with You's gating (`sidebarSections`; Profile and
Devices sit behind the account button), and ends with a one-line storage
card and the account row with Keyboard shortcuts and sign out. With a mouse,
rows are 40px so an administrator's list fits a 900px window; shorter
windows fade the list at the bottom. Rows are links to their page's address
(`sidebarHref`), so Ctrl or Cmd click and middle click open a new tab while a
plain click stays in the app. The Skip to content link is fixed to the
window's corner so the rail never clips it. One tint pill
marks the open row and springs between rows. The bar and the sidebar never
show together. Desktop Library has an Add menu with
Upload files and New folder, and desktop Albums has Create album in the
header. Do not turn the primary navigation into an upload action.

The header search action (the bar's Search button on phones, which the
dialog grows out of) opens the full LibrarySearch experience in a focused
dialog, with filters and accessible results intact. Album context starts with
that album scoped and offers Search entire archive. The existing search route
remains supported. The dialog is at most 900px wide, with 24px padding and 4px
corners; at 720px and below it fills the dynamic viewport with safe-area padding.
Opening focuses the query, closing restores the trigger, and Back dismisses it.

Filter chips, library tabs and the shared `album-scope` row are pills with a
1px line edge, an accent fill when chosen and explicit selected state (the
Activity kind chips share the look). Phone touch targets are at least 44px. Search leads with the query and results; filters remain in a native
details/summary disclosure until requested.

### Backup and storage

Automatic backup keeps four explicit steps: What, Where, Organize and Review.
The first step states whether existing and new items or only new items will be
included; Review repeats that choice. One-time uploads remain a distinct mode
that starts only when chosen. Permission, pending, unavailable and confirmed
upload states remain truthful. The cleanup action follows backup content and
asks users to review backed-up files first.

Storage uses a quiet allocation summary with a 6px meter, 1.5rem capacity value
and 1rem supporting facts. Hosted managed storage states 10 GB included and
Free forever. Connected storage is a separate section with a top divider and
20px spacing; it adds capacity and keeps provider charges explicit. Unknown
breakdowns retain their fallback rather than inventing an allocation.

### Cards / Containers

Album cards keep the title on the card, never on the photo. The lead card in
Recently updated shows a mosaic and its cover fills the card's two-row height.
`/albums` returns one cover per album, so any other album with more than one
item sits its single cover on two tinted print edges (`.album-card.stacked`),
reading as a collection rather than a lone photo.

Smooth sage working panels use quiet line borders; newer page panels use 4px
corners and flat lists where a panel is not needed. Overlays use the
limited shadow vocabulary. The media viewer sits on the light sage working
surface. Photography and original media remain the visual
content rather than receiving ornamental folds.

### Marketing home samples

Since 2026-12-03 openbacky.com is **Harbour Night** (`marketing-site/README.md`):
Dark ink and coral with a light scheme that matches the app's light Ink and coral,
following the device setting with a header switch. Archivo is self-hosted; the arched
header, footer and closing horizon stay dark in both schemes. Preserve the credited
photo assets and sample labels.

Photos, Files and Sharing become semantic tabs with roving focus, arrow/Home/End
operation and explicit selected state. File choices update a live preview;
sharing controls update the sample's permission text. Photo previews use a native
dialog and restore focus to the opener. These interactions are local examples:
they do not upload files, access a library or create shares. Without JavaScript,
the sample sections and native FAQ disclosures remain readable. Motion is
disabled under reduced motion; forced colors preserves control state.

The storage illustration places a white 10GB Free forever plane beside a mint
Your storage plane, separated by an outlined plus. Both remain visible together:
connected Backblaze B2 adds provider capacity while the free managed allowance
stays available, including after beta. Provider charges remain explicit; the
illustration does not imply unlimited storage. Beneath it, equal desktop columns
present two sibling routes separated by “or”: BYO storage offers Connect your
storage (`/pricing/#byo`) with provider charges; Continue with our storage offers
Explore plans (`/pricing/#compare`) with 10GB free forever and the Plus and Family
plans. My storage states its annual app fee separately from provider charges.
The routes stack at 560px and below. Self-hosting is reachable from the
storage section, pricing and footer. The pricing page lists
published annual plans, tax included, billed through Paddle.

### Harbour Fold Backy

The approved compact whale, subtle tail fold, lifted smile and small expressive
almond eye come from `design/brand/final/`, with the original approved raster
reference at `design/brand/backy-approved-concept.png`. Preserve the exact spelling
**openBacky**. The asset generator supplies shared web/PWA and Android launcher,
monochrome, notification and splash exports; openbacky.com's ink whale exports
match the application's `whale-ink-*.png`. Capacitor requests light system-bar presentation.

The approved whale replaces the old Rive transfer animation. Active transfers
may show a 2.4s ease-in-out CSS breath, lifting 2px at its midpoint; idle and
reduced-motion states stay static. Reaching up to date from an active transfer
plays one 900ms tail flick with a small spout, then rests in the static pose; a
new attention state gives one short shake. Neither plays on page load. Pull to
refresh brings Backy up with the pull and lets it swim while refreshing, beside
the unchanged status text. Sign-in surfaces the brand whale once. The decorative
whale is aria-hidden and does not replace textual progress or confirmed transfer
state.

## Motion

Motion uses the spring tokens in `src/lib/animation/tokens.css` (generated from
`tokens.ts`; see `docs/ANIMATION.md`): `--spring-space-fast`, `--spring-space`,
`--spring-space-slow`, `--spring-fade-fast`, `--spring-fade` and
`--spring-reward`, each with a matching `-duration`, written as `linear()` with
a `cubic-bezier()` fallback. The old `src/lib/motion/` tokens are gone (Phase
10b). Interactions animate `transform`, `opacity`, `clip-path` and `filter`
only, and progress meters scale rather than change width.

- Opening a photo grows a copy of its grid tile into the viewer; closing,
  including a downward drag past the threshold, returns it to the tile. The
  viewer's own layout never moves, so focus and measurement are immediate.
- Swiping or stepping between photos slides the outgoing picture away while the
  next fades in. Double tap zooms to the tapped point; pans settle inside bounds.
- Phone sheets follow a downward drag once their content is at the top and
  spring back when released short. Menus unfold from their trigger.
- Thumbnails resolve from a soft placeholder; there is no page-load stagger.
  Section changes fade content in beneath the steady page header.
- Empty states rise once and sign-in surfaces Backy once (`src/shell.css`);
  choosing a favourite pops the star with a short burst.
- Gentle idle loops are allowed where they add life; they pause while the app
  is hidden. Reduced motion removes spatial motion entirely.

## Do's and Don'ts

### Do:
- **Do** preserve semantic control state, keyboard operation and visible focus.
- **Do** keep 24px checkbox faces inside usable 48px coarse-pointer controls.
- **Do** preserve safe areas, reduced motion and forced-colors fallbacks.
- **Do** use approved local fonts, assets and exact openBacky spelling.

### Don't:
- **Don't** clip focus outlines when drawing folded control surfaces.
- **Don't** apply the action fold to media thumbnails.
- **Don't** infer native qualification or deployment from browser captures or APK assembly.
- **Don't** restore unselected Soft Current styling, decorative eyebrows or glyph icons.

Not canonized: incidental mockup measurements, invented decorative labels and
font-rendered action glyphs are not reusable system rules. Native visual
qualification stays open.

## Application appearance refinement — 20 October 2026

> Superseded on 2026-11-26 by Phase 2 of the UI upgrade: the paper texture
> and the Daylight colours below are gone. The View options behaviour still
> applies.

Approved and implemented locally for review; not deployed. The app canvas and
navigation chrome use `static/textures/paper-detail.jpg`, repeated at 960 CSS
pixels, with a uniform `#F7F5F0` layer at 0.50 opacity over the image. Shell
backgrounds remain transparent so the texture reaches the workspace. Actual
media, documents, controls and text have no texture overlay. Sheets, dialogs,
menus and comparable working panels are solid `#EDF1EB`; hover and close
surfaces are `#E2E8DF`, with mint `#DCEBE5` selection and teal `#116A63`
text/icons/checks. Primary actions retain white foregrounds; danger colours
remain unchanged. The marketing
site has used the same paper texture since 22 October 2026.

View options opens as a mobile bottom sheet with grip/close control and a
desktop side panel. Arrival is 300ms, dismissal 190ms, with spring and ease-out
motion, focus containment/return, scroll locking, safe areas, internal scrolling
and supported swipe dismissal. Reduced motion removes spatial animation.
Comparison controls are excluded. The approved media cards, proportional card
controls and horizontal selection action row remain.
