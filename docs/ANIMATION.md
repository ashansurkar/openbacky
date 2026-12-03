# Animation

The motion system from `docs/UI_UPGRADE_PLAN.md` (Motion) lives in
`src/lib/animation/`. It replaced `src/lib/motion/`, deleted in Phase 10b with
`docs/MOTION_PLAN.md` marked superseded.
Import from `$lib/animation` and load `tokens.css` and `animation.css` once in
the app shell.

Rules the modules enforce: only `transform`, `opacity`, `clip-path` and
`filter` move (`motionStyle` and `scrollLinked` throw on anything else);
reduced motion jumps movement and keeps only short opacity fades; the frame
loop stops while the page is hidden; nothing waits for an animation before
accepting input.

## Tokens

`tokens.ts` is the single source: springs by perceived duration and bounce.

| Token | Duration | Bounce |
|---|---|---|
| `space-fast` | 0.35s | 0.15 |
| `space` | 0.5s | 0.2 |
| `space-slow` | 0.7s | 0.15 |
| `open` | 0.45s | 0 |
| `fade-fast` | 0.15s | 0 |
| `fade` | 0.25s | 0 |
| `reward` | 0.45s | 0.4 |

`open` is the photo growing from its tile into the viewer. The user asked for
a quicker open on 2026-11-27, so it replaced `space-slow` there: about a third
faster and with no overshoot on a large picture. The close and drag to close
keep `space`.

`tokens.css` is generated from it and committed. Each token gives
`--spring-<name>` (a `linear()` curve sampled at 60 fps, with a fitted
`cubic-bezier()` where `linear()` is unsupported) and
`--spring-<name>-duration` (the settling time, which is longer than the
perceived duration). After editing the table, run
`UPDATE_TOKENS=1 bun test tests/animation-tokens.test.ts`; the same test fails
if the CSS and the source drift.

```css
transition: transform var(--spring-space-duration) var(--spring-space);
```

## Spring engine

- `springFor({duration, bounce})` gives `{stiffness, damping}` (unit mass);
  `solveSpring(config, from, to, velocity)` returns `t => [position, velocity]`;
  `settleTime(...)` gives seconds to rest.
- `new ElementSpring(element, initial?, token?)` moves an element through the
  Web Animations API with values `x`, `y`, `scale`, `scaleX`, `scaleY`,
  `rotate`, `opacity`, `blur` and `clipTop/Right/Bottom/Left/Radius`.
- `new SpringValue(initial, onUpdate, token?)` springs plain numbers on the
  shared frame loop, for gestures and custom drawing.
- Both have `to(target, {spring, velocity})` (resolves `true` when settled,
  `false` when interrupted), `reverse()`, `jump(target)`, `stop()`, `value`,
  `velocity` and `animating`. Retargeting keeps position and speed.

```ts
const sheet = new ElementSpring(node, { y: 0 });
drag(handle, { axis: 'y', origin: () => ({ x: 0, y: sheet.value.y ?? 0 }), bounds: () => ({ minY: 0 }),
  move: ({ y }) => sheet.jump({ y }),
  end: ({ y, vy, cancelled }) => sheet.to({ y: cancelled ? 0 : nearestDetent([0, half, closed], y, vy) }, { velocity: { y: vy } }) });
```

## Shared-element transitions

`sharedTransition(update, {direction, from, to, root, spring, timeout})`
returns `{updated, finished, skip}`. `from` names elements in the current view
and `to()` names their counterparts after `update` runs; names are applied only
for the transition, so grids never hold duplicate names. With View Transitions,
`data-transition` on `<html>` selects the direction rules in `animation.css`;
without them, new elements spring out of the old boxes and `root` slides by
direction. Reduced motion runs `update` with no animation. Any pointerdown,
key or wheel skips to the end. During a view transition the browser sends every
hit to `<html>` (even with `pointer-events: none` on the overlay, and touch
stays captured there), so after the skip a tap's click is dispatched to the
element under the finger; a drag that starts during a transition is not
retargeted. The browser stops rendering while `update` runs, so load data
first and keep `update` to a quick DOM change.

## Gestures

`drag(element, {axis, threshold, origin, bounds, accept, start, move, end})`
tracks one pointer with axis lock, rubber-banding past `bounds`, and cancel on
pointercancel, lost capture or Escape; `end` receives `vx`/`vy` in px/s for the
spring. Helpers: `VelocityTracker`, `rubberband`, `clampRubber`, `project`,
`nearestDetent` (sheets, drag to close), `pageTarget` (horizontal swipe),
`pull` (pull to refresh) and `scrub` (the date rail).

## Sheets from a button

Give `shell/Sheet.svelte` an `origin` and it grows out of that element and
shrinks back onto its box as measured at close time (`sheet-origin.ts`). The
origin always stays on top while the sheet passes under it: a fixed layer
(the Add blob) is raised above the dialog layer, and any other origin (View
options, an album's Add, Share or More, a tile, the folder settings button, a
heading's calendar) gets an inert, `aria-hidden` copy with its computed
styles laid over its box above the dialog until the close ends. An origin
that is gone, off screen or faded (the rail's calendar after it hides) gets
the plain slide instead. Callers only pass `origin`.

Motion never delays input. When a dialog starts closing, the shell `Sheet`
and `AppDialog` both let taps through at once and give the page its scroll
back (unless another dialog is still open); `AppDialog` exits on
`space-fast`, with its backdrop on `fade-fast`.

## Presence

Call `presence(element, kind)` when a sheet, menu, toast or popover mounts,
(`@starting-style` needs one rendered closed frame; an element first seen by
`present` opens a frame late), then `present(element, open)` (resolves `true` when finished, `false` when a
later call interrupts it). Closed elements are `display: none`. Browsers with
`@starting-style` and `transition-behavior: allow-discrete` use the CSS in
`animation.css`; others use the spring engine.

## Scroll-linked effects

`scrollLinked(element, keyframes, {source, start, end, onProgress})`,
`condenseHeader(header, keyframes, {distance})` and
`showWhileScrolling(rail, {source, idle})` (sets `data-scrolling`) each return
`{destroy}`. Scroll timelines are used where supported, otherwise a paused
animation seeked once per frame. Their animations carry the id `scroll-linked`;
`animationsSettled(root)` waits for every other running animation. `ArchedHeader` condenses with
transform, opacity and the arch's `clip-path`: the arch rises and eases from
its elliptical curve to a flat bar with `--radius-card` corners, the title,
icons and (on an album hero) back row slide to centre in that bar, and the
hero title glides onto its compact copy. Reduced motion snaps the curve on
every page and the whole hero.

## Haptics

**Off by user decision (2026-11-27).** Nothing calls haptics and there is no
setting. The unused module, its tests and the `@capacitor/haptics` dependency
were removed for Android 0.4.19; adding haptics back means adding the plugin
again (it brings the `VIBRATE` permission) and choosing the moments anew.

## Tests

`tests/animation-*.test.ts` (Bun) cover the maths, tokens and gestures.
`tests/browser/animation.spec.ts` loads the modules in a test-only page
and checks transitions, interruption, reduced motion and that taps get through.
