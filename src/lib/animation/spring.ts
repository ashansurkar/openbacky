// Interruptible springs. `SpringValue` drives numbers through the shared frame
// loop; `ElementSpring` drives an element through the Web Animations API. Both keep
// velocity when retargeted, so a new tap or a released finger never makes a jump.
import { onFrame, prefersReducedMotion } from './frames';
import { settleTime, solveSpring, type SpringConfig } from './spring-math';
import { tokenSpring, type MotionToken } from './tokens';

export type Values = Record<string, number>;
export type SpringSource = MotionToken | SpringConfig;
export type SpringOptions = { spring?: SpringSource; velocity?: Values };

const configFor = (source: SpringSource) => typeof source === 'string' ? tokenSpring(source) : source;
const fadeSpring = tokenSpring('fade-fast');

type Track = { to: number; at: (t: number) => [number, number]; duration: number };

abstract class SpringCore<V extends Values> {
  protected tracks = new Map<string, Track>();
  protected origin: V;
  protected current: V;
  protected speed: Values = {};
  private settle?: (settled: boolean) => void;

  constructor(initial: V, protected spring: SpringSource = 'space') { this.current = { ...initial }; this.origin = { ...initial }; }

  /** Seconds since the running move began. */
  protected abstract elapsed(): number;
  /** Starts the running move, which lasts `duration` seconds. */
  protected abstract play(duration: number): void;
  /** Stops playback without changing what is shown. */
  protected abstract halt(): void;
  /** Shows `values` immediately. */
  protected abstract render(values: V, velocity: Values): void;

  get value(): V { this.sync(); return { ...this.current }; }
  get velocity(): Values { this.sync(); return { ...this.speed }; }
  get animating() { return this.tracks.size > 0; }

  /** Recomputes the current value and velocity from the closed form. */
  protected sync(t = this.elapsed()) {
    for (const [key, track] of this.tracks) {
      const [position, speed] = t >= track.duration ? [track.to, 0] : track.at(t);
      (this.current as Values)[key] = position; this.speed[key] = speed;
    }
  }

  /** Springs towards `target`, starting from wherever the last move is now and at its speed. */
  to(target: Partial<V>, { spring = this.spring, velocity = {} }: SpringOptions = {}): Promise<boolean> {
    this.sync();
    this.halt();
    this.resolve(false);
    this.origin = { ...this.current };
    const config = configFor(spring), reduced = prefersReducedMotion(), next = new Map<string, Track>();
    const goals: Values = {};
    for (const [key, track] of this.tracks) goals[key] = track.to;
    Object.assign(goals, target);
    for (const [key, to] of Object.entries(goals)) {
      const from = (this.current as Values)[key] ?? to, speed = velocity[key] ?? this.speed[key] ?? 0;
      if (reduced && key !== 'opacity') { (this.current as Values)[key] = to; this.speed[key] = 0; continue; }
      const used = reduced ? fadeSpring : config, duration = settleTime(used, from, to, speed);
      if (duration > 0) next.set(key, { to, duration, at: solveSpring(used, from, to, speed) });
      else { (this.current as Values)[key] = to; this.speed[key] = 0; }
    }
    this.tracks = next;
    if (!next.size) { this.render(this.current, this.speed); return Promise.resolve(true); }
    const done = new Promise<boolean>((resolve) => { this.settle = resolve; });
    this.play(Math.max(...[...next.values()].map((track) => track.duration)));
    return done;
  }

  /** Heads back to where the running (or last) move started, keeping momentum. */
  reverse(options?: SpringOptions) { return this.to({ ...this.origin }, options); }

  /** Moves straight to `target` with no animation. */
  jump(target: Partial<V>) {
    this.sync(); this.halt();
    this.tracks.clear();
    Object.assign(this.current, target);
    this.speed = {};
    this.render(this.current, this.speed);
    this.resolve(false);
  }

  /** Freezes where it is now. */
  stop() { this.jump({}); }

  /** Called by drivers when the move reaches its end. */
  protected complete() {
    this.sync(Infinity);
    this.tracks.clear();
    this.speed = {};
    this.render(this.current, this.speed);
    this.resolve(true);
  }

  private resolve(settled: boolean) { const settle = this.settle; this.settle = undefined; settle?.(settled); }
}

/** A set of numbers springing together on the frame loop, for gestures and custom drawing. */
export class SpringValue<V extends Values> extends SpringCore<V> {
  private time = 0;
  private cancel?: () => void;

  constructor(initial: V, private onUpdate?: (value: V, velocity: Values) => void, spring: SpringSource = 'space') { super(initial, spring); }

