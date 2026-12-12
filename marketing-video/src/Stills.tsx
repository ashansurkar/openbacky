// Stills for posting: the YouTube thumbnail (1280 × 720, nothing important bottom-right where the
// timestamp sits) and the Reel cover (1080 × 1920, title inside the central 3:4 the grid shows).
import {AbsoluteFill, Img, staticFile} from 'remotion';
import {Backy, ink, useFonts, Wordmark} from './Hero';
import {backdrop, font, P, photo} from './Families';

const Print = ({src, x, y, w, h, angle}: {src: string; x: number; y: number; w: number; h: number; angle: number}) => (
  <Img src={photo(src)} style={{position: 'absolute', left: x, top: y, width: w, height: h, objectFit: 'cover', borderRadius: 18, border: `7px solid ${ink.text}`, boxShadow: '0 24px 60px rgb(0 0 0 / .55)', transform: `rotate(${angle}deg)`}} />
);

export const YouTubeThumbnail = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop(70)}}>
      <Print src={P.pizza} x={760} y={300} w={420} h={300} angle={8} />
      <Print src={P.beachRun} x={800} y={60} w={440} h={310} angle={-6} />
      <Print src={P.hug} x={670} y={170} w={470} h={330} angle={-1} />
      <div style={{position: 'absolute', left: 70, top: 150, fontFamily: font, fontWeight: 800, fontSize: 104, lineHeight: 1, letterSpacing: '-0.03em'}}>
        <div style={{color: ink.text}}>Two</div>
        <div style={{color: ink.text}}>families.</div>
        <div style={{color: ink.coral}}>One album.</div>
      </div>
      <div style={{position: 'absolute', left: 74, top: 560, display: 'flex', alignItems: 'center', gap: 16}}>
        <Backy width={96} /><Wordmark size={54} />
      </div>
    </AbsoluteFill>
  );
};

export const ReelCover = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      <div style={{position: 'absolute', left: 90, right: 90, top: 330, fontFamily: font, fontWeight: 800, fontSize: 136, lineHeight: 1, letterSpacing: '-0.03em'}}>
        <div style={{color: ink.text}}>Two families.</div>
        <div style={{color: ink.coral}}>One album.</div>
      </div>
      <Print src={P.pizza} x={480} y={980} w={500} h={360} angle={9} />
      <Print src={P.beachRun} x={110} y={760} w={540} h={380} angle={-7} />
      <Print src={P.hug} x={250} y={880} w={600} h={420} angle={-1} />
      <div style={{position: 'absolute', left: 0, right: 0, top: 1420, display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 20}}>
        <Backy width={120} /><Wordmark size={70} />
      </div>
    </AbsoluteFill>
  );
};

