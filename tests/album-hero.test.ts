import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {albumHeroCover,albumHeroExtent,albumHeroExtentCss,albumFilmHeroExtentCss,retiredCoverCard} from '../src/lib/album-hero';
import {themes} from '../src/lib/theme';

const root=join(import.meta.dir,'..');
const thumbnail=(id:string)=>'/albums/a/items/'+id+'/thumbnail';

describe('album hero decision',()=>{
  test('a photo or video cover becomes the hero, with its focal point and path',()=>{
    expect(albumHeroCover({cover_entry_id:'e1',cover_kind:'image',cover_focal_x:.2,cover_focal_y:.8,cover_focal_manual:true},thumbnail)).toEqual({entryId:'e1',path:'/albums/a/items/e1/thumbnail',kind:'image',focalX:.2,focalY:.8,highQuality:true});
    expect(albumHeroCover({cover_entry_id:'e2',cover_kind:'video',cover_focal_manual:true},thumbnail)).toEqual({entryId:'e2',path:'/albums/a/items/e2/thumbnail',kind:'video',focalX:null,focalY:null,highQuality:false});
  });
  test('no album, no cover, an unknown kind or a document cover keeps the plain header',()=>{
    for(const album of [null,undefined,{},{cover_entry_id:null,cover_kind:'image'},{cover_entry_id:'',cover_kind:'image'},{cover_entry_id:'e',cover_kind:null},{cover_entry_id:'e',cover_kind:'pdf'}])expect(albumHeroCover(album,thumbnail)).toBeNull();
  });
});

describe('album hero height parity',()=>{
  test('the hero adds exactly the room of the cover card it replaces',()=>{
    // Phone: a 150px card directly under the arch. Wide: clamp(150px,30vw,260px), 24px below the header.
    for(const width of [320,390,720])expect(albumHeroExtent(width)).toBe(150);
    expect(albumHeroExtent(721)).toBeCloseTo(24+216.3);
    expect(albumHeroExtent(1440)).toBe(24+260);
    expect(albumHeroExtent(4000)).toBe(24+260);
    expect(albumHeroExtentCss).toEqual({phone:'150px',wide:'calc(24px + clamp(150px, 30vw, 260px))'});
    expect(retiredCoverCard.wide.min).toBe(retiredCoverCard.phone.height);
  });
  test('the header pads by the extent at both widths, and the page passes it',()=>{
    const css=readFileSync(join(root,'src/shell.css'),'utf8'),page=readFileSync(join(root,'src/routes/+page.svelte'),'utf8');
    // The phone padding follows the density token (--header-pad-bottom, 18px on compact phones).
    expect(css).toContain('padding-bottom:calc(var(--header-pad-bottom) + 8px + var(--backdrop-extent-phone,0px))');
    expect(css).toContain('padding-bottom:calc(var(--header-pad-bottom) + var(--backdrop-extent-phone,0px))');
    expect(css).toContain('calc(18px + var(--backdrop-extent-wide,0px))');
    // A ready highlight grows the hero; without one the cover keeps the cover card's room.
    expect(page).toContain('backdropExtent={heroFilm?albumFilmHeroExtentCss:albumHeroExtentCss}');
    expect(albumFilmHeroExtentCss.phone).toBe('max(150px, calc(60vh - 96px))');
  });
});

// The title sits at the cover's bottom on a scrim that must keep white text at 4.5:1 over any photo.
// Over a white photo with no blur (some WebViews drop backdrop-filter) the scrim's ink share alone has
// to carry the ratio, so it is solid from the bottom to above the title's top line.
function channels(hex:string){return hex.slice(1).match(/../g)!.map(value=>parseInt(value,16));}
function luminance(rgb:number[]){const [r,g,b]=rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;}
const contrast=(a:number[],b:number[])=>{const [bright,dark]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (bright+.05)/(dark+.05);};
const over=(top:number[],share:number,below:number[])=>top.map((value,index)=>value*share+below[index]*(1-share));

describe('album hero title backing',()=>{
  const css=readFileSync(join(root,'src/shell.css'),'utf8'),daylight=readFileSync(join(root,'src/daylight.css'),'utf8');
  const scrim=/--hero-scrim:color-mix\(in srgb,var\(--shade\) (\d+)%,transparent\)/.exec(css);
  const base=Object.fromEntries([...daylight.matchAll(/:root\{([^}]+)\}/g)].flatMap(match=>[...match[1].matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()])));
  const themed=(id:string)=>({...base,...Object.fromEntries([...(new RegExp(`:root\\[data-theme=${id}\\]\\{([^}]+)\\}`).exec(daylight)?.[1]??'').matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()]))});
  // --shade is the theme ink in the light themes and near-black in the dark one, so the scrim stays dark.
  test('is a share of the theme shade, from tokens only',()=>{expect(scrim).not.toBeNull();});
  test('is solid behind every line of the title, which sits above the curve at the cover bottom',()=>{
    expect(css).toContain('.shell-title-scrim{--hero-scrim-solid:calc(var(--hero-title-cover,120px) + 8px)');
    expect(css).toContain('background:linear-gradient(to top,var(--hero-scrim) 0,var(--hero-scrim) var(--hero-scrim-solid),transparent');
    expect(css).toMatch(/\.shell-header\.has-backdrop \.shell-header-title\{grid-area:auto;position:absolute;left:16px;right:16px;bottom:34px;/);
    expect(css).toContain('.shell-header.has-backdrop .shell-header-title{left:24px;right:24px;bottom:44px}');
    // The title wraps to two lines at full size rather than truncating to its first word.
    expect(css).toMatch(/\.shell-header\.has-backdrop \.shell-header-title h1\{[^}]*-webkit-line-clamp:2[^}]*white-space:normal/);
    const header=readFileSync(join(root,'src/lib/shell/ArchedHeader.svelte'),'utf8');
    expect(header).toContain("header.style.setProperty('--hero-title-cover'");
    expect(header).toContain('if(backdrop||!matchMedia(phoneQuery).matches)return;');
  });
  test('backs the header controls too, so icons and the Transfers label hold up over a photo',()=>{
    expect(css).toContain('.shell-header.has-backdrop :is(.shell-header-refresh,.shell-header-bell,.transfers-entry[data-state=idle],.archive-search-trigger){background:var(--hero-scrim)!important}');
    expect(css).toContain('.shell-header.has-backdrop :is(.archive-search-trigger,.transfers-entry){background:var(--hero-scrim)!important');
  });
  for(const {id} of themes)test(`${id}: on-shell text keeps 4.5:1 over white, grey, black and the shell`,()=>{
    const tokens=themed(id),share=Number(scrim![1])/100,shade=tokens['--shade'].startsWith('var(')?tokens[tokens['--shade'].slice(4,-1)]:tokens['--shade'],ink=channels(shade),text=channels(tokens['--on-shell']);
    for(const photo of ['#ffffff','#f4f1e8','#9a9a9a','#000000',tokens['--shell']])expect(contrast(text,over(ink,share,channels(photo))),photo).toBeGreaterThanOrEqual(4.5);
  });
});
