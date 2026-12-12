// Silent product demo for a Reddit post (4:5, about 28 s). Reddit autoplays muted and picks its own
// thumbnail, so the copy is burned in and frame 0 already shows the whole first scene.
// The app recordings (1080 × 1920) play at full size in a window below the headline; each scene
// chooses which part of the screen shows, so app labels stay readable in a phone feed.
import {AbsoluteFill, Easing, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame} from 'remotion';
import {Backy, ink, useFonts, Wordmark} from './Hero';
import {backdrop, font} from './Families';
import {Line, Soundtrack} from './Shorts';

const fps = 30, H = 1350, windowTop = 300;
const f = (s: number) => Math.round(s * fps);

// focus: [scene seconds, source y at the window's top] keyframes; the window eases between them.
// scale < 1 shows more of the screen (narrower, centred). A box rings one part of the screen from
// `at` (until `until`), dimming the rest unless dim is false.
type Box = {at: number; until?: number; x: number; y: number; w: number; h: number; dim?: boolean};
function Screen({src, from, rate = 1, focus, boxes = [], scale = 1, fade = true}: {src: string; from: number; rate?: number; focus: Array<[number, number]>; boxes?: Box[]; scale?: number; fade?: boolean}) {
  const frame = useCurrentFrame(), t = frame / fps;
  const y = focus.length === 1 ? focus[0][1] : interpolate(t, focus.map(([s]) => s), focus.map(([, v]) => v), {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
  const show = fade ? interpolate(frame, [0, 8], [0, 1], {extrapolateRight: 'clamp'}) : 1;
  return (
    <div style={{position: 'absolute', left: 0, top: windowTop, width: 1080, height: H - windowTop, overflow: 'hidden', borderRadius: '44px 44px 0 0', background: ink.bg, boxShadow: `0 0 0 2px ${ink.line}, 0 -20px 60px rgb(0 0 0 / .5)`, opacity: show}}>
      <div style={{position: 'absolute', left: 0, top: 0, width: 1080, height: 1920, transformOrigin: '50% 0', transform: `translateY(${-y * scale}px) scale(${scale})`}}>
        <OffthreadVideo src={staticFile(src)} muted trimBefore={f(from)} playbackRate={rate} style={{position: 'absolute', inset: 0, width: 1080, height: 1920}} />
        {boxes.map((box, i) => {
          const ring = spring({frame: frame - f(box.at), fps, config: {damping: 14}, durationInFrames: 16}) * (box.until === undefined ? 1 : interpolate(t, [box.until, box.until + 0.3], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));
          return <div key={i} style={{position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h, borderRadius: 28, border: `6px solid ${ink.coral}`, boxShadow: box.dim === false ? 'none' : `0 0 0 9999px rgb(14 16 22 / ${0.45 * ring})`, opacity: ring, transform: `scale(${1.06 - 0.06 * ring})`}} />;
        })}
      </div>
    </div>
  );
}

function Heading({eyebrow, text, animate = true}: {eyebrow: string; text: string; animate?: boolean}) {
  return (
    <>
      <div style={{position: 'absolute', left: 70, top: 58, fontFamily: font, fontSize: 36, fontWeight: 700, color: ink.coral, letterSpacing: '0.01em'}}>{eyebrow}</div>
      <Line text={text} size={68} top={108} right={70} animate={animate} />
    </>
  );
}

function End() {
  const frame = useCurrentFrame();
  const step = (d: number) => spring({frame: frame - d, fps, config: {damping: 200}, durationInFrames: 20});
  const line = (d: number) => ({opacity: step(d), transform: `translateY(${(1 - step(d)) * 18}px)`});
  const swim = interpolate(frame, [0, 26], [-400, 0], {extrapolateRight: 'clamp', easing: Easing.out(Easing.back(1.4))});
  const chip = {border: `2px solid ${ink.line}`, borderRadius: 999, padding: '12px 30px', fontSize: 38, fontWeight: 700, color: ink.text};
  return (
    <AbsoluteFill style={{background: backdrop(), alignItems: 'center', fontFamily: font, paddingTop: 200}}>
      <div style={{transform: `translateX(${swim}px) translateY(${Math.sin(frame / 9) * 6}px)`}}><Backy width={230} /></div>
      <div style={{marginTop: 24, ...line(6)}}><Wordmark size={116} /></div>
      <div style={{marginTop: 40, fontSize: 66, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em', textAlign: 'center', lineHeight: 1.12, ...line(14)}}>Your photos.<br /><span style={{color: ink.coral}}>Your own cloud.</span></div>
      <div style={{marginTop: 48, display: 'flex', gap: 20, ...line(20)}}><span style={chip}>Open source</span><span style={chip}>Self-hostable</span><span style={chip}>No ads</span></div>
      <div style={{marginTop: 40, fontSize: 50, fontWeight: 700, color: ink.text, ...line(24)}}>openbacky.com</div>
      <div style={{position: 'absolute', bottom: 46, left: 70, right: 70, textAlign: 'center', fontSize: 26, fontWeight: 500, color: ink.muted, ...line(28)}}>Photos are stock images from Unsplash; names and app data are fictional.</div>
    </AbsoluteFill>
  );
}

// Scene lengths in seconds. Clip trims stay inside each recording (album 10.0 s, link 9.0 s,
// story 17.2 s at 1.6×, storage 8.9 s).
const scenes = {album: 6, link: 5, story: 6, storage: 7, end: 4.5};
export const redditSeconds = Object.values(scenes).reduce((a, b) => a + b, 0);

export const RedditDemo = () => {
  useFonts();
  let at = 0;
  const next = (s: number) => {const start = at; at += s; return start;};
  const album = next(scenes.album), link = next(scenes.link), story = next(scenes.story), storage = next(scenes.storage), end = next(scenes.end);
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      {/* weekends-album.mp4: header "2 people can add" over Priya's photos at 2 s, scrolls to "You" from 4 s. */}
      <Sequence from={f(album)} durationInFrames={f(scenes.album)}>
        <Screen src="clips/weekends-album.mp4" from={2.0} focus={[[0, 300], [2.0, 300], [3.4, 120]]} fade={false} />
        <Heading eyebrow="Shared albums" text="One album. *Both* *families* add to it." animate={false} />
      </Sequence>
      {/* weekends-link.mp4: "30 days" chosen by 3.8 s, Create and copy at about 4.8 s, then "Quick link · View only". */}
      <Sequence from={f(link)} durationInFrames={f(scenes.link)}>
        <Screen src="clips/weekends-link.mp4" from={3.8} focus={[[0, 760], [1.3, 760], [2.1, 120]]} boxes={[{at: 2.3, x: 24, y: 790, w: 1032, h: 250}]} />
        <Heading eyebrow="For the grandparents" text="A *view-only* link. No account needed." />
      </Sequence>
      {/* weekends-story.mp4 from 5.3 s at 1.6×: the starred photos play full screen. The progress bar
          and "Highlight 1 / 7" sit in the top 180 px, so the screen shows from the top, slightly smaller. */}
      <Sequence from={f(story)} durationInFrames={f(scenes.story)}>
        <Screen src="clips/weekends-story.mp4" from={5.3} rate={1.6} focus={[[0, 0]]} scale={0.88} boxes={[{at: 0.5, until: 3.2, x: 12, y: 4, w: 1056, h: 186, dim: false}]} />
        <Heading eyebrow="Highlights" text="Star the best ones. They play back as a *story.*" />
      </Sequence>
      {/* storage.mp4: "Storage locations" is still from 2.5 s (the clip is 8.9 s). Bring-your-own storage
          gets two beats: the connected B2 location, then who owns what. */}
      <Sequence from={f(storage)} durationInFrames={f(scenes.storage)}>
        <Screen src="clips/storage.mp4" from={2.0} focus={[[0, 200], [3.4, 200], [4.4, 250]]} boxes={[{at: 0.8, x: 24, y: 760, w: 1032, h: 290}]} />
        <Sequence durationInFrames={f(3.6)}><Heading eyebrow="Bring your own storage" text="Connect your own *Backblaze* *B2.*" /></Sequence>
        <Sequence from={f(3.6)}><Heading eyebrow="Bring your own storage" text="We run the app. *You* *own* the storage." /></Sequence>
      </Sequence>
      <Sequence from={f(end)}><End /></Sequence>
      <Soundtrack music="sonican-uplifting-acoustic-bouncy-joy-365323.mp3" seconds={redditSeconds} end={end} />
    </AbsoluteFill>
  );
};
