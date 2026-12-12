// WhatsApp Status still (1080 × 1920) for the keep-WhatsApp angle. Post it as an image Status with the
// tagged link in the caption. A Status that is only a link shows the site's wide social image cropped
// into a blurry square. The sample chat uses openBacky's own bubbles, as on the website's #send section,
// never WhatsApp's look. Its preview repeats the words a shared link really sends
// (server/share-preview.ts). No numbers in the copy, and nothing important below about 1700 px, where
// WhatsApp lays the caption over the picture.
import type {CSSProperties} from 'react';
import {AbsoluteFill, Img} from 'remotion';
import {Backy, ink, useFonts, Wordmark} from './Hero';
import {backdrop, font, P, photo} from './Families';

const tint = '#2a201d', panel = '#12151c', raised = '#1d212b', edge = '#2c313c';

export const StatusSendLink = () => {
  useFonts();
  const small: CSSProperties = {fontSize: 31, lineHeight: 1.35, color: ink.muted};
  return (
    <AbsoluteFill style={{background: backdrop(), fontFamily: font, color: ink.text}}>
      <div style={{position: 'absolute', left: 80, right: 80, top: 170}}>
        <div style={{fontSize: 40, fontWeight: 700, color: ink.coral, marginBottom: 20}}>New in openBacky</div>
        <div style={{fontSize: 104, fontWeight: 800, lineHeight: 1.02, letterSpacing: '-0.03em'}}>Keep WhatsApp.<br /><span style={{color: ink.coral}}>Send the originals.</span></div>
        <div style={{marginTop: 34, fontSize: 42, lineHeight: 1.3, color: ink.muted, fontWeight: 500}}>Share photos from your gallery to openBacky, then put one link in the chat.</div>
      </div>

      <div style={{position: 'absolute', right: 80, top: 690, width: 780, padding: 16, borderRadius: '44px 44px 12px 44px', background: tint, boxShadow: '0 30px 80px rgb(0 0 0 / .45)'}}>
        <div style={{borderRadius: 30, overflow: 'hidden', background: panel}}>
          <Img src={photo(P.beachRun)} style={{display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'cover'}} />
          <div style={{padding: '26px 30px 28px', display: 'grid', gap: 10}}>
            <div style={{fontSize: 40, fontWeight: 700}}>Shared by Alex</div>
            <div style={{display: 'flex', alignItems: 'center', gap: 14, marginTop: 6, fontSize: 32, color: ink.text, opacity: 0.8}}>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8" /></svg>
              app.openbacky.com
              <span style={{marginLeft: 'auto', display: 'grid', placeItems: 'center', width: 50, height: 50, borderRadius: 12, background: ink.shell}}><Backy width={38} /></span>
            </div>
          </div>
        </div>
        <div style={{padding: '22px 18px 8px', fontSize: 38}}>All of Saturday’s photos, full size</div>
      </div>

      <div style={{position: 'absolute', left: 80, top: 1480, display: 'flex', alignItems: 'flex-end', gap: 20}}>
        <div style={{width: 76, height: 76, borderRadius: '50%', background: '#f0b85a', color: '#1a0b06', display: 'grid', placeItems: 'center', fontSize: 30, fontWeight: 800}}>JM</div>
        <div style={{padding: '24px 34px', borderRadius: '40px 40px 40px 12px', background: raised, border: `2px solid ${edge}`, fontSize: 38}}>Saved them all, thank you!</div>
      </div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 1615, textAlign: 'center', fontSize: 28, color: ink.muted}}>Sample chat with fictional people</div>

      <div style={{position: 'absolute', left: 80, right: 80, top: 1690, display: 'flex', alignItems: 'center', gap: 18}}>
        <Backy width={84} /><Wordmark size={50} />
        <span style={{marginLeft: 'auto', fontSize: 32, fontWeight: 600, color: ink.muted, border: `2px solid ${ink.line}`, padding: '8px 22px', borderRadius: 999}}>On Android</span>
      </div>
    </AbsoluteFill>
  );
};
