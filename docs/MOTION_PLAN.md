# Motion plan

> **Superseded by [`docs/ANIMATION.md`](ANIMATION.md).** On 2026-11-26 the user
> asked for a new, modern motion system, defined in `docs/UI_UPGRADE_PLAN.md`
> (Motion) and built in `src/lib/animation/`. Phase 10b (2026-11-27) deleted
> `src/lib/motion/`, the code this plan describes. Kept as history only; do not
> build on it.

Planned 2026-11-17 from `origin/staging` at `1ace51b`; built locally the same
day on `agent/motion-direction-1117a`. Direction from the user: motion should
feel premium and creative, with full creative latitude; the earlier exclusion of
decorative stagger and page-load choreography is removed from `DESIGN.md`.
`DESIGN.md` → Motion describes the shipped rules.

No animation library is added. Everything uses CSS and the Web Animations API.

## What was built, and where it differs from the plan

- Tokens load globally with three `linear()` springs. Interaction timings use
  tokens; loading loops (spin, shimmer, sweep, whale dive, the 2.4s breath) keep
  their approved values. Meters scale instead of changing width. Rive is removed.
- The viewer morph uses detached copies animated with the Web Animations API,
  not View Transitions: the viewer's real layout never moves, so focus, hit
  testing and measurements are immediate, and closing never waits on motion.
  The grow uses a non-overshooting curve so a full-bleed picture stays on screen.
- Next/previous slides a copy of the outgoing picture; the next one fades in.
- Section changes fade content in under the header (opacity only) rather than
  directional view transitions. Navigation icons lift when chosen. Tabs keep
  their approved geometry; neither a press scale nor a sliding indicator was built.
- Opening an album lifts a copy of its cover toward the album header and
  dissolves it; the header has no cover image to land on.
- Backy uses the existing artwork only, with whole-image transforms. No new
  poses were drawn.
- Not built: rubber-banding past zoom bounds (pans settle inside bounds
  instead) and the scroll-linked header condense. A scroll-driven animation
  never finishes, which stalls anything that waits for animations to settle.

## Rules that stay

- `prefers-reduced-motion` replaces spatial motion with a short crossfade or
  an immediate change. Forced-colors fallbacks and visible focus are unchanged.
- Motion never delays input, hides confirmed transfer state or replaces text.
- Animate `transform`, `opacity`, `clip-path` and `filter` only. No layout
  properties on anything that repeats in a grid.
- Gentle idle loops are allowed where they add life; every loop pauses while
  the app is hidden. (Changed 2026-11-26: the user asked for soft motion
  wherever it helps; see `docs/UI_UPGRADE_PLAN.md`, Motion.)
- Library rows keep `content-visibility`; entrances must not force offscreen
  rows to render.

## Phase 0 — Foundation

Each later phase depends on this one.

- Load `src/lib/motion/tokens.css` globally instead of only through
  `motion/transitions.ts`.
- Add spring easings as `linear()` tokens (`--spring-snappy`, `--spring-soft`,
  `--spring-bouncy`) with cubic-bezier fallbacks, plus `--motion-exit` timings.
- Replace the roughly 41 hard-coded durations and easings with tokens.
- Add `motion/spring.ts` (wraps Svelte `Spring`, honours `reducedMotion`) and
  `motion/gesture.ts` (pointer tracking with velocity, axis lock, cancel).
- Add `motion/view-transition.ts`: runs `document.startViewTransition` when
  available and motion is allowed, otherwise calls the update directly.
- Change progress bars from `width` to `transform: scaleX`.
- Remove `@rive-app/canvas` if a repo-wide check confirms nothing imports it.
- Update the motion paragraphs in `DESIGN.md` to describe the token set.

## Phase 1 — Media viewer (the flagship)

Files: `MediaViewer.svelte`, `MediaCard.svelte`, `Thumbnail.svelte`.

- Open: the tapped thumbnail morphs into the viewer image. One
  `view-transition-name` is assigned to the tapped tile just before the
  transition; chrome fades in 80ms behind it. FLIP fallback with WAAPI.
- Close: the image returns to its tile; if the tile is offscreen, it fades
  and scales to 0.94 instead.
- Drag to dismiss: vertical drag moves and shrinks the image 1:1, the scrim
  fades with distance, release past a distance or velocity threshold closes,
  otherwise springs back.
