// The 9:16 cut of "Two families. One album." for Reels, Shorts and WhatsApp Status. Same narration,
// timeline and captions as the 16:9 film; layouts are written for a phone screen. All text stays
// between 250 px from the top and 1500 px from the top, clear of the right-hand 150 px where the
// apps put their buttons.
import type {CSSProperties, ReactNode} from 'react';
import {AbsoluteFill, Audio, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame} from 'remotion';
import {Backy, ink, useFonts, Wordmark} from './Hero';
import {backdrop, font, KaraokeCaption as Karaoke, KenBurns, P, photo, Shade} from './Families';
import {familiesSeconds, fps, frames, lines, order, sceneEnd, T, wordAt, type Id} from './families-timeline';
import {PhoneFrame} from './PhoneFrame';

const W = 1080;
const captionLow: CSSProperties = {left: 60, right: 150, bottom: 470, textAlign: 'center'};
const captionUnderHeadline: CSSProperties = {left: 70, right: 150, bottom: 'auto', top: 530, textAlign: 'left'};

// Headline at the top, caption under it, the app in a phone below.
function PhoneScene({clip, from = 0, rate = 1, eyebrow, headline, top, background, children}: {clip: string; from?: number; rate?: number; eyebrow?: string; headline?: ReactNode; top?: ReactNode; background?: ReactNode; children?: ReactNode}) {
  const frame = useCurrentFrame();
  const rise = spring({frame, fps, config: {damping: 200}, durationInFrames: 20});
  const height = top ? 1060 : 1200, width = (height * 9) / 16, y = top ? 820 : 690;
  return (
    <AbsoluteFill style={{background: backdrop(50)}}>
      {background}
      {top ?? (
        <div style={{position: 'absolute', left: 70, top: 262, fontFamily: font, opacity: rise, transform: `translateY(${(1 - rise) * 24}px)`}}>
          <div style={{fontSize: 34, fontWeight: 600, color: ink.coral, marginBottom: 10}}>{eyebrow}</div>
          <div style={{fontSize: 88, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.025em', color: ink.text}}>{headline}</div>
        </div>
      )}
      {children}
      <PhoneFrame left={(W - width) / 2} top={y + (1 - rise) * 140} width={width} height={height}>
        <OffthreadVideo src={staticFile(clip)} muted trimBefore={frames(from)} playbackRate={rate} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
      </PhoneFrame>
    </AbsoluteFill>
  );
}

function Hook() {
  const frame = useCurrentFrame();
  const files = [P.beachRun, P.couch, P.pizza, P.soccer, P.cake, P.selfie, P.picnic, P.hug];
  const a = spring({frame: frame - 4, fps, config: {damping: 200}, durationInFrames: 14});
  const b = spring({frame: frame - 22, fps, config: {damping: 200}, durationInFrames: 14});
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      {files.map((file, i) => {
        const angle = (i / files.length) * Math.PI * 2 + 0.4;
        const fly = spring({frame: frame - i * 2, fps, config: {damping: 15, mass: 0.7}});
        const x = 540 + Math.cos(angle) * 900 * (1 - fly) + (i - 3.5) * 12 * fly, y = 1080 + Math.sin(angle) * 1100 * (1 - fly) - i * 4 * fly;
        return <Img key={file} src={photo(file)} style={{position: 'absolute', left: x - 290, top: y - 205, width: 580, height: 410, objectFit: 'cover', borderRadius: 22, border: `7px solid ${ink.text}`, boxShadow: '0 24px 60px rgb(0 0 0 / .5)', transform: `rotate(${(i - 3.5) * 4 * fly + (1 - fly) * 30}deg)`}} />;
      })}
      <div style={{position: 'absolute', top: 300, left: 70, right: 150, fontFamily: font, fontWeight: 800, fontSize: 128, letterSpacing: '-0.03em', lineHeight: 1}}>
        <div style={{color: ink.text, opacity: a, transform: `translateY(${(1 - a) * 40}px)`}}>Two families.</div>
        <div style={{color: ink.coral, opacity: b, transform: `translateY(${(1 - b) * 40}px)`}}>One album.</div>
      </div>
    </AbsoluteFill>
  );
}

function SixPhones() {
  const frame = useCurrentFrame(), t = frame / fps;
  const sets = [[P.beachRun, P.hug, P.sunset], [P.couch, P.popcorn, P.cinema], [P.pizza, P.selfie, P.cake], [P.soccer, P.park, P.circle], [P.shoulders, P.baby, P.picnic], [P.hug, P.pizza, P.soccer]];
  const six = lines.phones.words.find((w) => w.text === 'six')?.start ?? 2.4;
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      {sets.map((set, i) => {
        const appear = i < 2 ? spring({frame: frame - i * 4, fps, config: {damping: 16}}) : spring({frame: frame - frames(six - 0.25) - (i - 2) * 3, fps, config: {damping: 14}});
        // Each phone keeps its old 280 × 498 footprint: a 265 × 464 screen inside the frame.
        const x = 50 + (i % 3) * 335, y = 240 + Math.floor(i / 3) * 520 + (i % 2) * 30;
        return (
          <PhoneFrame key={i} left={x + 7} top={y + 4} width={265} height={464} style={{transform: `scale(${appear}) rotate(${Math.sin((t + i) * 3) * 2.2 + (i - 2.5) * 2.5}deg)`, opacity: appear}}>
            <div style={{position: 'absolute', inset: 0, background: ink.surface, padding: 8, display: 'grid', gridTemplateRows: 'repeat(3, minmax(0, 1fr))', gap: 6}}>
              {set.map((file) => <Img key={file} src={photo(file)} style={{width: '100%', height: '100%', objectFit: 'cover', borderRadius: 10}} />)}
            </div>
          </PhoneFrame>
        );
      })}
    </AbsoluteFill>
  );
}

