import {useEffect, useState, type CSSProperties, type ReactNode} from 'react';
import {AbsoluteFill, Audio, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig, continueRender, delayRender} from 'remotion';
import {chunks, fps, hero, type Scene} from './hero-scenes';

// Dark ink and coral, from src/daylight.css.
export const ink = {bg: '#0e1016', shell: '#161b25', surface: '#171a22', text: '#f1eeea', muted: '#a7adb8', line: '#272b35', coral: '#ff8566'};
const font = 'Archivo, system-ui, sans-serif';

export function useFonts() {
  const [handle] = useState(() => delayRender('Archivo'));
  useEffect(() => {
    const faces = ['fonts/archivo-latin-standard-normal.woff2', 'fonts/archivo-latin-ext-standard-normal.woff2'].map(
      (file) => new FontFace('Archivo', `url(${staticFile(file)}) format('woff2')`, {weight: '100 900'}),
    );
    Promise.all(faces.map((face) => face.load())).then((loaded) => {
      loaded.forEach((face) => (document.fonts as unknown as {add(face: FontFace): void}).add(face));
      continueRender(handle);
    });
  }, [handle]);
}

const photo = (slot: string) => staticFile('photos/' + ({
  R1: 'R1-faded-for-restore.jpg', A1: 'A1-nci-cfGG0niafjc.jpg', A2: 'A2-annaacurcan-8wnAc8iuDNU.jpg', A3: 'A3-paige_cody-bdse1gz3EPg.jpg',
  A4: 'A4-minigirl-L4nwL3195U0.jpg', A5: 'A5-geniequo-Z-6CM10ecV0.jpg', A6: 'A6-dari_lli-SWOMualft48.jpg', A7: 'A7-silverkblack-LLNFZ6yrUIY.jpg',
  A8: 'A8-goian-PAykYb-8Er8.jpg', A9: 'A9-lucasleonelsuarez-S-wsIAxQ7bU.jpg', A10: 'A10-suicide_chewbacca-fJO8Wv5rrQU.jpg',
  A11: 'A11-gurysimrat-DrjnRrF0Q_U.jpg', A12: 'A12-ladyufoma001-bal2WGXn6cg.jpg', A13: 'A13-rruprrup-CBIl9onz4Nc.jpg', C1: 'C1-seljansalim-qfnwhjl3QUY.jpg',
} as Record<string, string>)[slot]);

export const Wordmark = ({size}: {size: number}) => (
  <span style={{fontFamily: font, fontWeight: 800, fontSize: size, letterSpacing: '-0.02em', color: ink.text}}>
    open<span style={{color: ink.coral}}>B</span>acky
  </span>
);
export const Backy = ({width}: {width: number}) => <Img src={staticFile('brand/backy-ink.svg')} style={{width}} />;

