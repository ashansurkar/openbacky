# openBacky v2 product and implementation plan

Updated 2026-09-11. This is a forward plan, not an implementation checkpoint. It carries photo and album comments out of [V1_PLAN.md](V1_PLAN.md) so V1 can prioritize reliable sharing, contributions, storage copying and plan readiness.

## Scope and dependencies

V2 adds focused discussions to photos, album items and albums. It depends on V1’s account identity, folder/album authorization, contributor attribution, scoped notifications, structured search and tested SQLite/D1 migrations. Existing V1 recovery and security gates remain required; moving comments here does not defer those gates.

Comments, comment search, comment notifications, comment moderation and reactions on comments are all excluded from V1. Reactions on albums/items and file tags remain in V1.

## Phase 1 — comment model and permissions

1. Introduce plain-text comments on albums and album items, including photos and videos. Bind each comment to its collaboration context: the same photo in two albums must not expose one album’s discussion to the other. Comments on standalone files need an explicit shared-file context before they can be enabled.
2. Initially allow signed-in accounts with `CONTRIBUTE`, `MANAGE` or owner access to post; `VIEW` recipients may read within the authorized context. Verified guest commenting remains disabled until separately qualified. Public bearer-link viewers never receive comments by default.
3. Store immutable author ID, context ID, created/updated timestamps and deletion state. Authors edit/delete their own comments while authorized; owners and managers moderate within their collection. Installation-level administrator moderation remains explicit and audited.
4. Define target deletion, trash/restore, album membership removal, account deletion and retention rules. Removing access immediately blocks reads and writes. Saving a copy of a file does not copy the source discussion or contributor identities.
5. Add bounded lengths, pagination, rate limits, safe text rendering and write-time authorization checks. Never render arbitrary comment HTML.

**Exit checks:** cross-household and cross-album isolation, forwarded public links, revoked roles, disabled accounts and permission changes during writes cannot reveal or mutate unauthorized discussion. Both SQLite and D1 upgrade fixtures pass.

## Phase 2 — discussion UI and moderation

1. Add a paginated discussion panel to the album viewer and album details, with loading, empty, error and unavailable states.
2. Support posting, editing, deleting and moderation with clear attribution and timestamps. Preserve drafts through recoverable failures without claiming unsaved text was posted.
3. Keep the initial model flat; threads, mentions and attachments require a separate scope decision.
4. Extend the existing reaction model to comments with a small supported set and per-account removal. Deleted or inaccessible comments must not leave visible reaction data.
5. Follow the product-aware design workflow in `UIUX.md`, with keyboard accessibility and reduced-motion support.

**Exit checks:** desktop/mobile flows, keyboard navigation, duplicate submits, stale edits, moderation and connection loss behave predictably without losing drafts or leaking hidden content.

## Phase 3 — search and notifications

1. Extend structured search with authorized comment text and snippets. Check current collection and target access for every result; rebuild and deletion hooks must remove stale data. No semantic indexing is implied.
2. Add comment events to the V1 notification inbox with unread state, preferences and bounded retention. Recheck access when listing notifications and opening destinations.
3. Extend optional push to comment events with minimal payloads; avoid private text on lock screens by default. Delivery failures must not affect posting or inbox availability.
4. Define notification fan-out and mute controls to prevent excessive delivery. Mentions remain outside the initial comment release.

**Exit checks:** revocation, target deletion, muted collections, duplicate jobs and failed deliveries preserve authorization and produce no duplicate notifications or unauthorized snippets.

## Phase 4 — release qualification

- [ ] Comment policy and lifecycle rules are documented and implemented in both runtimes.
- [ ] Comment UI, moderation and reactions pass accessibility and browser/mobile checks.
- [ ] Search and notification deletion/revocation behavior is verified end to end.
- [ ] Fresh install, upgrade, backup and restore include comments and all dependent records.
- [ ] Rate limits, retention and representative large discussions pass resource-bound tests.
- [ ] Documentation and feature availability reflect verified behavior before release.

## Future candidates requiring separate approval

V1 prepares entitlement extension points for version history, upload-only collection links, advanced workspace roles, custom branding and audit export. They are candidates for later planning, not automatic V2 commitments. Billing/payment lifecycle, cross-installation federation, video transcoding, AI search and private offline files also need separate product and technical decisions.

Do not require a paid plan for basic comment authorization, safe authentication or revocation. Any commercial packaging should use the existing entitlement system and preserve access to user data when limits change.
