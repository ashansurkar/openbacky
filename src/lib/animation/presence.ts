// Enter and exit for sheets, menus, toasts and popovers. Where the browser has
// `@starting-style` and `transition-behavior: allow-discrete`, `animation.css` does
// the work and interrupted transitions reverse in place; otherwise the spring engine
// runs the same moves. The element is `display: none` while closed either way.
import { prefersReducedMotion } from './frames';
import { ElementSpring, type MotionStyle } from './spring';

export type PresenceKind = 'sheet' | 'menu' | 'toast' | 'popover';

/** Closed-state values for the spring fallback; `animation.css` mirrors them. */
const closed: Record<PresenceKind, (element: HTMLElement) => MotionStyle> = {
  sheet: (element) => ({ y: element.offsetHeight || innerHeight, opacity: 1 }),
  menu: () => ({ y: -4, scale: 0.96, opacity: 0 }),
  toast: () => ({ y: 16, scale: 0.98, opacity: 0 }),
  popover: () => ({ scale: 0.96, opacity: 0 }),
};
const open: MotionStyle = { x: 0, y: 0, scale: 1, opacity: 1 };

export const supportsCssPresence = () =>
  typeof CSS !== 'undefined' && CSS.supports('transition-behavior: allow-discrete') && typeof window !== 'undefined' && 'CSSStartingStyleRule' in window;

const springs = new WeakMap<HTMLElement, ElementSpring>();
const pending = new WeakMap<HTMLElement, () => void>();
const prepared = new WeakSet<HTMLElement>();

/** Prepares `element` (closed unless `data-open` is set). Call once when it mounts, before the first `present`. */
export function presence(element: HTMLElement, kind: PresenceKind) {
  element.dataset.presence = kind;
  if (supportsCssPresence()) element.dataset.presenceCss = '';
  prepared.add(element);
}

/**
 * Shows or hides `element`. Resolves true when the move finishes and false when a
 * later call interrupts it, so callers unmount only after a finished exit.
 */
export function present(element: HTMLElement, show: boolean, kind = (element.dataset.presence ?? 'popover') as PresenceKind): Promise<boolean> {
  pending.get(element)?.();
  if (!prepared.has(element) || element.dataset.presence !== kind) {
    presence(element, kind);
    // @starting-style only applies after a rendered closed frame, so an element not
    // prepared at mount opens one frame late.
    if ('presenceCss' in element.dataset) return new Promise((resolve) => {
      let waiting = true;
      pending.set(element, () => { waiting = false; resolve(false); });
      requestAnimationFrame(() => setTimeout(() => { if (waiting) { pending.delete(element); present(element, show, kind).then(resolve); } }));
    });
  }
  if (show === ('open' in element.dataset) && !('closing' in element.dataset)) return Promise.resolve(true);
  if ('presenceCss' in element.dataset) return cssPresence(element, show);

  const spring = springs.get(element) ?? new ElementSpring(element, show ? closed[kind](element) : open, kind === 'sheet' ? 'space' : 'space-fast');
  springs.set(element, spring);
  if (show) {
    const fresh = !spring.animating && !('closing' in element.dataset);
    delete element.dataset.closing;
    element.dataset.open = '';
    if (fresh) spring.jump(prefersReducedMotion() && kind === 'sheet' ? { y: 0, opacity: 0 } : closed[kind](element));
  } else {
    element.dataset.closing = '';
    delete element.dataset.open;
  }
  const target = show ? open : prefersReducedMotion() && kind === 'sheet' ? { opacity: 0 } : closed[kind](element);
  return spring.to(target).then((settled) => {
    if (settled && !show) { delete element.dataset.closing; spring.clear(); }
    if (settled && show) spring.clear();
    return settled;
  });
}

function cssPresence(element: HTMLElement, show: boolean) {
  if (show) element.dataset.open = ''; else delete element.dataset.open;
  // CSS transitions show up in getAnimations(), including the discrete display one.
  void getComputedStyle(element).display;
  const running = element.getAnimations().filter((animation) => typeof CSSTransition !== 'undefined' && animation instanceof CSSTransition);
  return new Promise<boolean>((resolve) => {
    let open = true;
    const finish = (settled: boolean) => { if (!open) return; open = false; pending.delete(element); resolve(settled); };
    pending.set(element, () => finish(false));
    Promise.allSettled(running.map((animation) => animation.finished)).then(() => finish(true));
  });
}