// YouTube channel banner, 2560 × 1440. Everything important sits in the centre 1546 × 423 that every
// device shows; photos fill the edges that only TVs and wide screens reveal.
export const YouTubeBanner = () => {
  useFonts();
  const left = [P.beachRun, P.couch, P.pizza], right = [P.cake, P.hug, P.soccer];
  const column = (files: string[], x: number, tilt: number) => files.map((file, i) => (
    <Print key={file} src={file} x={x + (i % 2) * 40} y={330 + i * 270} w={380} h={250} angle={tilt * (i % 2 ? -1 : 1)} />
  ));
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      <div style={{opacity: 0.55}}>{column(left, 70, 5)}{column(right, 2100, 5)}</div>
      <AbsoluteFill style={{background: 'radial-gradient(60% 45% at 50% 50%, rgb(14 16 22 / .0) 0%, rgb(14 16 22 / .0) 55%, rgb(14 16 22 / .35) 100%)'}} />
      <div style={{position: 'absolute', left: 507, top: 509, width: 1546, height: 423, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 56}}>
        <Backy width={230} />
        <div style={{fontFamily: font}}>
          <Wordmark size={132} />
          <div style={{marginTop: 10, fontSize: 58, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em'}}>Your photos. <span style={{color: ink.coral}}>Your own cloud.</span></div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// Instagram "Meet openBacky" carousel, 1080 × 1350 (4:5). Key text keeps clear of the sides the
// profile grid trims to 3:4. App screens are frames from the real recordings (media/stills/).
const Screen = ({src, x, y, h, angle = 0}: {src: string; x: number; y: number; h: number; angle?: number}) => (
  <div style={{position: 'absolute', left: x, top: y, width: (h * 9) / 16, height: h, borderRadius: 44, overflow: 'hidden', boxShadow: `0 0 0 9px #1f2430, 0 0 0 10px ${ink.line}, 0 40px 90px rgb(0 0 0 / .6)`, transform: `rotate(${angle}deg)`}}>
    <Img src={staticFile('stills/' + src)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
  </div>
);
const Heading = ({eyebrow, lines, sub, top = 96}: {eyebrow?: string; lines: [string, string]; sub?: string; top?: number}) => (
  <div style={{position: 'absolute', left: 90, right: 90, top, fontFamily: font}}>
    {eyebrow && <div style={{fontSize: 34, fontWeight: 600, color: ink.coral, marginBottom: 12}}>{eyebrow}</div>}
    <div style={{fontSize: 92, fontWeight: 800, lineHeight: 1, letterSpacing: '-0.03em', color: ink.text}}>{lines[0]}<br /><span style={{color: ink.coral}}>{lines[1]}</span></div>
    {sub && <div style={{marginTop: 22, fontSize: 38, fontWeight: 600, color: ink.muted, lineHeight: 1.25}}>{sub}</div>}
  </div>
);

export const CarouselCover = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      <div style={{position: 'absolute', left: 90, right: 90, top: 120, fontFamily: font}}>
        <div style={{fontSize: 44, fontWeight: 600, color: ink.coral}}>Meet</div>
        <div style={{display: 'flex', alignItems: 'center', gap: 26, marginTop: 6}}><Backy width={150} /><Wordmark size={124} /></div>
        <div style={{marginTop: 28, fontSize: 60, fontWeight: 700, color: ink.text, letterSpacing: '-0.02em', lineHeight: 1.1}}>Your photos.<br />Your own cloud.</div>
      </div>
      <Print src={P.pizza} x={520} y={820} w={440} h={310} angle={9} />
      <Print src={P.beachRun} x={110} y={700} w={480} h={340} angle={-7} />
      <Print src={P.hug} x={260} y={820} w={540} h={380} angle={-1} />
      <div style={{position: 'absolute', right: 90, bottom: 60, fontFamily: font, fontSize: 32, fontWeight: 600, color: ink.muted}}>Swipe →</div>
    </AbsoluteFill>
  );
};

export const CarouselAlbum = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop(60)}}>
      <Heading eyebrow="Shared albums" lines={['One album.', 'Both families.']} sub="Everyone adds photos and videos, in full quality." />
      <Screen src="album.png" x={310} y={560} h={920} angle={-3} />
    </AbsoluteFill>
  );
};

export const CarouselGrandparents = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop(40)}}>
      <Heading eyebrow="For the grandparents" lines={['Just open', 'a link.']} sub="View only. No account needed." />
      <Print src={P.grandLaugh} x={70} y={660} w={500} h={340} angle={-5} />
      <Screen src="link.png" x={560} y={560} h={860} angle={3} />
    </AbsoluteFill>
  );
};

export const CarouselStory = () => {
  useFonts();
  return (
    <AbsoluteFill style={{background: backdrop()}}>
      <Heading eyebrow="Highlights" lines={['Relive', 'the weekend.']} sub="Star the best ones. They play back as a story." />
      <Screen src="story.png" x={90} y={600} h={720} angle={-3} />
      <div style={{position: 'absolute', left: 560, top: 820, width: 440, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, fontFamily: font}}>
        <Backy width={170} />
        <Wordmark size={78} />
        <div style={{background: ink.coral, color: '#1a0b06', fontSize: 40, fontWeight: 700, padding: '16px 40px', borderRadius: 999}}>Start free</div>
        <div style={{fontSize: 34, fontWeight: 600, color: ink.text}}>openbacky.com</div>
      </div>
    </AbsoluteFill>
  );
};
