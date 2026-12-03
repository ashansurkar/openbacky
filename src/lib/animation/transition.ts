// Shared-element transitions over the View Transitions API, with a spring FLIP
// fallback. Any tap, key or wheel skips straight to the end, and a tap that the
// transition overlay caught is delivered to the element under the finger.
import { prefersReducedMotion } from './frames';
import { ElementSpring, type SpringSource } from './spring';

export type Direction = 'forward' | 'back' | 'sideways' | 'none';
export type SharedElements = Record<string, Element | null | undefined>;
export type SharedTransitionOptions = {
  /** Which way the page moves; sets `data-transition` on `<html>` while it runs. */
  direction?: Direction;
  /** Named elements in the current view, such as `{ photo: thumbnail }`. */
  from?: SharedElements;
  /** Named elements once `update` has run, such as `{ photo: viewerImage }`. */
  to?: () => SharedElements;
  /** Without View Transitions, this element slides by direction. */
  root?: Element | null;
  spring?: SpringSource;
  /** Skips anything still running after this many milliseconds. */
  timeout?: number;
};
export type SharedTransition = { updated: Promise<void>; finished: Promise<void>; skip(): void };

type ViewTransitionLike = { finished: Promise<void>; ready: Promise<void>; updateCallbackDone: Promise<void>; skipTransition(): void };
type StartViewTransition = (options: (() => Promise<void>) | { update: () => Promise<void>; types: string[] }) => ViewTransitionLike;

const userActions = ['pointerdown', 'keydown', 'wheel'] as const;
let running: SharedTransition | undefined;

/** A view-transition-name from any string. */
export const transitionName = (name: string) => 'ob-' + name.replace(/[^a-zA-Z0-9_-]/g, '-');

const supportsTypes = () => typeof ViewTransition !== 'undefined' && 'types' in ViewTransition.prototype;

function rename(elements: SharedElements, named: boolean) {
  for (const [name, element] of Object.entries(elements)) {
    const style = (element as HTMLElement | null)?.style;
    if (!style) continue;
    if (named) style.setProperty('view-transition-name', transitionName(name));
    else style.removeProperty('view-transition-name');
  }
}

/**
 * While a view transition runs, every hit lands on `<html>` (touch pointers stay
 * captured there too), so a tap loses its click. After the skip, this hit-tests
 * the tap point and sends that element the click the browser would have, when the
 * pointer barely moved. The event keeps its real target, such as an icon's path.
 */
function retargetTap(down: PointerEvent) {
  const root = document.documentElement;
  if (down.target !== root) return;
  let point: { x: number; y: number } | undefined;
  const up = (event: PointerEvent) => { if (event.pointerId === down.pointerId && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 10) point = { x: event.clientX, y: event.clientY }; };
  const click = (event: MouseEvent) => {
    done();
    const target = point && event.target === root ? document.elementFromPoint(point.x, point.y) : null;
    if (!target || target === root) return;
    event.stopImmediatePropagation();
    if (target instanceof HTMLElement && target.matches('input,textarea,select,[contenteditable="true"]')) target.focus();
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, clientX: point!.x, clientY: point!.y, button: 0, detail: 1, view: window }));
  };
  const done = () => { clearTimeout(timer); removeEventListener('pointerup', up, true); removeEventListener('click', click, true); };
  const timer = setTimeout(done, 1000);
  addEventListener('pointerup', up, true);
  addEventListener('click', click, true);
}

/**
 * Runs `update` (which changes the DOM) as a transition. `updated` settles once the
 * DOM has changed; `finished` always resolves, even when skipped or failed.
 */
export function sharedTransition(update: () => void | Promise<void>, options: SharedTransitionOptions = {}): SharedTransition {
  running?.skip();
  const { direction = 'none', from = {}, to = () => ({}), timeout = 2000 } = options;
  const root = document.documentElement;
  let skip = () => {}, after: SharedElements = {};
  const listen = (on: boolean) => { for (const type of userActions) (on ? addEventListener : removeEventListener)(type, onAction, { capture: true }); };
  let native = false;
  const onAction = (event: Event) => { if (native && event.type === 'pointerdown') retargetTap(event as PointerEvent); handle.skip(); };
  const cleanup = () => {
    clearTimeout(timer); listen(false);
    rename(from, false); rename(after, false);
    if (running === handle) { running = undefined; delete root.dataset.transition; }
  };
  const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition;

  let updated: Promise<void>, finished: Promise<void>;
  delete root.dataset.transition;
  if (prefersReducedMotion() || (!start && !Object.keys(from).length && !options.root)) {
    updated = Promise.resolve().then(update);
    finished = updated.then(() => {}, () => {});
  } else if (start) {
    native = true;
    root.dataset.transition = direction;
    rename(from, true);
    const run = async () => {
      rename(from, false);
      await update();
      after = to();
      rename(after, true);
    };
    let transition: ViewTransitionLike;
    try { transition = supportsTypes() ? start.call(document, { update: run, types: [direction] }) : start.call(document, run); }
    catch { transition = start.call(document, run); }
    skip = () => transition.skipTransition();
    transition.ready.catch(() => {});
    updated = transition.updateCallbackDone;
    finished = transition.finished.catch(() => {});
  } else {
    // Fallback: measure, update, then spring each new element out of its old box.
    const boxes = new Map(Object.entries(from).flatMap(([name, element]) => element ? [[name, element.getBoundingClientRect()] as const] : []));
    const springs: ElementSpring[] = [];
    skip = () => { for (const spring of springs) spring.jump({ x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 1 }); };
    updated = Promise.resolve().then(update);
    finished = updated.then(async () => {
      after = to();
      const moves: Promise<boolean>[] = [];
      for (const [name, element] of Object.entries(after)) {
        const box = boxes.get(name);
        if (!element || !box) continue;
        const now = element.getBoundingClientRect();
        if (!now.width || !now.height) continue;
        (element as HTMLElement).style.transformOrigin = '0 0';
        const spring = new ElementSpring(element, {}, options.spring ?? 'space');
        spring.jump({ x: box.left - now.left, y: box.top - now.top, scaleX: box.width / now.width, scaleY: box.height / now.height });
        springs.push(spring);
        moves.push(spring.to({ x: 0, y: 0, scaleX: 1, scaleY: 1 }));
      }
      if (options.root && direction !== 'none') {
        const spring = new ElementSpring(options.root, {}, options.spring ?? 'space'), shift = direction === 'forward' ? 24 : direction === 'back' ? -24 : 0;
        spring.jump({ x: shift, opacity: 0, scale: direction === 'sideways' ? 0.98 : 1 });
        springs.push(spring);
        moves.push(spring.to({ x: 0, opacity: 1, scale: 1 }));
      }
      await Promise.all(moves);
    }, () => {}).finally(() => {
      for (const spring of springs) { spring.clear(); (spring.element as HTMLElement).style.removeProperty('transform-origin'); }
    });
  }

  listen(true);
  const timer = setTimeout(() => handle.skip(), timeout);
  const handle: SharedTransition = { updated, finished: finished.finally(cleanup), skip: () => skip() };
  updated.catch(() => {});
  running = handle;
  return handle;
}