  protected elapsed() { return this.time; }
  protected halt() { this.cancel?.(); this.cancel = undefined; }
  protected render(values: V, velocity: Values) { this.onUpdate?.({ ...values }, { ...velocity }); }
  protected play(duration: number) {
    this.time = 0;
    this.cancel = onFrame((dt) => {
      this.time += dt;
      if (this.time >= duration) { this.cancel = undefined; this.complete(); return false; }
      this.sync();
      this.render(this.current, this.speed);
    });
  }
}

/** Element values the engine can move. Only transform, opacity, clip-path and filter change. */
export type MotionStyle = Partial<Record<typeof motionKeys[number], number>>;
export const motionKeys = ['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate', 'opacity', 'blur', 'clipTop', 'clipRight', 'clipBottom', 'clipLeft', 'clipRadius'] as const;
const neutral: Required<MotionStyle> = { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotate: 0, opacity: 1, blur: 0, clipTop: 0, clipRight: 0, clipBottom: 0, clipLeft: 0, clipRadius: 0 };
export const animatedProperties = ['transform', 'opacity', 'clip-path', 'filter'] as const;

/** CSS for motion values. Throws on anything outside the cheap-property allow-list. */
export function motionStyle(values: MotionStyle) {
  for (const key of Object.keys(values)) if (!(key in neutral)) throw new TypeError(`Animation cannot move "${key}"; only transform, opacity, clip-path and filter are allowed.`);
  const v = { ...neutral, ...values }, has = (...keys: string[]) => keys.some((key) => key in values);
  const style: Partial<Record<typeof animatedProperties[number], string>> = {};
  if (has('x', 'y', 'scale', 'scaleX', 'scaleY', 'rotate')) style.transform = `translate3d(${v.x}px, ${v.y}px, 0) scale(${v.scale * v.scaleX}, ${v.scale * v.scaleY}) rotate(${v.rotate}deg)`;
  if (has('opacity')) style.opacity = String(Math.min(1, Math.max(0, v.opacity)));
  if (has('blur')) style.filter = `blur(${Math.max(0, v.blur)}px)`;
  if (has('clipTop', 'clipRight', 'clipBottom', 'clipLeft', 'clipRadius')) style['clip-path'] = `inset(${v.clipTop}px ${v.clipRight}px ${v.clipBottom}px ${v.clipLeft}px round ${Math.max(0, v.clipRadius)}px)`;
  return style;
}

const keyframe = (style: ReturnType<typeof motionStyle>) => {
  const frame: Keyframe = {};
  for (const [property, value] of Object.entries(style)) frame[property === 'clip-path' ? 'clipPath' : property] = value;
  return frame;
};

/**
 * Springs an element with the Web Animations API. Keyframes are sampled from the
 * closed form, so the browser runs the move off the main thread; an interruption
 * reads the exact position and speed back from the same formula.
 */
export class ElementSpring extends SpringCore<MotionStyle> {
  private animation?: Animation;

  constructor(readonly element: Element, initial: MotionStyle = {}, spring: SpringSource = 'space') { super(initial, spring); }

  protected elapsed() { return this.animation ? Number(this.animation.currentTime ?? 0) / 1000 : 0; }
  protected halt() { const animation = this.animation; this.animation = undefined; if (animation) { this.write(this.current); animation.cancel(); } }
  protected render(values: MotionStyle) { this.write(values); }

  protected play(duration: number) {
    const steps = Math.max(2, Math.ceil(duration * 60)), frames: Keyframe[] = [];
    for (let index = 0; index <= steps; index++) {
      const t = duration * index / steps, values: MotionStyle = { ...this.current };
      for (const [key, track] of this.tracks) (values as Values)[key] = index === steps ? track.to : track.at(t)[0];
      frames.push({ ...keyframe(motionStyle(values)), offset: index / steps });
    }
    const animation = this.element.animate(frames, { duration: duration * 1000, easing: 'linear', fill: 'forwards' });
    this.animation = animation;
    animation.finished.then(() => { if (this.animation === animation) { this.animation = undefined; this.complete(); animation.cancel(); } }, () => {});
  }

  private write(values: MotionStyle) {
    const style = (this.element as HTMLElement).style;
    if (style) for (const [property, value] of Object.entries(motionStyle(values))) style.setProperty(property, value);
  }

  /** Removes every inline style this spring wrote. */
  clear() {
    this.halt();
    this.tracks.clear();
    const style = (this.element as HTMLElement).style;
    if (style) for (const property of animatedProperties) style.removeProperty(property);
  }
}

/** Springs `element` from `from` to `to`; resolves true when it settles, false when interrupted. */
export function springTo(element: Element, from: MotionStyle, to: MotionStyle, options?: SpringOptions) {
  const spring = new ElementSpring(element, from, options?.spring);
  spring.jump(from);
  return { spring, finished: spring.to(to, options) };
}
