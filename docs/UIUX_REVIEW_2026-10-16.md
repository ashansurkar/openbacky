# openBacky desktop and mobile UIUX review

Method: dual-agent (A: /root/design_assessment · B: /root/technical_assessment).
Review only; no application code or selected visual system changed.

## Recommendation

Give the app one coherent light/dark system, clear labeled navigation and
visible transfer status. Start with a **Daylight Archive** direction: neutral
light workspaces, graphite text, restrained teal actions, and a quiet dark
media viewer. Use **Source Sans 3** as a single UI family. This is a proposal,
not an approved replacement theme.

Individuals managing files/phone backups and families sharing memories have
equal priority, confirmed by the user. Library, Search and storage are task
interfaces; Album/viewer content can be more immersive. The product's
distinctive value is trustworthy originals and understandable access. The
review recommends making those facts easier to see and act on.

## Coverage and evidence

Base: 23288e0f6e743ea2f1c84e104d108ea2d88928b8, task branch
agent/uiux-reset-1016b. Preview: loopback API 8266 and frontend 5266, synthetic
DATA_DIR in factory/evidence/uiux-review-1016a/fixture-data. Fixture: one
administrator, three folders, twelve synthetic image scenes, four documents,
three populated albums. No personal library or provider credentials used.

Observed in browser: sign-in, Media/Documents/All files, Albums and detail,
viewer open/next/close, household sharing sheet, filename search, incoming
sharing empty state, mobile navigation, Add sheet, upload destination and
cancel, storage overview, and empty Transfers. Browser file selection and
transfer completion were not exercised; fixture uploads used the API.

Initial requested 390×844 and 1440×900 browser sizes were affected by the
browser's existing 110% zoom, producing 355×767 and approximately 1309×818
CSS-pixel views. Later captures corrected the external dimensions and
explicitly verified **390×844** and **1440×900** CSS-pixel views without
changing the user's zoom setting. Some early screenshots are soft; use the
later mobile390-* and desktop1440-* evidence for exact size attribution.

Not verified: physical phones, touch synthesis, pinch/swipe gestures,
background backup, native permissions, 200% zoom, full keyboard-only or
screen-reader journeys, slow-network performance, populated recipient
sharing, hosted authentication/billing, or induced upload failures.
Recovery/permission observations beyond the tested screens are source-based.
The synthetic .pdf is a filename-classification fixture, not a valid PDF;
its preview job is not evidence of a product defect.

Evidence remains local under factory/evidence/uiux-review-1016a/:
shared-observations/ contains screenshots, accessibility snapshots and
rendered measurements; design-A/assessment.md and technical-B/assessment-source.md
contain independent reports; technical-B/detector.json contains the one scan.

## Design specificity and strengths

This is a credible file/media application with real product-specific
behavior. Its visual shell still resembles a generic storage product;
ownership, transfer safety and collaboration carry more distinction than
decoration. Improve task clarity before adding visual expression.

- Galleries and the large viewer keep media central. The viewer is the
  strongest emotional moment; retain its quiet image treatment, filmstrip
  and accessible action names.
- The app explains that album originals remain in place and distinguishes
  access, contribution, download and independent-copy rights. Preserve this
  honesty while simplifying the entry points.
- Existing bulk actions, filtering, Trash and source-level recovery paths
  provide a substantial foundation. Avoid replacing them with ornamental UI.

## Provisional heuristic assessment

Scores express expert judgment over this evidence, not user-research results
or accessibility certification. Recovery/prevention scores partly rely on
source, not induced failures. All ten heuristics apply to the app surfaces.

| Heuristic | /4 | Main observation |
|---|---:|---|
| System status | 2 | Transfer entry resembles branding; state is not visibly named. |
| Real-world match | 3 | Familiar Library/Albums/Trash; access/destination terms add learning. |
| User control | 3 | Back/Cancel/Done and viewer controls; recovery also exists in source. |
| Consistency | 2 | Route-dependent themes/fonts and uneven control labels. |
| Error prevention | 3 | Permission gates and confirmations in source; failure tests absent. |
| Recognition over recall | 2 | Desktop rail and some key actions depend on icon recognition. |
| Efficiency | 3 | Bulk actions and persisted view/filter state; touch acceptance untested. |
| Minimalist design | 2 | Quiet viewer, but Search and Album management consume excess space. |
| Error recovery | 3 | Source has retry, interrupted-upload and Trash paths. |
| Help/documentation | 1 | Useful local explanations; little visible task-oriented help. |
| Total | **24/40** | Useful foundation with substantial usability improvements available. |