// Captions at the bottom; left-aligned beside the phone on app scenes, centred on title scenes.
function Captions({scene, align}: {scene: Scene; align: 'left' | 'center'}) {
  const frame = useCurrentFrame();
  const time = frame / fps;
  const current = chunks(scene.narration).find((chunk) => time >= chunk.start && time < chunk.end);
  if (!current) return null;
  const fade = Math.min(1, (time - current.start) * 8, (current.end - time) * 8);
  const style: CSSProperties = align === 'left'
    ? {position: 'absolute', left: 160, width: 900, top: 700}
    : {position: 'absolute', left: 0, right: 0, bottom: 96, textAlign: 'center'};
  return (
    <div style={{...style, opacity: fade, fontFamily: font}}>
      <span style={{fontSize: 46, fontWeight: 600, lineHeight: 1.25, color: ink.text, background: 'rgb(14 16 22 / .72)', padding: '6px 16px', borderRadius: 12, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone'}}>
        {current.text}
      </span>
    </div>
  );
}

const Backdrop = ({children}: {children?: ReactNode}) => (
  <AbsoluteFill style={{background: `radial-gradient(120% 90% at 75% 40%, ${ink.shell} 0%, ${ink.bg} 70%)`}}>{children}</AbsoluteFill>
);

// A 9:16 phone screen on the right, playing one or more recorded clips in turn.
function AppScene({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const {fps: rate} = useVideoConfig();
  const enter = spring({frame, fps: rate, config: {damping: 200}, durationInFrames: 18});
  const height = 920, width = (height * 9) / 16;
  let offset = 0;
  return (
    <Backdrop>
      <div style={{position: 'absolute', left: 160, top: 250, width: 900, fontFamily: font, opacity: enter, transform: `translateY(${(1 - enter) * 24}px)`}}>
        <div style={{fontSize: 30, fontWeight: 600, color: ink.coral, marginBottom: 18}}>{scene.eyebrow}</div>
        <div style={{fontSize: 104, fontWeight: 800, lineHeight: 1.0, letterSpacing: '-0.025em', color: ink.text, whiteSpace: 'pre-line'}}>{scene.headline}</div>
      </div>
      <div style={{position: 'absolute', left: 1920 - 190 - width, top: (1080 - height) / 2, width, height, borderRadius: 52, overflow: 'hidden', boxShadow: `0 0 0 10px #1f2430, 0 0 0 11px ${ink.line}, 0 40px 90px rgb(0 0 0 / .55)`, background: ink.bg}}>
        {scene.clips!.map((clip) => {
          const start = offset; offset += clip.seconds;
          return (
            <Sequence key={clip.src} from={Math.round(start * fps)} durationInFrames={Math.round(clip.seconds * fps)} layout="none">
              <OffthreadVideo src={staticFile(clip.src)} muted trimBefore={Math.round(clip.from * fps)} playbackRate={clip.rate ?? 1} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
            </Sequence>
          );
        })}
      </div>
      <Captions scene={scene} align="left" />
    </Backdrop>
  );
}

// Scene 1: a faded print lands on a small pile of old prints.
function PrintScene({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const {fps: rate} = useVideoConfig();
  const print = (slot: string, delay: number, x: number, y: number, angle: number, width: number, faded = true) => {
    const drop = spring({frame: frame - delay, fps: rate, config: {damping: 16, mass: 0.9}});
    return (
      <div key={slot} style={{position: 'absolute', left: x, top: y, width, padding: 16, paddingBottom: 46, background: '#ece5d6', borderRadius: 4, boxShadow: '0 24px 60px rgb(0 0 0 / .5)',
        transform: `translateY(${(1 - drop) * 520}px) rotate(${angle * drop}deg)`, opacity: Math.min(1, drop * 2)}}>
        <Img src={photo(slot)} style={{width: '100%', display: 'block', filter: faded ? 'sepia(.45) contrast(.8) brightness(1.06) saturate(.8)' : undefined}} />
      </div>
    );
  };
  const drift = interpolate(frame, [0, scene.seconds * fps], [1, 1.06]);
  return (
    <Backdrop>
      <AbsoluteFill style={{transform: `scale(${drift})`}}>
        {print('A1', 0, 480, 250, -9, 470)}
        {print('A4', 6, 1010, 280, 7, 430)}
        {print('R1', 18, 690, 200, -3, 560, false)}
      </AbsoluteFill>
      <Captions scene={scene} align="center" />
    </Backdrop>
  );
}

// Scene 2: photos scattered across several phones.
const random = (seed: number) => {const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x);};
function ScatterScene({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const slots = ['A2', 'A3', 'A5', 'A7', 'A8', 'A11', 'A12', 'A13', 'C1', 'A9', 'A10', 'A6'];
  const phones = [{x: 300, y: 170, a: -8}, {x: 810, y: 120, a: 3}, {x: 1320, y: 190, a: 9}];
  return (
    <Backdrop>
      {phones.map((phone, p) => {
        const rise = spring({frame: frame - p * 5, fps, config: {damping: 18}});
        return (
          <div key={p} style={{position: 'absolute', left: phone.x, top: phone.y, width: 300, height: 600, borderRadius: 38, background: ink.surface, boxShadow: `0 0 0 8px #1f2430, 0 30px 70px rgb(0 0 0 / .5)`,
            transform: `translateY(${(1 - rise) * 600}px) rotate(${phone.a}deg)`, padding: 14, display: 'grid', gridTemplateColumns: '1fr 1fr', gridAutoRows: 128, gap: 8, overflow: 'hidden'}}>
            {slots.slice(p * 4, p * 4 + 4).concat(slots.slice((p * 4 + 6) % 12, (p * 4 + 6) % 12 + 2)).map((slot, i) => {
              const pop = spring({frame: frame - 10 - p * 4 - i * 3, fps, config: {damping: 14}});
              return <Img key={slot + i} src={photo(slot)} style={{width: '100%', height: '100%', objectFit: 'cover', borderRadius: 10, transform: `scale(${pop}) rotate(${(random(p * 10 + i) - 0.5) * 8 * (1 - pop)}deg)`}} />;
            })}
          </div>
        );
      })}
      <Captions scene={scene} align="center" />
    </Backdrop>
  );
}

// Scene 3: the photos gather home and Backy appears.
function BrandScene({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const appear = spring({frame: frame - 6, fps, config: {damping: 200}, durationInFrames: 24});
  const slots = ['A2', 'A3', 'A11', 'C1', 'A4', 'A12', 'A7', 'A13'];
  return (
    <Backdrop>
      {slots.map((slot, i) => {
        const angle = (i / slots.length) * Math.PI * 2;
        const pull = interpolate(frame, [0, 34], [1, 0], {extrapolateRight: 'clamp'});
        const r = 140 + 520 * pull;
        return <Img key={slot} src={photo(slot)} style={{position: 'absolute', left: 960 + Math.cos(angle) * r * 1.4 - 70, top: 470 + Math.sin(angle) * r - 70, width: 140, height: 140, objectFit: 'cover', borderRadius: 18, opacity: interpolate(frame, [20, 40], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}} />;
      })}
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', gap: 30, opacity: appear, transform: `scale(${0.92 + appear * 0.08})`, flexDirection: 'column', paddingBottom: 90}}>
        <Backy width={260} />
        <Wordmark size={120} />
      </AbsoluteFill>
      <Captions scene={scene} align="center" />
    </Backdrop>
  );
}

function EndScene({scene}: {scene: Scene}) {
  const frame = useCurrentFrame();
  const step = (delay: number) => spring({frame: frame - delay, fps, config: {damping: 200}, durationInFrames: 20});
  const line = (delay: number): CSSProperties => ({opacity: step(delay), transform: `translateY(${(1 - step(delay)) * 18}px)`});
  return (
    <Backdrop>
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column', fontFamily: font, paddingBottom: 110}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 34, ...line(0)}}><Backy width={190} /><Wordmark size={112} /></div>
        <div style={{marginTop: 46, fontSize: 64, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em', ...line(8)}}>Your photos. Your own cloud.</div>
        <div style={{marginTop: 46, display: 'flex', alignItems: 'center', gap: 22, ...line(16)}}>
          <span style={{background: ink.coral, color: '#1a0b06', fontSize: 40, fontWeight: 700, padding: '18px 40px', borderRadius: 999}}>Start free</span>
          <span style={{fontSize: 40, fontWeight: 600, color: ink.text}}>openbacky.com</span>
        </div>
        <div style={{marginTop: 34, fontSize: 26, fontWeight: 600, color: ink.muted, border: `2px solid ${ink.line}`, padding: '8px 18px', borderRadius: 999, ...line(26)}}>Open source</div>
      </AbsoluteFill>
      <Captions scene={scene} align="center" />
    </Backdrop>
  );
}

const views = {print: PrintScene, scatter: ScatterScene, brand: BrandScene, app: AppScene, end: EndScene};

export const Hero = () => {
  useFonts();
  const {durationInFrames} = useVideoConfig();
  let start = 0;
  return (
    <AbsoluteFill style={{background: ink.bg}}>
      {hero.map((scene) => {
        const from = Math.round(start * fps), length = Math.round(scene.seconds * fps);
        start += scene.seconds;
        const View = views[scene.kind];
        return <Sequence key={scene.id} from={from} durationInFrames={length} name={scene.id}><View scene={scene} /></Sequence>;
      })}
      <Audio src={staticFile('music/folk_acoustic-lovely-moment-162277.mp3')}
        volume={(f) => interpolate(f, [0, 20, durationInFrames - 75, durationInFrames - 5], [0, 0.85, 0.85, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})} />
    </AbsoluteFill>
  );
};
