// A generic Android phone around app footage: a thin graphite rim with a light edge, a black glass
// border, a status bar with a centred punch-hole camera, and power and volume keys. No brand and no
// notch: backup and gallery sharing are Android only, so the videos never show an iPhone. The status
// bar has no clock, so the frame adds no numbers to the picture.
//
// `width` × `height` is the footage area, the same size the scene gave its clip before, so app text
// stays the same size. `top` is where that clip used to start: the phone's top edge stays on the line
// the old 10 px ring had, so nothing above it moves. The status bar and rim push the footage down by
// about 54 px, so the phone's bottom runs off the frame, under the apps' own buttons.
import type {CSSProperties, ReactNode} from 'react';
import {ink} from './Hero';

export function PhoneFrame({left, top, width, height, children, style}: {left: number; top: number; width: number; height: number; children: ReactNode; style?: CSSProperties}) {
  const u = width / 675; // drawn for the hero's 675 px screen; smaller phones scale with it
  const rim = 6 * u, glass = 12 * u, edge = rim + glass, status = Math.round(46 * u), radius = 54 * u;
  const key = (y: number, h: number): CSSProperties => ({position: 'absolute', right: -4 * u, top: y * u, width: 5 * u, height: h * u, borderRadius: 3 * u, background: 'linear-gradient(90deg, #2b313c, #5d6677)'});
  return (
    <div style={{position: 'absolute', left: left - edge, top: top - 10 * u, width: width + edge * 2, height: height + status + edge * 2, ...style}}>
      <div style={key(250, 130)} />
      <div style={key(420, 80)} />
      <div style={{position: 'absolute', inset: 0, borderRadius: radius + edge, background: 'linear-gradient(150deg, #6a7385 0%, #3a414e 18%, #262b35 55%, #1d2129 100%)', boxShadow: `inset 0 0 0 ${1.5 * u}px rgb(255 255 255 / .22), 0 ${40 * u}px ${90 * u}px rgb(0 0 0 / .6)`}}>
        <div style={{position: 'absolute', inset: rim, borderRadius: radius + glass, background: '#050608', boxShadow: `inset 0 0 0 ${1 * u}px rgb(255 255 255 / .05)`}}>
          <div style={{position: 'absolute', inset: glass, borderRadius: radius, overflow: 'hidden', background: ink.bg}}>
            <StatusBar height={status} u={u} />
            <div style={{position: 'absolute', left: 0, top: status, width, height, overflow: 'hidden'}}>{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBar({height, u}: {height: number; u: number}) {
  const icon = {height: 20 * u, fill: ink.text, opacity: 0.88};
  return (
    <div style={{position: 'absolute', left: 0, right: 0, top: 0, height, background: ink.bg}}>
      <div style={{position: 'absolute', left: '50%', top: height / 2, width: 22 * u, height: 22 * u, marginLeft: -11 * u, marginTop: -11 * u, borderRadius: '50%', background: 'radial-gradient(circle at 38% 36%, #1c2433 0 18%, #030405 30%)', boxShadow: `0 0 0 ${2 * u}px #0a0c10`}} />
      <div style={{position: 'absolute', right: 40 * u, top: 0, height, display: 'flex', alignItems: 'center', gap: 9 * u}}>
        <svg viewBox="0 0 20 20" style={icon}><path d="M10 17.5 1 6.6a14 14 0 0 1 18 0Z" /></svg>
        <svg viewBox="0 0 20 20" style={icon}><path d="M18 2v16H2Z" /></svg>
        <svg viewBox="0 0 30 20" style={{...icon, height: 18 * u}}><rect x="1" y="3" width="25" height="14" rx="4" fill="none" stroke={ink.text} strokeWidth="2" /><rect x="4" y="6" width="16" height="8" rx="1.5" /><rect x="27" y="7.5" width="2.5" height="5" rx="1" /></svg>
      </div>
    </div>
  );
}
