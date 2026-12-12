// Text-led holiday shorts (9:16, no voice): scripts/02-restore.md, 03-holiday-album.md and
// 04-new-year-card.md. Text stays between 250 px and 1500 px from the top, clear of the right 150 px.
import type {ReactNode} from 'react';
import {AbsoluteFill, Audio, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame} from 'remotion';
import {Backy, ink, useFonts, Wordmark} from './Hero';
import {backdrop, font, photo} from './Families';
import {PhoneFrame} from './PhoneFrame';

const fps = 30, W = 1080;
const f = (s: number) => Math.round(s * fps);

// One line of on-screen copy; words wrapped in *asterisks* are coral.
// `right` keeps 9:16 copy clear of the platform buttons; `animate={false}` shows it at once (a first frame).
export function Line({text, size = 84, top = 270, right = 150, animate = true}: {text: string; size?: number; top?: number; right?: number; animate?: boolean}) {
  const frame = useCurrentFrame();
  const words = text.split(' ');
  return (
    <div style={{position: 'absolute', left: 70, right, top, fontFamily: font, fontWeight: 800, fontSize: size, lineHeight: 1.06, letterSpacing: '-0.025em', textShadow: '0 4px 24px rgb(0 0 0 / .55)'}}>
      {words.map((word, i) => {
        const appear = animate ? spring({frame: frame - i * 3, fps, config: {damping: 200}, durationInFrames: 12}) : 1;
        const coral = /^\*.*\*[.,!?]?$/.test(word);
        return <span key={i} style={{display: 'inline-block', marginRight: '0.24em', color: coral ? ink.coral : ink.text, opacity: appear, transform: `translateY(${(1 - appear) * 22}px)`}}>{word.replace(/\*/g, '')}</span>;
      })}
    </div>
  );
}

// The app in a phone under the copy. Clips play back to back inside it.
function Phone({clips, enter = true}: {clips: Array<{src: string; from: number; seconds: number; rate?: number}>; enter?: boolean}) {
  const frame = useCurrentFrame();
  const rise = enter ? spring({frame, fps, config: {damping: 200}, durationInFrames: 18}) : 1;
  const height = 1180, width = (height * 9) / 16;
  let at = 0;
  return (
    <PhoneFrame left={(W - width) / 2} top={700 + (1 - rise) * 160} width={width} height={height}>
      {clips.map((clip, i) => {
        const start = at; at += clip.seconds;
        return <Sequence key={i} from={f(start)} durationInFrames={f(clip.seconds)} layout="none"><OffthreadVideo src={staticFile(clip.src)} muted trimBefore={f(clip.from)} playbackRate={clip.rate ?? 1} style={{width: '100%', height: '100%', objectFit: 'cover'}} /></Sequence>;
      })}
    </PhoneFrame>
  );
}

