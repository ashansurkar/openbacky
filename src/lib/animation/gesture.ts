// Pointer gestures: velocity, axis lock, rubber-banding and cancel. Release
// velocity goes straight into a spring: `spring.to({ y }, { velocity: { y: vy } })`.
// The maths at the top has no DOM so Bun tests can cover it.

/** Release velocity in px/s from the last 100 ms of samples. */
export class VelocityTracker {
  private samples: { t: number; x: number; y: number }[] = [];
  constructor(private window = 100) {}
  add(t: number, x: number, y = 0) {
    this.samples.push({ t, x, y });
    while (this.samples.length > 2 && t - this.samples[0].t > this.window) this.samples.shift();
  }
  reset() { this.samples = []; }
  velocity() {
    const first = this.samples[0], last = this.samples[this.samples.length - 1];
    const dt = last && first ? (last.t - first.t) / 1000 : 0;
    return dt > 0 ? { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt } : { x: 0, y: 0 };
  }
}

/** How far content moves when dragged `overshoot` px past an edge: resists more the further it goes, never past `dimension`. */
export const rubberband = (overshoot: number, dimension: number, constant = 0.55) =>
  Math.sign(overshoot) * (1 - 1 / (Math.abs(overshoot) * constant / dimension + 1)) * dimension;

/** `value` inside [min, max], rubber-banded beyond either edge. */
export function clampRubber(value: number, min: number, max: number, dimension: number, constant?: number) {
  if (value < min) return min + rubberband(value - min, dimension, constant);
  if (value > max) return max + rubberband(value - max, dimension, constant);
  return value;
}

/** Where a flick at `velocity` px/s would coast to, with scroll-like deceleration per millisecond. */
export const project = (value: number, velocity: number, deceleration = 0.998) => value + velocity / 1000 * deceleration / (1 - deceleration);

/** The detent nearest to where the release would coast, for sheets and drag-to-close. */
export function nearestDetent(detents: number[], value: number, velocity: number, deceleration?: number) {
  const landing = project(value, velocity, deceleration);
  return detents.reduce((best, detent) => Math.abs(detent - landing) < Math.abs(best - landing) ? detent : best, detents[0]);
}

/**
 * The item to settle on after a horizontal swipe of `offset` px from item `index`,
 * where each item is `size` px wide. A flick moves at most one item.
 */
export function pageTarget(index: number, offset: number, velocity: number, size: number, count: number) {
  const landing = project(offset, velocity, 0.99);
  const step = Math.abs(landing) > size / 2 || Math.abs(velocity) > 500 && Math.sign(velocity) === Math.sign(offset) ? -Math.sign(landing) : 0;
  return Math.min(count - 1, Math.max(0, index + step));
}

/** Pull to refresh: the shown offset for a pull and whether releasing now refreshes. */
export function pull(distance: number, threshold: number, limit = threshold * 2) {
  const offset = distance <= 0 ? 0 : clampRubber(distance, 0, threshold, limit - threshold);
  return { offset, armed: distance >= threshold };
}

/** A vertical scrubber position as a 0 to 1 fraction of its track. */
export const scrub = (clientY: number, top: number, height: number) => height > 0 ? Math.min(1, Math.max(0, (clientY - top) / height)) : 0;

export type Axis = 'x' | 'y' | 'free';
export type DragState = { x: number; y: number; dx: number; dy: number; vx: number; vy: number; event: PointerEvent };
export type DragEnd = DragState & { cancelled: boolean };
export type DragBounds = { minX?: number; maxX?: number; minY?: number; maxY?: number };
export type DragOptions = {
  /** `x` or `y` locks to that axis and lets the other one scroll; `free` tracks both. */
  axis?: Axis;
  /** Pixels before the axis locks and the drag begins. */
  threshold?: number;
  /** Where the content starts, so bounds and positions use content coordinates. */
  origin?: () => { x: number; y: number };
  /** Content limits; beyond them, the position rubber-bands. */
  bounds?: () => DragBounds;
  /** Return false to ignore a press, such as one on a scrolled list. */
  accept?: (event: PointerEvent) => boolean;
  start?: (state: DragState) => void;
  move?: (state: DragState) => void;
  end?: (state: DragEnd) => void;
};

