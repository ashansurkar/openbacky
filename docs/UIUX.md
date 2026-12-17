# UI and UX workflow

Updated 2026-11-26. The previous design references, mockup images, animation
prescriptions and approved Library/Albums snapshot are retired. The approved
foundation below is now implemented locally across the shared application and
marketing site. This records source implementation, not a
production deployment or complete native qualification.

## Approved design foundation

On 2026-10-16 the user locked **Daylight Archive** and **Source Sans 3**
after reviewing desktop/mobile concepts. Preserve these choices while
developing component personality:

| Role | Approved value |
|---|---|
| Workspace | Warm paper `#F7F5F0` |
| Working surfaces | Sage `#EDF1EB` since the 20 October refinement; white `#FFFFFF` for primary-action text and real document or media content |
| Primary text | Graphite `#223131` |
| Actions and selected state | Teal `#116A63` |
| Font family | Source Sans 3; system sans-serif fallback |

Both personal file/phone-backup and family sharing audiences have equal
priority. The user subsequently locked **Archive Fold** for component styling:

- Small cut corners on action buttons and checkbox faces provide a restrained,
  repeatable signature. Keep content and thumbnails visually quiet.
- Native checkbox semantics, whole-row click targets, visible focus and explicit
  download/copy permission language remain part of the pattern.
- Use the reviewed supporting outline `#7D8E85` for control boundaries and pale
  teal `#DCEBE5` for selected option rows. See DESIGN.md for approved tokens.
- Soft Current was not selected. Detailed layouts and mockup frame dimensions
  are not automatically approved by this component choice.

The theme, font, Archive Fold controls and Harbour Fold Backy are approved and
implemented locally. Preserve them in subsequent reviewable changes. DESIGN.md
records the observed tokens and responsive patterns, with extension metadata and
self-contained component previews in `.impeccable/design.json`.

## Local implementation and qualification

- Shared app: local Source Sans 3 WOFF2 at 400/500/600/700, light semantic
  tokens, pseudo-element Archive Fold action surfaces that preserve focus,
  native and Bits semantic checkboxes with 24px faces and 48px coarse-pointer
  controls, persistent 216px labeled desktop navigation, mobile drawer and
  bottom navigation, three-column mobile media (two below 340px), and
  result-first Search.
- Marketing: local Source Sans 3 at 400/600, matching light palette and brand,
  photographic files/family narrative, hosted-first signup and visible
  self-hosting. Pricing and existing offers remain bounded by their labels.
- Identity: approved Backy replaces the Rive transfer whale; its CSS breath
  runs only for active transfers with motion allowed. Web/PWA and Android
  launcher, splash and notification assets plus system-bar presentation are
  updated locally. Native backup and permission contracts remain intact.
- Evidence: final Android `:app:assembleDebug :sync-core:test` passed after
  resolving the initial disk-space failure. A disposable emulator previously
  could not start because of low disk space. Native visual qualification
  remains open. No physical device was modified; browser/native bridge fixtures
  cannot replace native screenshots.

Verification recorded on 2026-10-16: `bun run check` reported zero errors and
warnings, the production build passed, 42 focused Bun checks passed, and 148
distinct focused browser scenarios passed across desktop Chromium and mobile
WebKit final runs. Four old-brand assertions were corrected and rerun; three
mobile checks passed a targeted retry with tracing disabled after a disk failure.
The portable Gradle-path recheck also passed. The independent Impeccable review
resolved all three bounded fixes and returned `ship` for those scored fixes.

Broader coverage remains limited: the legacy core-browser/full Bun suites are
not all green, with an old workflow main-branch assertion, missing FFmpeg zscale,
and stale fixture/pixel assertions. These focused results do not establish
comprehensive whole-app coverage. No deployment or complete native qualification
is claimed.

The local evidence folder for that run was not found on 2026-11-26. No production
publish, remote migration or comprehensive accessibility/native certification is
claimed.

## Design skills

Use one primary design skill and one independent quality check. Both are
installed in this repository under `.agents/skills/`; use them from this
checkout in Codex. The upstream instructions are vendored without changes.
Update Impeccable with `npx impeccable update --project --no-hooks`, then restore
its `LICENSE` and `NOTICE.md` from the matching upstream tag: the updater removes
both, and the vendored copy must keep them.

