// Scroll-linked effects: a header that condenses and a rail shown while scrolling.
// Scroll timelines never finish, so these animations carry the id `scroll-linked`
// and `animationsSettled` leaves them out.
import { onFrame } from './frames';

export type ScrollEffect = { destroy(): void };
export type ScrollLinkedOptions = {
  /** The scrolling element; defaults to the page. */
  source?: Element | null;
  /** Scroll offsets (px) where the effect starts and ends; `end` defaults to the full scroll range. */
  start?: number;
  end?: number;
  /** Called with 0 to 1 as the user scrolls, for state that CSS cannot express. */
  onProgress?: (progress: number) => void;
};

export const scrollLinkedId = 'scroll-linked';
const allowed = new Set(['transform', 'opacity', 'clipPath', 'filter', 'offset', 'easing', 'composite']);

export const supportsScrollTimeline = () => typeof ScrollTimeline !== 'undefined';

/**
 * Plays `keyframes` on `element` as the source scrolls. Uses a scroll timeline where
 * the browser has one; otherwise a paused animation seeked from a passive scroll
 * listener once per frame. Only transform, opacity, clip-path and filter may move.
 */
export function scrollLinked(element: Element, keyframes: Keyframe[], options: ScrollLinkedOptions = {}): ScrollEffect {
  for (const frame of keyframes) for (const key of Object.keys(frame)) if (!allowed.has(key)) throw new TypeError(`Scroll effects cannot move "${key}".`);
  const scroller = options.source ?? document.scrollingElement ?? document.documentElement;
  const target: EventTarget = scroller === document.scrollingElement ? window : scroller;
  const start = options.start ?? 0;
  const progress = () => {
    const end = options.end ?? scroller.scrollHeight - scroller.clientHeight;
    return end > start ? Math.min(1, Math.max(0, (scroller.scrollTop - start) / (end - start))) : 0;
  };
  let animation: Animation, stop: (() => void) | undefined;
  if (supportsScrollTimeline()) {
    const range = options.end === undefined ? {} : { rangeStart: `${start}px`, rangeEnd: `${options.end}px` };
    animation = element.animate(keyframes, { timeline: new ScrollTimeline({ source: scroller, axis: 'block' }), fill: 'both', ...range } as KeyframeAnimationOptions);
  } else {
    animation = element.animate(keyframes, { duration: 1000, fill: 'both' });
    animation.pause();
  }
  animation.id = scrollLinkedId;
  (element as HTMLElement).dataset && ((element as HTMLElement).dataset.scrollLinked = '');
  const fallback = !supportsScrollTimeline();
  const update = () => { const value = progress(); if (fallback) animation.currentTime = value * 1000; options.onProgress?.(value); };
  const onScroll = () => { if (!stop) stop = onFrame(() => { stop = undefined; update(); return false; }); };
  if (fallback || options.onProgress) { target.addEventListener('scroll', onScroll, { passive: true }); update(); }
  return {
    destroy() {
      target.removeEventListener('scroll', onScroll);
      stop?.();
      animation.cancel();
      delete (element as HTMLElement).dataset?.scrollLinked;
    },
  };
}

/** Condenses a header over the first `distance` px of scroll, using the caller's keyframes. */
export const condenseHeader = (header: Element, keyframes: Keyframe[], { distance = 96, ...options }: Omit<ScrollLinkedOptions, 'start' | 'end'> & { distance?: number } = {}) =>
  scrollLinked(header, keyframes, { ...options, start: 0, end: distance });

/**
 * Sets `data-scrolling` on `rail` while the source scrolls and for `idle` ms after,
 * so CSS can fade it in and out. Uses `scrollend` where available.
 */
export function showWhileScrolling(rail: HTMLElement, { source, idle = 1200 }: { source?: Element | null; idle?: number } = {}): ScrollEffect {
  const scroller = source ?? document.scrollingElement ?? document.documentElement;
  const target: EventTarget = scroller === document.scrollingElement ? window : scroller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const hide = () => { clearTimeout(timer); timer = setTimeout(() => delete rail.dataset.scrolling, idle); };
  const onScroll = () => { if (!('scrolling' in rail.dataset)) rail.dataset.scrolling = ''; hide(); };
  target.addEventListener('scroll', onScroll, { passive: true });
  target.addEventListener('scrollend', hide);
  return { destroy() { clearTimeout(timer); target.removeEventListener('scroll', onScroll); target.removeEventListener('scrollend', hide); delete rail.dataset.scrolling; } };
}

/** Resolves when every finite animation under `root` has finished, ignoring scroll-linked ones. */
export function animationsSettled(root: Document | Element = document) {
  const animations = (root instanceof Document ? root.getAnimations() : root.getAnimations({ subtree: true }))
    .filter((animation) => animation.id !== scrollLinkedId && animation.timeline === document.timeline && animation.playState === 'running');
  return Promise.all(animations.map((animation) => animation.finished.catch(() => {}))).then(() => {});
}