/**
 * Tracks one pointer on `element`. It sets `touch-action` so the browser keeps the
 * other axis for scrolling, captures the pointer once the axis locks, and treats
 * pointercancel, lost capture or Escape as a cancel. Returns a function that detaches it.
 */
export function drag(element: HTMLElement, options: DragOptions) {
  const { axis = 'y', threshold = 6 } = options;
  const tracker = new VelocityTracker();
  let press: { id: number; x: number; y: number; origin: { x: number; y: number } } | undefined, locked = false, last: DragState | undefined;
  const previousTouchAction = element.style.touchAction;
  element.style.touchAction = axis === 'x' ? 'pan-y' : axis === 'y' ? 'pan-x' : 'none';

  const state = (event: PointerEvent): DragState => {
    const dx = axis === 'y' ? 0 : event.clientX - press!.x, dy = axis === 'x' ? 0 : event.clientY - press!.y;
    const bounds = options.bounds?.() ?? {}, size = Math.max(innerWidth, innerHeight) / 2;
    const x = clampRubber(press!.origin.x + dx, bounds.minX ?? -Infinity, bounds.maxX ?? Infinity, size);
    const y = clampRubber(press!.origin.y + dy, bounds.minY ?? -Infinity, bounds.maxY ?? Infinity, size);
    const velocity = tracker.velocity();
    return { x, y, dx, dy, vx: axis === 'y' ? 0 : velocity.x, vy: axis === 'x' ? 0 : velocity.y, event };
  };
  const finish = (cancelled: boolean, event?: PointerEvent) => {
    const current = press, final = locked && last ? { ...(event && !cancelled ? state(event) : last), ...(cancelled ? { vx: 0, vy: 0 } : {}), cancelled } : undefined;
    press = undefined; locked = false; last = undefined;
    tracker.reset();
    removeEventListener('keydown', onKey, true);
    if (current && element.hasPointerCapture?.(current.id)) element.releasePointerCapture(current.id);
    if (final) options.end?.(final);
  };
  const onDown = (event: PointerEvent) => {
    if (press || !event.isPrimary || event.button > 0 || options.accept?.(event) === false) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, origin: options.origin?.() ?? { x: 0, y: 0 } };
    tracker.reset(); tracker.add(event.timeStamp, event.clientX, event.clientY);
    addEventListener('keydown', onKey, true);
  };
  const onMove = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.id) return;
    tracker.add(event.timeStamp, event.clientX, event.clientY);
    if (!locked) {
      const dx = Math.abs(event.clientX - press.x), dy = Math.abs(event.clientY - press.y);
      if (Math.max(dx, dy) < threshold) return;
      if (axis === 'x' && dy > dx || axis === 'y' && dx > dy) { finish(true); return; }
      locked = true;
      element.setPointerCapture?.(event.pointerId);
      last = state(event);
      options.start?.(last);
    }
    last = state(event);
    options.move?.(last);
  };
  const onUp = (event: PointerEvent) => { if (press && event.pointerId === press.id) { tracker.add(event.timeStamp, event.clientX, event.clientY); finish(false, event); } };
  const onCancel = (event: PointerEvent) => { if (press && event.pointerId === press.id) finish(true); };
  // A touch starts captured to the child under the finger; moving capture to the element makes
  // that child lose it too, and the loss bubbles here. Only the element's own loss ends a drag.
  const onLostCapture = (event: PointerEvent) => { if (event.target === element) onCancel(event); };
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') finish(true); };

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onCancel);
  element.addEventListener('lostpointercapture', onLostCapture);
  return () => {
    finish(true);
    element.style.touchAction = previousTouchAction;
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onCancel);
    element.removeEventListener('lostpointercapture', onLostCapture);
  };
}