## Five priorities

### P1: Make navigation understandable without hover

The default desktop rail shows roughly twelve destinations as icons. Expanded
navigation overlays workspace content in captured states; mobile Menu repeats
primary destinations before sharing and administration. First-time users
must remember symbols to find files or incoming memories.

Use a persistent, space-reserving labeled sidebar on desktop, with Library,
Albums and Shared prominent. Group history/recovery separately from account
and administrator tools. Keep compact navigation as an explicit preference.
Retain mobile's labeled bottom destinations and make secondary groups clear.
Relevant source: src/lib/AppNavigation.svelte and src/routes/+page.svelte.

### P1: Put transfer reassurance into visible words

The header's second whale is accessible as Transfers, but visually resembles
branding. The opened panel clearly says No active transfers and reminds
people to keep the tab open; the entry itself does not communicate that job.

Show Uploads, 2 uploading, All uploaded or Needs attention next to the status
symbol as applicable. Use confirmed work only. Distinguish foreground browser
uploads from automatic phone backup, whose native behavior was not tested.
Relevant source: Transfers.svelte and WhaleTransferStatus.svelte.

### P2: Make Search result-first

Desktop Search expands six filter groups before results. Mobile's collapsed
filter treatment is a better starting point. A person finding an insurance
document or a family photo should not first scan a large form.

Lead with the query, results and active-filter summary. Reveal people, tags,
albums and date when requested. Use thumbnails for media and type cues for
documents, preserving authorized scope and deep links. Relevant source:
src/lib/LibrarySearch.svelte.

### P2: Unify visual roles and reduce repeated control bands

Measured Library/Album tokens are canvas #020408 and accent #a8bcff, with an
Inter-first declared font stack. Measured Search uses canvas #00132f and
accent #efb94d, with system sans declared. This is a visible route-dependent
system change, not just a subjective preference. Source: app.css:70 and
library.css:120. A CSS font-family string does not establish which installed
font actually rendered.

Use a single semantic palette/type system. Scope any gallery variation to
content rather than replacing root tokens by route. Combine Album's title,
count and management tools into a clear hierarchy. Reduce repeated ellipsis
rows and uploader labels when they convey no new context. Keep touch actions
available without hover and preserve full-sized effective targets.

### P2: Give sharing a clear invitation and next action

Album sharing starts from an icon beside contributor avatars. The sheet
defaults to Household even when there are no other household members in this
individual fixture. Its explanation of roles is honest but asks users to
understand sharing mechanisms before deciding what they want.

Use a visible Share label and an outcome-first choice: invite people or create
a link. Suggest known household recipients when present. Keep access level,
expiry and download/copy consequences beside confirmation. Preserve current
authorization and tenancy boundaries. Relevant source: Albums.svelte,
FileAccess.svelte and FolderAccess.svelte. Populated recipient flows remain
untested.

## Technical findings and false positives

One Impeccable detect scan of src/ returned five warnings: overused-font
three times (app.css:1, app.css:6, library.css:120) and side-tab twice
(Billing.svelte:68, Connectors.svelte:108). The first two font declarations
are overridden; popular font choice alone is not a usability defect. The
side borders have meaningful current-plan/probe roles. These warnings are
not five confirmed failures and establish no P0 issue.

Additional source findings for a later implementation pass:

- FavouriteButton.svelte:10–12 puts API failure only in a hover title; add
  visible/live feedback and retry for touch and keyboard users.
- FileAccess.svelte:29 and FolderAccess.svelte:34 have ARIA tabs without the
  roving focus/arrow/panel relationships already used by Library tabs. The
  buttons remain focusable, so this is not evidence of a blocked task.
- routes/+page.svelte:512 replaces the main landmark with role=region.
  The browser exposes File workspace as a region/container. Preserve a main
  landmark, with named sections inside if useful.

Solid token checks are positive: Library secondary text against its raised
surface is about 5.80:1, body ink on its surface about 14.56:1, and global
secondary text on its surface about 7.57:1. This does not certify text over
images or every state. A weak 1.32:1 Library border/surface pair needs rendered
control-identification review before alleging a non-text contrast failure.