// Photo cards tagged with who added them fly up into the album.
function Arrivals() {
  const frame = useCurrentFrame();
  const cards = [{file: P.shoulders, who: 'Priya'}, {file: P.beachRun, who: 'Alex'}, {file: P.soccer, who: 'Priya'}, {file: P.cake, who: 'Alex'}];
  return <>{cards.map((card, i) => {
    const start = 16 + i * 24, go = interpolate(frame - start, [0, 26], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
    if (frame < start || go >= 1) return null;
    const x = interpolate(go, [0, 1], [i % 2 ? 900 : -300, 420]), y = interpolate(go, [0, 1], [1900, 1150]) - Math.sin(go * Math.PI) * 160;
    return (
      <div key={i} style={{position: 'absolute', left: x, top: y, width: 300, zIndex: 2, transform: `rotate(${(i % 2 ? 6 : -6) * (1 - go)}deg) scale(${1 - go * 0.5})`, opacity: interpolate(go, [0, 0.1, 0.85, 1], [0, 1, 1, 0])}}>
        <Img src={photo(card.file)} style={{width: 300, height: 220, objectFit: 'cover', borderRadius: 16, border: `5px solid ${ink.text}`, boxShadow: '0 16px 40px rgb(0 0 0 / .5)'}} />
        <div style={{position: 'absolute', left: 14, bottom: 14, background: card.who === 'Priya' ? ink.coral : ink.text, color: '#1a0b06', fontFamily: font, fontWeight: 700, fontSize: 26, padding: '4px 14px', borderRadius: 999}}>{card.who}</div>
      </div>
    );
  })}</>;
}

function GrandparentsTop() {
  const t = useCurrentFrame() / fps;
  const rise = spring({frame: Math.round(t * fps), fps, config: {damping: 200}, durationInFrames: 18});
  const swap = (lines.grandparents.words.find((w) => w.text === 'They')?.start ?? 1.4) - 0.1;
  const second = interpolate(t, [swap, swap + 0.3], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const img = (src: string, opacity: number) => <Img src={photo(src)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity, transform: `scale(${interpolate(t, [0, 5], [1.04, 1.12])})`}} />;
  return (
    <div style={{position: 'absolute', left: 70, top: 258, width: 860, height: 440, borderRadius: 26, overflow: 'hidden', border: `6px solid ${ink.text}`, boxShadow: '0 30px 80px rgb(0 0 0 / .55)', opacity: rise, transform: `translateY(${(1 - rise) * 40}px) rotate(-1.5deg)`}}>
      {img(P.grandLaugh, 1 - second)}{img(P.grandPhone, second)}
      <div style={{position: 'absolute', left: 18, bottom: 18, display: 'flex', gap: 10, fontFamily: font, fontWeight: 700, fontSize: 26}}>
        <span style={{background: ink.text, color: '#1a0b06', padding: '6px 14px', borderRadius: 999}}>Grandparents</span>
        <span style={{background: 'rgb(14 16 22 / .8)', color: ink.text, padding: '6px 14px', borderRadius: 999}}>View only · No account</span>
      </div>
    </div>
  );
}

function EndCard() {
  const frame = useCurrentFrame();
  const step = (d: number) => spring({frame: frame - d, fps, config: {damping: 200}, durationInFrames: 20});
  const line = (d: number): CSSProperties => ({opacity: step(d), transform: `translateY(${(1 - step(d)) * 18}px)`});
  const swim = interpolate(frame, [0, 26], [-400, 0], {extrapolateRight: 'clamp', easing: Easing.out(Easing.back(1.4))});
  return (
    <AbsoluteFill style={{background: backdrop(), alignItems: 'center', fontFamily: font, paddingTop: 380, paddingRight: 70}}>
      <div style={{transform: `translateX(${swim}px) translateY(${Math.sin(frame / 9) * 6}px)`}}><Backy width={280} /></div>
      <div style={{marginTop: 30, ...line(6)}}><Wordmark size={132} /></div>
      <div style={{marginTop: 50, fontSize: 70, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em', textAlign: 'center', lineHeight: 1.12, ...line(14)}}>Your photos.<br />Your own cloud.</div>
      <div style={{marginTop: 56, background: ink.coral, color: '#1a0b06', fontSize: 48, fontWeight: 700, padding: '22px 52px', borderRadius: 999, ...line(22)}}>Start free</div>
      <div style={{marginTop: 26, fontSize: 44, fontWeight: 600, color: ink.text, ...line(24)}}>openbacky.com</div>
      <div style={{marginTop: 30, fontSize: 30, fontWeight: 600, color: ink.muted, border: `2px solid ${ink.line}`, padding: '8px 20px', borderRadius: 999, ...line(32)}}>Open source</div>
    </AbsoluteFill>
  );
}

const Scene = ({id, children}: {id: Id | 'hook'; children: ReactNode}) => {
  const from = id === 'hook' ? 0 : T[id], to = id === 'hook' ? T.weekends : sceneEnd(id);
  return <Sequence name={id} from={frames(from)} durationInFrames={frames(to - from) + 4}>{children}</Sequence>;
};

export const FamiliesVertical = () => {
  useFonts();
  const cuts = [
    {src: P.sunset, from: T.weekends, to: wordAt('weekends', 'two') - 0.05, focus: '45% 50%'},
    {src: P.selfie, from: wordAt('weekends', 'two') - 0.05, to: wordAt('weekends', 'Beach') - 0.05, focus: '48% 40%'},
    {src: P.beachRun, from: wordAt('weekends', 'Beach') - 0.05, to: wordAt('weekends', 'days') + 0.25, focus: '62% 50%'},
    {src: P.hug, from: wordAt('weekends', 'days') + 0.25, to: wordAt('weekends', 'movie') - 0.05, focus: '50% 45%'},
    {src: P.couch, from: wordAt('weekends', 'movie') - 0.05, to: wordAt('weekends', 'the') - 0.05, focus: '30% 50%'},
    {src: P.pizza, from: wordAt('weekends', 'the') - 0.05, to: T.phones, focus: '50% 50%'},
  ];
  const speaking = (time: number) => order.some((id) => time >= T[id] - 0.2 && time <= T[id] + lines[id].seconds + 0.1);
  const six = T.phones + (lines.phones.words.find((x) => x.text === 'six')?.start ?? 2.4) - 0.2;
  const sfx = [
    {file: 'whoosh.wav', at: 0.05, volume: 0.5}, {file: 'whoosh.wav', at: T.album - 0.15, volume: 0.35}, {file: 'whoosh.wav', at: T.grandparents - 0.15, volume: 0.3}, {file: 'whoosh.wav', at: T.story - 0.15, volume: 0.35},
    ...[0, 1].map((i) => ({file: 'pop.wav', at: T.phones + 0.15 * i + 0.05, volume: 0.45})), ...[0, 1, 2, 3].map((i) => ({file: 'pop.wav', at: six + i * 0.1, volume: 0.45})),
    {file: 'backy-chime.wav', at: T.end + 0.05, volume: 0.6},
  ];
  const blurred = <Img src={photo(P.hug)} style={{position: 'absolute', inset: -60, width: 'calc(100% + 120px)', height: 'calc(100% + 120px)', objectFit: 'cover', filter: 'blur(40px) brightness(.45) saturate(1.2)'}} />;
  return (
    <AbsoluteFill style={{background: ink.bg}}>
      <Scene id="hook"><Hook /></Scene>
      <Scene id="weekends">
        <AbsoluteFill>{cuts.map((cut) => <KenBurns key={cut.src} {...cut} from={cut.from - T.weekends} to={cut.to - T.weekends} zoom={[1.04, 1.12]} />)}<Shade /></AbsoluteFill>
        <Karaoke line={lines.weekends} size={76} style={captionLow} />
      </Scene>
      <Scene id="phones"><SixPhones /><Karaoke line={lines.phones} size={72} style={captionLow} /></Scene>
      <Scene id="album"><PhoneScene clip="clips/weekends-album.mp4" from={0.5} eyebrow="Shared albums" headline={<>One album.<br />Both families.</>} /><Karaoke line={lines.album} size={54} style={captionUnderHeadline} /></Scene>
      <Scene id="adds"><PhoneScene clip="clips/weekends-album.mp4" from={3.6} eyebrow="Full quality" headline={<>Everyone<br />adds their own.</>}><Arrivals /></PhoneScene><Karaoke line={lines.adds} size={54} style={captionUnderHeadline} /></Scene>
      <Scene id="grandparents"><PhoneScene clip="clips/weekends-link.mp4" from={2.2} top={<GrandparentsTop />} /><Karaoke line={lines.grandparents} size={54} style={{...captionUnderHeadline, top: 712}} /></Scene>
      <Scene id="story"><PhoneScene clip="clips/weekends-story.mp4" from={5.3} rate={1.6} eyebrow="Highlights" headline={<>Relive<br />the weekend.</>} background={blurred} /><Karaoke line={lines.story} size={54} style={captionUnderHeadline} /></Scene>
      <Scene id="card"><PhoneScene clip="clips/weekends-card.mp4" from={2.6} rate={1.45} eyebrow="Make a card" headline={<>One photo.<br />One card.</>} /><Karaoke line={lines.card} size={54} style={captionUnderHeadline} /></Scene>
      <Scene id="yours"><PhoneScene clip="clips/storage.mp4" from={0.4} eyebrow="Our storage, or your own" headline={<>Yours<br />to keep.</>} /><Karaoke line={lines.yours} size={54} style={captionUnderHeadline} /></Scene>
      <Scene id="end"><EndCard /><Karaoke line={lines.end} size={60} style={{...captionLow, bottom: 440}} /></Scene>
      {order.map((id) => <Sequence key={id} from={frames(T[id])}><Audio src={staticFile('voice/hero/' + lines[id].file)} /></Sequence>)}
      {sfx.map((s, i) => <Sequence key={i} from={frames(s.at)}><Audio src={staticFile('sfx/' + s.file)} volume={s.volume} /></Sequence>)}
      <Audio src={staticFile('music/sonican-uplifting-acoustic-bouncy-joy-365323.mp3')}
        volume={(f) => interpolate(f / fps, [0, 0.3, familiesSeconds - 1.2, familiesSeconds], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * (speaking(f / fps) ? 0.14 : 0.5)} />
    </AbsoluteFill>
  );
};
