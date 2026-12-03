// One shared requestAnimationFrame loop. It stops while the page is hidden and
// resumes without counting the hidden time, so springs never jump on return.

export type FrameCallback = (dt: number, now: number) => boolean | void;

const callbacks = new Set<FrameCallback>();
let handle = 0, last = 0, listening = false;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function tick(now: number) {
  handle = 0;
  const dt = last ? Math.min(now - last, 100) / 1000 : 1 / 60;
  last = now;
  for (const callback of [...callbacks]) if (callback(dt, now) === false) callbacks.delete(callback);
  schedule();
}

function schedule() {
  if (handle || !callbacks.size || hidden() || typeof requestAnimationFrame !== 'function') { if (!callbacks.size) last = 0; return; }
  handle = requestAnimationFrame(tick);
}

function visibility() {
  if (hidden()) { if (handle) cancelAnimationFrame(handle); handle = 0; }
  last = 0;
  schedule();
}

/** Runs `callback` every frame until it returns false or the returned stop function is called. */
export function onFrame(callback: FrameCallback) {
  if (!listening && typeof document !== 'undefined') { document.addEventListener('visibilitychange', visibility); listening = true; }
  callbacks.add(callback);
  schedule();
  return () => { callbacks.delete(callback); };
}

/** Whether the system asks for reduced motion. Checked when each animation starts. */
export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
