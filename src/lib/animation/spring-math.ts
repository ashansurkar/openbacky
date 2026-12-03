// Analytic damped spring with unit mass. No DOM, so it runs in Bun tests.

export type SpringConfig = { stiffness: number; damping: number };
export type SpringFeel = { duration: number; bounce: number };

/**
 * Perceived duration (seconds) and bounce (-1 to 1) to stiffness and damping,
 * the mapping current platform design systems use. Bounce 0 is critically damped;
 * a negative bounce is overdamped.
 */
export function springFor({ duration, bounce }: SpringFeel): SpringConfig {
  const omega = 2 * Math.PI / duration;
  const damping = bounce >= 0 ? 4 * Math.PI * (1 - bounce) / duration : 4 * Math.PI / (duration * (1 + bounce));
  return { stiffness: omega * omega, damping };
}

/** Damping ratio: below 1 overshoots, 1 is critical. */
export const dampingRatio = ({ stiffness, damping }: SpringConfig) => damping / (2 * Math.sqrt(stiffness));

/** Fraction of the distance a move from rest overshoots its target. */
export function overshoot(spring: SpringConfig) {
  const zeta = dampingRatio(spring);
  return zeta >= 1 ? 0 : Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
}

/**
 * Closed-form position and velocity at `t` seconds for a spring released at
 * `from` with `velocity` (units per second) towards `to`. Works in absolute units,
 * so retargeting to the current position with a velocity is well defined.
 */
export function solveSpring(spring: SpringConfig, from: number, to: number, velocity = 0): (t: number) => [number, number] {
  const omega = Math.sqrt(spring.stiffness), zeta = dampingRatio(spring), x0 = from - to, v0 = velocity;
  if (zeta < 1 - 1e-9) {
    const decay = zeta * omega, wd = omega * Math.sqrt(1 - zeta * zeta), a = x0, b = (v0 + decay * a) / wd;
    return (t) => {
      const e = Math.exp(-decay * t), cos = Math.cos(wd * t), sin = Math.sin(wd * t);
      return [to + e * (a * cos + b * sin), e * ((b * wd - decay * a) * cos - (a * wd + decay * b) * sin)];
    };
  }
  if (zeta <= 1 + 1e-9) {
    const b = v0 + omega * x0;
    return (t) => {
      const e = Math.exp(-omega * t);
      return [to + e * (x0 + b * t), e * (b - omega * (x0 + b * t))];
    };
  }
  const root = omega * Math.sqrt(zeta * zeta - 1), r1 = -zeta * omega + root, r2 = -zeta * omega - root;
  const c2 = (v0 - r1 * x0) / (r2 - r1), c1 = x0 - c2;
  return (t) => {
    const e1 = Math.exp(r1 * t), e2 = Math.exp(r2 * t);
    return [to + c1 * e1 + c2 * e2, r1 * c1 * e1 + r2 * c2 * e2];
  };
}

/**
 * Seconds until the spring stays within 0.1% of the distance (or of the move its
 * velocity implies) and nearly still. CSS durations and the JS engine both use it.
 */
export function settleTime(spring: SpringConfig, from: number, to: number, velocity = 0) {
  const omega = Math.sqrt(spring.stiffness);
  const scale = Math.max(Math.abs(from - to), Math.abs(velocity) / omega);
  if (scale < 1e-6) return 0;
  const at = solveSpring(spring, from, to, velocity), step = 1 / 600;
  let last = 0;
  for (let t = step; t < 20; t += step) {
    const [position, speed] = at(t);
    if (Math.abs(position - to) > scale * 1e-3 || Math.abs(speed) > scale * omega * 1e-3) last = t;
    else if (t - last > 0.25) break;
  }
  return Math.ceil((last + step) * 1000) / 1000;
}