- Next/previous: horizontal drag follows the finger with neighbour peek and a
  spring settle; keyboard and buttons use a short directional slide.
- Zoom: double-tap zooms to the tap point with a spring; pinch release settles
  with rubber-banding at the bounds.
- Preview to original swap crossfades in place with no size jump.

## Phase 2 — Sheets, drawers and pull to refresh

Files: `AppDialog.svelte`, `CollectionControls.svelte`, `Transfers.svelte`,
`AppNavigation.svelte`, `PullToRefresh.svelte`, `BulkActionBar.svelte`.

- One shared sheet behaviour: follows the finger, velocity-aware dismissal,
  spring settle, scrim opacity tied to position.
- Desktop panels and menus scale from their trigger (`transform-origin` at the
  trigger) rather than sliding from nowhere.
- Pull to refresh follows the pull with resistance, so the indicator moves
  with the finger instead of appearing as a fixed pill.
- Selection bar rises with a spring; the selected count rolls its digits.

## Phase 3 — Backy moments

Files: `WhaleLoader.svelte`, `WhaleTransferStatus.svelte`, `BackyBadge.svelte`,
`PullToRefresh.svelte`, empty states.

- Pull to refresh: Backy rises from the header edge as the pull grows, dives
  on release, and resurfaces when the refresh completes.
- Backup finished: one tail flick and spout, about 900ms, then the approved
  static up-to-date pose. Plays once per completed batch, never on page load.
- Needs attention: one small shake when the state first appears.
- Empty Library, Albums and Search: Backy drifts in once on first view.
- First run and sign-in: a single surfacing entrance behind the card.
- Poses are the approved SVG assets animated with CSS transforms on existing
  parts; new poses need new approved artwork.

## Phase 4 — Archive Fold motif

Files: `GroupSelectionCheckbox.svelte`, `selection.css`, `MediaCard.svelte`,
`Dropdown.svelte`, `SelectMenu.svelte`, `FavouriteButton.svelte`,
`Reactions.svelte`.

- Checkbox: the folded corner creases, then the check draws with
  `stroke-dashoffset`.
- Selected media: the teal edge draws around the tile from the folded corner.
- Menus and option panels unfold from their trigger with a `clip-path` reveal
  and a few degrees of `rotateX`.
- Favourite and reactions: a spring pop with a short fold-shaped burst.
- Album covers: on hover or long-press, the cover lifts like a page corner.

## Phase 5 — Navigation and page choreography

Files: `routes/+page.svelte`, `AppNavigation.svelte`, `SharingTabs.svelte`,
`library.css`, `LibrarySkeleton.svelte`, `MobileTimeline.svelte`.

- Section changes use view transitions: sibling tabs crossfade with a 6px
  shift, going deeper slides in, going back slides out.
- Tab and bottom-navigation indicators slide between items.
- Opening an album morphs its cover into the album header.
- First paint of a section: header, tools and the first screen of tiles
  arrive in a short stagger (30ms steps, capped at 12 items, 240ms total).
  Later pages loaded by scrolling fade only.
- Skeleton to content is a crossfade on the same box, not a swap.
- Page header condenses on scroll with a scroll-driven animation where
  supported; static otherwise.

## Phase 6 — Video player

Built locally on 2026-11-17, ahead of the other phases; see
`docs/CUSTOM_VIDEO_PLAYER.md`. Control-rail spring-in, play/pause icon pop,
skip ripples, scrub-thumb growth, an unfolding settings panel and a delayed,
quiet buffering indicator. Its timings are local to the player until Phase 0
makes the tokens global.

## Order and proof

Phases 0 and 1 first, as one prototype on the media viewer, reviewed on a
physical Android phone before the rest. Phases 2 to 5 can then run as separate
task branches.

Each phase needs: Playwright checks for reduced motion and for the end state
of each transition, before/after captures in `factory/evidence/<task>/`,
`bun run check`, `bun run build`, and a frame-rate check on the Android
WebView for the viewer and Library grid.

## Open decisions

- Whether the one-shot "backup finished" flourish is acceptable given the
  earlier decision that the up-to-date whale stays static.
- Whether new Backy poses will be drawn, or motion is limited to current art.
- Lowest Android WebView version to support, which decides how much rides on
  View Transitions versus the FLIP fallback.