| Role | Source | Pinned commit |
|---|---|---|
| Product understanding, UX critique, visual direction, color and typography | [Impeccable by Paul Bakaus](https://github.com/pbakaus/impeccable) | `88cfafae649164e6dc48b88d3c0c1bf6662eaade` (`skill-v4.11.0`, updated 2026-11-26) |
| Interface accessibility, interaction and implementation review | [Vercel Web Interface Guidelines](https://github.com/vercel-labs/agent-skills/tree/main/skills/web-design-guidelines) | `063bee94c3f4df8453406c830b0a7df0f2860278` |

Impeccable supplies separate init, critique, audit, shape, colorize, typeset
and polish workflows. Its bundled launcher may download a versioned engine
on first use; follow its documented context fallback when unavailable.
Vercel's skill fetches its current upstream checklist when reviewing. Record
the checklist revision/date used with review evidence. Project engineering
rules and the user's brief take precedence over general skill suggestions.

No edit hooks, browser extension, global Codex configuration or runtime
dependency is required by this repository installation. Reload the checkout
in Codex if the new skills do not appear. Invoke them explicitly with
`$impeccable` or `$web-design-guidelines`, or load the local SKILL.md.

## Understand the application first

Read `docs/DEVELOPMENT.md` for setup, `docs/PROJECT_STATE.md` for implemented scope,
and the relevant routes and components for current behavior. Older README
limits and historical checkpoints can lag code; verify conflicts. Consult
`docs/V1_PLAN.md` only for product scope or future planning.

Repository evidence establishes these starting points; audience assumptions
and any conflicting claims still need confirmation during Impeccable init:

- openBacky manages personal files, photos, videos and albums, with private
  member spaces and sharing. It runs as a SvelteKit PWA with self-hosted and
  hosted APIs, plus an Android shell and native backup.
- Important journeys include adding and recovering uploads, finding and
  previewing files, organizing albums, sharing and receiving collections,
  managing storage, and understanding device-backup status.
- Owners, members, contributors and public-link visitors have different
  permissions. Review those states as different experiences.
- Read `docs/DEVICE_BACKUP_UX.md`, `docs/CONNECTORS.md`, `docs/TENANCY.md`,
  and the relevant feature docs when reviewing those journeys. Their
  functional contracts survive this visual reset.
- Existing whale/PWA/store branding assets remain available. Their presence
  does not decide a new theme or font pairing. Do not invent replacement
  product claims, customer evidence or capabilities.

## Review and future changes

1. Reuse the approved product context and visual world. Confirm material
   audience gaps only when new scope requires it; keep durable product facts
   separate from visual choices.
2. Inspect current desktop and phone flows with isolated synthetic fixtures.
   Capture representative loading, empty, populated, failure, permission,
   selection, transfer and viewer states. Mark any unobserved state untested.
3. Run critique for hierarchy, discoverability, information architecture,
   readability, consistency and task completion; run audit and Vercel's
   checklist for keyboard/focus, semantics, contrast, touch, responsive
   layout, zoom, reduced motion and performance. Cite routes/components and
   observed evidence, distinguish defects from aesthetic preferences, and
   rank findings by user impact.
4. Preserve the locked Daylight Archive, Source Sans 3, Archive Fold and Backy
   choices. Evaluate new layouts using representative Library, Album and mobile
   states; generated mockups do not override functional requirements or the
   user's approved system.
5. Implement the chosen direction through shared tokens/components and a
   bounded flow at a time. Document the selected system in DESIGN.md when
   a direction is established. Verify real interactions and desktop/mobile
   states with the factory's proportional checks and local evidence.

Keep incomplete files hidden, report confirmed progress, preserve action
availability and authorization gates, and make failures recoverable. Evaluate
gallery browsing, file administration and marketing according to their
different tasks. Aesthetic improvements must support those tasks.

Store private review artifacts in `factory/evidence/<task>/`. External
references may inform principles; never upload private screens or media.

## Alternatives considered

[UI UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)
provides a searchable collection of palettes, font pairings, styles and
stack guidance. It is a useful optional research source. Impeccable was
selected for its product-context and critique workflow; installing multiple
competing aesthetic rule sets is unnecessary for this reset.

Anthropic's frontend-design skill remains a general design resource already
available through the user's plugin. This task does not uninstall shared
plugins used by other projects. Use the selected local workflow for openBacky.

## Approved application refinement — 20 October 2026

Continue the Daylight Archive identity, Source Sans 3, Archive Fold and Harbour
Fold Backy. The approved Medium 0.50 paper treatment uses the repository-owned
`static/textures/paper-detail.jpg` at a 960px repeat with an equal base-paper
blend. Canvas and navigation chrome carry it; content and smooth sage panels do
not. Working panels use `#EDF1EB`, hover/close surfaces `#E2E8DF`, selected
options `#DCEBE5`, and teal `#116A63` text/icons/checks. Primary actions keep
white foregrounds and danger colours are preserved.

Everyday controls expose tabs, Select/Done and labelled View options. Secondary
choices, including Album uploader filtering, live in the existing panel. Active
filter counts and removable chips stay visible; permanent sort/group summaries
are removed. Routine controls use a quiet mint Archive Fold treatment with
14px labels/18px icons and accessible targets. The approved media cards and
horizontal selection actions are retained.

This is a local implementation for review, not a deployment. Check results and
private before/after evidence are recorded under
`factory/evidence/quiet-archive-1020a/`.

## Archive Fold page redesign — 16 November 2026

The approved Archive Fold concept now covers Library, Recent, Albums and album
detail, Device backup, Shared with me, Shared links, Inbox, Trash, Storage, Free
up space, Household, Plans & billing, Activity, System status, Account, Search,
phone cleanup review, shared-link pages, sign-in, setup and onboarding. Pages
keep one short subtitle under the title; flat lists replace bordered panels;
corners stay square (4px) apart from the folded corner; filters use the shared
`album-scope` chip row. The sidebar groups sharing, device/storage and
household/account items with dividers, and Inbox unread is a badge.

From 1100px, sign-in, setup and onboarding pair the form with `AuthArt`
(2026-12-04): a panel in the theme's shell colour with ink Backy and openbacky.com's
rolling headline "Your photos. Your own cloud." (no photography or third-party imagery).
It replaced the harbour-teal illustration, which clashed with the other themes. It is
decorative, hidden from assistive technology and in forced-colours mode, and still under
reduced motion.

Not built from the concept because they need server data or would change tested
behaviour: per-type storage bar and Trash size, Household invite header and
direct resend/revoke, avatars and sentence-style Activity, grouped search
results, Account sub-pages, backup Pause/Check now, Library Photos/Videos chips,
folder upload, desktop date rail and album thumbnail strips. Admin settings,
storage location cards and dialogs/overlays still use the earlier styling.
Private evidence is under `factory/evidence/core-pages-ui-1114a/`.

## Direction change: 26 November 2026

The user compared mobile-first directions and chose **harbour teal and
apricot**, light theme only, with Collect-inspired curves, a new navigation
model and a redesigned viewer. It replaces the Daylight Archive, Source Sans 3
and Archive Fold foundation above. The specification and phases are in
[UI_UPGRADE_PLAN.md](UI_UPGRADE_PLAN.md); progress is tracked in
[UI_UPGRADE_CHECKLIST.md](UI_UPGRADE_CHECKLIST.md). Until a phase lands,
keep the existing styling in areas it has not reached. The prototypes and
research are local evidence in
`/Users/ashish.ansurkar/Documents/openbacky/factory/evidence/ui-upgrade-study-1126a/`.

## Accessibility and quality pass: 27 November 2026 (Phase 10b)

An Impeccable audit and a web-design-guidelines review covered every rebuilt
screen in the static preview at 390, 820, 1024 and 1440px, with axe-core, a
touch-target sweep, 200% root text, 320px reflow, forced colours and reduced
motion. Fixes: Activity kind chips gained a visible chosen state and 44px
targets; guest folder checkboxes have 44px targets; the Inbox unread dot is a
named image; video-length and uploader badges reach 4.5:1 over white photos;
unavailable storage providers no longer fade below 4.5:1; the shortcuts
sheet scrolls by keyboard; in forced colours every keyboard focus and the
selected photo ring use system-colour outlines (box-shadows disappear there);
the root font size is `100%`, so the browser's text-size setting applies.
Reduced motion leaves only the scroll-linked header condense, which follows
the scroll position and never moves on its own. Apricot is never text on a
light surface. The full report and its open items are local evidence under
`factory/evidence/ui-upgrade-phase10b-quality/`.

