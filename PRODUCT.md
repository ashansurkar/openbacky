# openBacky product

<!-- impeccable:product-schema 1 -->

## Platform

web

The SvelteKit PWA runs on desktop and mobile browsers. Android also wraps the
web interface and supplies native device backup. A phone-sized browser review
does not establish native permission, background-work or gesture behavior. The
platform value stays `web` because Android wraps the shared interface and has no
separate native design language.

## Users

The user confirmed on 2026-10-16 that the experience should serve both
audiences equally: individuals managing personal files and phone backups,
and families sharing photos, videos and memories. Their tasks overlap but
their browsing and organization needs differ.

## Product purpose

Store, find, organize, preview and share personal files and media, with
private member spaces, albums and controlled collaboration. Existing files
may live on the installation's storage or connected object storage.

## Operating context

Library supports Media, Documents and All files views. Albums collect media
without requiring another copy of the originals. Other journeys include
search, uploads and recovery, incoming/outgoing sharing, household members,
storage administration, account management, trash and device backup.
Automatic phone backup and one-time imports are separate operations.
Hosted sign-in uses an emailed six-digit code, Google or, where the server
supports it, a passkey. Self-hosted sign-in uses a password, with passkeys where
supported.

The self-hosted Bun/SQLite API and hosted Worker/D1 API share product
behavior, with documented differences in authentication, billing and native
services. The UI must communicate the capabilities of the active runtime.

## Capabilities and constraints

- Preserve existing actions and permission boundaries during visual work.
  Ownership, contribution, management, download and independent-copy rights
  have different meanings; presentation must keep them understandable.
- Incomplete uploads remain invisible. Progress and success reflect
  confirmed work, and interrupted operations need clear recovery.
- Treat files, credentials, links and private media as untrusted or private
  according to the repository's engineering rules. Review evidence uses
  isolated synthetic data.
- Preserve originals, streamed uploads, range downloads and idempotent
  completion. Keep desktop/mobile, hosted/self-hosted and native contracts
  aligned where those behaviors exist.

## Brand commitments

**Direction change, 2026-11-26.** The user approved replacing Daylight
Archive, Source Sans 3 and Archive Fold with the harbour teal and apricot
direction, light theme only, in `docs/UI_UPGRADE_PLAN.md`. It is planned and
being implemented in phases; until each phase lands, the app still shows the
approved styling described below. The openBacky name and Harbour Fold Backy
stay. The user wants soft motion wherever it helps; the plan's Motion section
lists it, keeping reduced motion, input and performance rules.

The user approved the revised Harbour Fold Backy on 2026-10-16: a subtle
smile and small expressive almond-shaped eye. Its concept reference is
`design/brand/backy-approved-concept.png`. The user subsequently locked the
spelling **openBacky**. Final prepared assets live in `design/brand/final/`;
the shared application, marketing site and generated platform identity assets now
use those masters locally.

The product name is openBacky. Existing whale assets are available for identity
and install surfaces. On 2026-10-16 the user approved and locked the Daylight
Archive theme and Source Sans 3 font family after reviewing desktop and mobile
concepts. The foundation is warm paper #F7F5F0, white surfaces, graphite #223131
and teal #116A63. See docs/UIUX.md for approval scope. The user subsequently
approved **Archive Fold** for component styling: small cut corners on action
buttons and checkbox faces, quiet selected rows, native checkbox behavior and
visible focus. Soft Current was not selected. See DESIGN.md for the approved
system, now implemented locally in the shared application and marketing site.
Detailed mockup framing is not a universal layout contract. Native launcher,
splash, notification and system-bar presentation are updated; this records
source implementation, not deployment or complete native validation.

## Evidence on hand

Current source and feature documentation establish behavior; historical
README limits and checkpoint dates can lag implementation. See
`docs/PROJECT_STATE.md`, `docs/DEVICE_BACKUP_UX.md`, `docs/CONNECTORS.md` and
`docs/TENANCY.md`. The 2026-10-16 review uses local synthetic files and
albums; its screenshots are not customer content or production evidence.

## Implementation and qualification

The local makeover uses self-hosted Source Sans 3, light semantic tokens,
Archive Fold controls, persistent labeled desktop navigation, a mobile drawer
and bottom navigation, three-column mobile media (two below 340px), and
result-first Search. The approved Backy replaces the Rive transfer whale with a
small CSS breath only during active transfers and when reduced motion is not
requested. Marketing leads hosted signup while keeping self-hosting visible.

Android `:app:assembleDebug :sync-core:test` passed in the final local run.
An earlier disk-space failure was resolved before that successful build and
unit-test run. A disposable emulator previously could not start because of
low disk space; native device/emulator visual qualification remains open.
Browser bridge fixtures and phone-sized web captures do not qualify native
permissions, background work, gestures or system presentation.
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
Later changes and their own verification are in `docs/PROJECT_STATE.md`.

## Product principles

- Make both everyday file work and shared-memory browsing straightforward.
- Explain where originals live and who can act on them.
- Make pending, completed, unavailable and recoverable states distinguishable.
- Let media carry the experience while keeping operational controls legible.

## Accessibility and inclusion

Maintain keyboard operation, visible focus, semantic names and states,
readable contrast, usable touch targets, text resizing and reduced motion.
Do not claim comprehensive assistive-technology or physical-device coverage
from a desktop browser review.

Marketing offer decision (16 October 2026): managed storage includes 10GB free
forever, including after early access. Hosted signup remains the primary action.
Marketing demonstrations are labeled samples and do not create real shares.
Connecting hosted Backblaze B2 is additive: the free 10GB managed allowance
remains available alongside the connected provider capacity. Do not imply
unlimited capacity. Annual My storage, Plus and Family plans were published on
the marketing site on 23 November 2026, tax included and billed through Paddle.
The marketing source and `docs/HOSTED_BILLING.md` own current prices.