function EndCard({tagline}: {tagline: ReactNode}) {
  const frame = useCurrentFrame();
  const step = (d: number) => spring({frame: frame - d, fps, config: {damping: 200}, durationInFrames: 20});
  const line = (d: number) => ({opacity: step(d), transform: `translateY(${(1 - step(d)) * 18}px)`});
  const swim = interpolate(frame, [0, 26], [-400, 0], {extrapolateRight: 'clamp', easing: Easing.out(Easing.back(1.4))});
  return (
    <AbsoluteFill style={{background: backdrop(), alignItems: 'center', fontFamily: font, paddingTop: 360, paddingRight: 70}}>
      <div style={{transform: `translateX(${swim}px) translateY(${Math.sin(frame / 9) * 6}px)`}}><Backy width={260} /></div>
      <div style={{marginTop: 28, ...line(6)}}><Wordmark size={128} /></div>
      <div style={{marginTop: 48, fontSize: 70, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em', textAlign: 'center', lineHeight: 1.12, ...line(14)}}>{tagline}</div>
      <div style={{marginTop: 56, background: ink.coral, color: '#1a0b06', fontSize: 48, fontWeight: 700, padding: '22px 52px', borderRadius: 999, ...line(22)}}>Start free</div>
      <div style={{marginTop: 26, fontSize: 44, fontWeight: 600, color: ink.text, ...line(24)}}>openbacky.com</div>
    </AbsoluteFill>
  );
}

const Blurred = ({src}: {src: string}) => <Img src={photo(src)} style={{position: 'absolute', inset: -60, width: 'calc(100% + 120px)', height: 'calc(100% + 120px)', objectFit: 'cover', filter: 'blur(36px) brightness(.42) saturate(1.2)'}} />;
const Push = ({src, seconds}: {src: string; seconds: number}) => {
  const t = useCurrentFrame() / fps;
  return <Img src={photo(src)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${interpolate(t, [0, seconds], [1.08, 1.18])})`}} />;
};

export function Soundtrack({music, seconds, end}: {music: string; seconds: number; end: number}) {
  return (
    <>
      <Audio src={staticFile('music/' + music)} volume={(x) => interpolate(x / fps, [0, 0.3, seconds - 1.2, seconds], [0, 0.75, 0.75, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})} />
      <Sequence from={0}><Audio src={staticFile('sfx/whoosh.wav')} volume={0.45} /></Sequence>
      <Sequence from={f(end + 0.05)}><Audio src={staticFile('sfx/backy-chime.wav')} volume={0.6} /></Sequence>
    </>
  );
}

// Short 1: Restore an old photo (about 18 s, Lovely Moment).
export const restoreSeconds = 18;
export const ShortRestore = () => {
  useFonts();
  // restore.mp4: tile at 1.2 s, Edit 3.0, Adjust 4.8, Restore 6.0, Compare 8.8 to 10.4, Save 11.8.
  return (
    <AbsoluteFill style={{background: ink.bg}}>
      <Sequence durationInFrames={f(2.6)}><Push src="R1-faded-for-restore.jpg" seconds={2.6} /><AbsoluteFill style={{background: 'linear-gradient(180deg, rgb(14 16 22 / .75), rgb(14 16 22 / 0) 55%)'}} /><Line text="Found an old photo at *Grandma's?*" size={104} top={300} /></Sequence>
      <Sequence from={f(2.6)} durationInFrames={f(10.8)}>
        <AbsoluteFill style={{background: backdrop()}} />
        <Phone clips={[{src: 'clips/restore.mp4', from: 1.0, seconds: 10.8}]} />
      </Sequence>
      <Sequence from={f(2.6)} durationInFrames={f(4.2)}><Line text="Snap it and open it in *openBacky,*" /></Sequence>
      <Sequence from={f(6.8)} durationInFrames={f(2.9)}><Line text="then tap *Restore.*" size={96} /></Sequence>
      <Sequence from={f(9.7)} durationInFrames={f(3.7)}><Line text="The colours come back. Your *original* stays untouched." size={74} /></Sequence>
      <Sequence from={f(13.4)}><EndCard tagline={<>Bring your old<br />photos home.</>} /></Sequence>
      <Soundtrack music="folk_acoustic-lovely-moment-162277.mp3" seconds={restoreSeconds} end={13.4} />
    </AbsoluteFill>
  );
};

// Short 2: everyone's holiday photos in one album (about 22 s, Bouncy Joy).
export const albumSeconds = 22;
function ChatBubbles() {
  const frame = useCurrentFrame();
  const bubbles = [{text: 'Send me the photos! 🎄', x: 90, y: 860, me: false}, {text: 'Can someone share the pics?', x: 230, y: 1050, me: true}, {text: 'Where are the ones from Christmas? 😅', x: 90, y: 1240, me: false}];
  return <>{bubbles.map((b, i) => {
    const pop = spring({frame: frame - 6 - i * 9, fps, config: {damping: 13}});
    return <div key={i} style={{position: 'absolute', left: b.x, top: b.y, maxWidth: 600, padding: '22px 30px', borderRadius: 34, fontFamily: font, fontSize: 40, fontWeight: 600, background: b.me ? ink.coral : ink.surface, color: b.me ? '#1a0b06' : ink.text, boxShadow: '0 16px 40px rgb(0 0 0 / .4)', transform: `scale(${pop})`, transformOrigin: b.me ? 'right bottom' : 'left bottom', opacity: pop}}>{b.text}</div>;
  })}</>;
}
export const ShortHolidayAlbum = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: ink.bg}}>
      <Sequence durationInFrames={f(3.4)}><Blurred src="A12-ladyufoma001-bal2WGXn6cg.jpg" /><Line text="Everyone took holiday photos. *Nobody's* sent them." size={88} top={290} /><ChatBubbles /></Sequence>
      <Sequence from={f(3.4)} durationInFrames={f(14.6)}>
        <AbsoluteFill style={{background: backdrop()}} />
        <Phone clips={[{src: 'clips/holiday-share.mp4', from: 0.7, seconds: 4.8}, {src: 'clips/holiday-album.mp4', from: 2.6, seconds: 4.6}, {src: 'clips/holiday-story.mp4', from: 1.2, seconds: 5.2}]} />
      </Sequence>
      <Sequence from={f(3.4)} durationInFrames={f(4.8)}><Line text="Make one album and invite the *family.*" /></Sequence>
      <Sequence from={f(8.2)} durationInFrames={f(4.6)}><Line text="They add their own, in *full quality.*" /></Sequence>
      <Sequence from={f(12.8)} durationInFrames={f(5.2)}><Line text="Star the best ones, and it plays back as a *story.*" size={78} /></Sequence>
      <Sequence from={f(18)}><EndCard tagline={<>Share it<br />your way.</>} /></Sequence>
      <Sequence from={f(0.2)}><Audio src={staticFile('sfx/pop.wav')} volume={0.4} /></Sequence>
      <Sequence from={f(0.5)}><Audio src={staticFile('sfx/pop.wav')} volume={0.4} /></Sequence>
      <Sequence from={f(0.8)}><Audio src={staticFile('sfx/pop.wav')} volume={0.4} /></Sequence>
      <Soundtrack music="sonican-uplifting-acoustic-bouncy-joy-365323.mp3" seconds={albumSeconds} end={18} />
    </AbsoluteFill>
  );
};

// Short 3: a New Year card from one photo (about 22 s, Bouncy Joy).
export const cardSeconds = 22;
// holiday-card.mp4: photo 0.6 s, More 1.9, Make a card 2.7, Photo and words 4.5, Story 5.6, Words 6.7,
// typing 7.3 to 8.4, Draw 9.4, heart 10.2 to 11.0, Save 12.3 (the clip ends as Save is pressed).
function CardHook() {
  const t = useCurrentFrame() / fps;
  // The finished card from the end of the recording, enlarged around the card preview.
  const scale = interpolate(t, [0, 3.4], [1.75, 1.88]);
  return (
    <AbsoluteFill style={{overflow: 'hidden', background: ink.bg}}>
      <OffthreadVideo src={staticFile('clips/holiday-card.mp4')} muted trimBefore={f(11.9)} playbackRate={0.2} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${scale})`, transformOrigin: '50% 24%'}} />
      <AbsoluteFill style={{background: 'linear-gradient(180deg, rgb(14 16 22 / .8), rgb(14 16 22 / 0) 40%)'}} />
    </AbsoluteFill>
  );
}
export const ShortNewYearCard = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: ink.bg}}>
      <Sequence durationInFrames={f(3.4)}><CardHook /><Line text="Your New Year card, from *one photo.*" size={92} top={290} /></Sequence>
      <Sequence from={f(3.4)} durationInFrames={f(14.6)}>
        <AbsoluteFill style={{background: backdrop()}} />
        <Phone clips={[{src: 'clips/holiday-card.mp4', from: 0.5, seconds: 11.9}, {src: 'clips/holiday-album.mp4', from: 2.8, seconds: 2.7}]} />
      </Sequence>
      <Sequence from={f(3.4)} durationInFrames={f(5.2)}><Line text="Open the photo, tap *Make a card,* pick a style." size={80} /></Sequence>
      <Sequence from={f(8.6)} durationInFrames={f(5.6)}><Line text="Add your words. You can even *draw* on it." size={80} /></Sequence>
      <Sequence from={f(14.2)} durationInFrames={f(3.8)}><Line text="It lands in your *family album,* ready to share." size={78} /></Sequence>
      <Sequence from={f(18)}><EndCard tagline={<>Your photos.<br />Your own cloud.</>} /></Sequence>
      <Soundtrack music="sonican-uplifting-acoustic-bouncy-joy-365323.mp3" seconds={cardSeconds} end={18} />
    </AbsoluteFill>
  );
};
