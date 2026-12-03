// The single source for motion tokens. `tokens.css` is generated from this file:
// UPDATE_TOKENS=1 bun test tests/animation-tokens.test.ts
import { settleTime, solveSpring, springFor, type SpringConfig } from './spring-math';

/** Springs by perceived duration (seconds) and bounce, as in docs/UI_UPGRADE_PLAN.md (Motion). */
export const motionTokens = {
  'space-fast': { duration: 0.35, bounce: 0.15 },
  space: { duration: 0.5, bounce: 0.2 },
  'space-slow': { duration: 0.7, bounce: 0.15 },
  // A photo growing from its tile to full screen: quick, with no overshoot on a large picture.
  open: { duration: 0.45, bounce: 0 },
  'fade-fast': { duration: 0.15, bounce: 0 },
  fade: { duration: 0.25, bounce: 0 },
  reward: { duration: 0.45, bounce: 0.4 },
} as const;

export type MotionToken = keyof typeof motionTokens;
export const tokenNames = Object.keys(motionTokens) as MotionToken[];

/** Stiffness and damping the JavaScript spring uses for a token. */
export const tokenSpring = (token: MotionToken): SpringConfig => springFor(motionTokens[token]);

/** Seconds until a 0 to 1 move from rest settles; also the CSS duration. */
export const tokenSettle = (token: MotionToken) => settleTime(tokenSpring(token), 0, 1, 0);

const round = (value: number, places = 3) => +value.toFixed(places);

/** The token's normalised curve, one sample per frame at 60 fps, ending exactly on 1. */
export function tokenCurve(token: MotionToken) {
  const spring = tokenSpring(token), duration = tokenSettle(token), solution = solveSpring(spring, 0, 1, 0);
  const steps = Math.max(2, Math.ceil(duration * 60));
  return Array.from({ length: steps + 1 }, (_, index) => index === steps ? 1 : round(solution(duration * index / steps)[0]));
}

export const linearEasing = (token: MotionToken) => `linear(${tokenCurve(token).join(', ')})`;

// Unit cubic Bézier used only where linear() is unsupported.
function bezierAt(x1: number, y1: number, x2: number, y2: number, x: number) {
  const sample = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0, high = 1, t = x;
  for (let index = 0; index < 24; index++) { t = (low + high) / 2; if (sample(x1, x2, t) < x) low = t; else high = t; }
  return sample(y1, y2, t);
}

/** The closest `cubic-bezier()` to the spring curve on a coarse grid; starts at rest like the spring, and fades never overshoot. */
export function bezierFallback(token: MotionToken) {
  const curve = tokenCurve(token), last = curve.length - 1, lift = motionTokens[token].bounce > 0 ? 20 : 0;
  let best = { error: Infinity, value: [0, 0, 0, 1] };
  for (let a = 0; a <= 20; a++) for (let b = 0; b <= 20; b++) for (let c = 0; c <= lift; c++) {
    const value = [a / 20, 0, b / 20, 1 + c / 20];
    let error = 0;
    for (let index = 1; index < last; index += 2) error += (bezierAt(value[0], value[1], value[2], value[3], index / last) - curve[index]) ** 2;
    if (error < best.error) best = { error, value };
  }
  return `cubic-bezier(${best.value.map((value) => round(value, 2)).join(', ')})`;
}

/** The committed contents of `tokens.css`. */
export function tokensCss() {
  const durations = tokenNames.map((name) => `  --spring-${name}-duration: ${Math.round(tokenSettle(name) * 1000)}ms;`);
  const fallbacks = tokenNames.map((name) => `  --spring-${name}: ${bezierFallback(name)};`);
  const springs = tokenNames.map((name) => `    --spring-${name}: ${linearEasing(name)};`);
  return [
    '/* Generated from src/lib/animation/tokens.ts; do not edit. Refresh with',
    '   UPDATE_TOKENS=1 bun test tests/animation-tokens.test.ts */',
    ':root {', ...durations, ...fallbacks, '}',
    '@supports (transition-timing-function: linear(0, 1)) {', '  :root {', ...springs, '  }', '}', '',
  ].join('\n');
}