Rendered sampled gallery/menu/favourite controls are nominally 44px, even
where their icons look smaller; do not report the obsolete 28px rule as the
active hit size. Sharing tabs measured about 45px high, with 11.68px text;
Done measured about 42px high. Prefer more comfortable mobile text/spacing,
but do not claim a blanket WCAG target-size failure.

## Cognitive and emotional journey

Library browsing is moderate-load; expanded desktop Search/navigation are
high-load. The main burdens are icon recall, many simultaneous filter groups
and repeated management rows. Grouping, bottom navigation and bottom sheets
are strengths. The four-choice heuristic is guidance, not a ban on five
useful bottom tabs.

Viewing a photo is the emotional peak. Confidence dips around transfer safety,
upload destination selection before file selection, and household/external/
link distinctions. End important actions with what finished, where it went,
who has access and the available recovery action.

First-time individuals need documents and backup reassurance to remain easy
to discover. Family organizers need incoming sharing and ownership to be
obvious. Distracted phone users need full destination paths and a specific
Choose files label instead of generic Next. Power users need the existing
bulk/view controls to survive. Assistive-technology completion is unverified.

## Candidate themes and fonts

These are directions to compare, not implemented or approved tokens. All
interactive, disabled, focus and image-overlay states require validation
when a direction is prototyped.

| Direction | Suggested roles | Font | Tradeoff |
|---|---|---|---|
| **Daylight Archive — recommended** | Canvas #F7F5F0, surface #FFFFFF, ink #223131, teal action #116A63, dark viewer #111819 | Source Sans 3 throughout | Equally useful for everyday documents and memories; distinctive behavior must provide identity. |
| Neutral Midnight | Canvas #15191F, surface #202730, ink #F1F4F8, blue action #9CB8FF | DM Sans throughout | Media feels immersive; needs a complete light counterpart for bright environments. |
| Refined Maritime | Light workspace #F3F7FA, navy shell #11263D, ink #1D2B3A, blue action #255FB8 | Manrope throughout | Carries whale/navy heritage; large blue surfaces must stay restrained. |

Source Sans 3 is an especially appropriate candidate for utility-heavy screens;
the others are aesthetic alternatives, not objectively better fonts. Use one
family initially, with approximate 14–16px desktop utility/body text, 16px
mobile inputs/body, and 22–28px page headings. Reserve 12–13px for secondary
metadata and check it on real phones. Use tabular numerals for sizes, quotas
and progress. System sans remains a valid zero-download fallback.

Verify the selected font's language coverage, self-host WOFF2, retain the
license, use swap and compatible fallbacks, and preload only critical assets.
No font package or external runtime request was added by this review.

Primary font sources inspected 2026-10-16:
[Adobe Source Sans](https://github.com/adobe-fonts/source-sans),
[Manrope license](https://github.com/google/fonts/blob/main/ofl/manrope/OFL.txt),
[DM Sans license](https://github.com/google/fonts/blob/main/ofl/dmsans/OFL.txt).
The Vercel interface checklist was read on the same date from
https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md.

## Proposed layout principles

- Desktop: labeled sidebar that reserves its width; one compact page action
  row; content tools grouped consistently; file rows with scan-friendly
  names/types/sizes; media grids with adjustable comfortable/compact density.
- Mobile: retain labeled bottom navigation, use bottom sheets for focused
  actions, avoid several permanent toolbar rows, keep selected destination
  visible, and offer comfortable two-column versus compact three-column
  media density rather than prescribing one count for every screen.
- Albums: one clear title/count block, labeled Share/Add actions, secondary
  management in More, contributor context only where useful, quiet image
  display and consistent filter summaries.
- Search: results near the query on both platforms; advanced filters in a
  sheet/popover; media thumbnails and compact document rows.
- Upload/backup: explicit source, destination and confirmed state. Preserve
  current safeguards while improving the sequence/copy; validate native
  setup separately on Android before changing it.

## Suggested next decision

Choose Daylight Archive, Neutral Midnight or Refined Maritime, then choose
whether the first bounded prototype should focus on navigation/status or
Search/sharing. Compare desktop Library, mobile Album and Search together
before applying the direction across routes. No app implementation is
authorized by this report alone.
