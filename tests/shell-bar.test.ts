import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {themes} from '../src/lib/theme';

// The phone's bottom bar (shell.css): dense frosted glass, accent active tab with an apricot mark.
const root=join(import.meta.dir,'..');
const css=readFileSync(join(root,'src/shell.css'),'utf8'),daylight=readFileSync(join(root,'src/daylight.css'),'utf8');
function channels(hex:string){return hex.slice(1).match(/../g)!.map(value=>parseInt(value,16));}
function luminance(rgb:number[]){const [r,g,b]=rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;}
const contrast=(a:number[],b:number[])=>{const [bright,dark]=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (bright+.05)/(dark+.05);};
const over=(top:number[],share:number,below:number[])=>top.map((value,index)=>value*share+below[index]*(1-share));
const base=Object.fromEntries([...daylight.matchAll(/:root\{([^}]+)\}/g)].flatMap(match=>[...match[1].matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()])));
const themed=(id:string)=>({...base,...Object.fromEntries([...(new RegExp(`:root\\[data-theme=${id}\\]\\{([^}]+)\\}`).exec(daylight)?.[1]??'').matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()]))});
const glass=/\.shell-bar\{view-transition-name:shell-bar;[^}]*background:color-mix\(in srgb,var\(--surface\) (\d+)%,transparent\);-webkit-backdrop-filter:blur\((\d+)px\)/.exec(css);

describe('bottom bar glass',()=>{
  test('is dense enough that text behind it blurs away, and opaque without backdrop-filter',()=>{
    expect(glass).not.toBeNull();
    expect(Number(glass![1])).toBeGreaterThanOrEqual(82);expect(Number(glass![1])).toBeLessThanOrEqual(88);
    expect(Number(glass![2])).toBeGreaterThanOrEqual(24);expect(Number(glass![2])).toBeLessThanOrEqual(30);
    expect(css).toContain('@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.shell-bar{background:var(--surface)}}');
  });
  test('no ancestor of the glass is a backdrop root, so it blurs the page (a view-transition-name on the dock did)',()=>{
    const dock=/\.shell-bar-dock\{[^}]*\}/.exec(css)![0];
    expect(dock).not.toContain('view-transition-name');expect(dock).not.toMatch(/filter|opacity|mask|will-change/);
  });
  test('the active tab is accent with a bold label and an apricot mark, never apricot text',()=>{
    expect(css).toContain('.shell-bar{--tab-ink:var(--muted);--tab-active-ink:var(--accent);--tab-active-weight:700;--tab-mark:var(--signal);');
    expect(css).toContain('.shell-tab.active{color:var(--tab-active-ink);font-weight:var(--tab-active-weight)}');
    expect(css).toMatch(/\.shell-bar-mark::after\{[^}]*background:var\(--tab-mark\)\}/);
    expect(css).not.toContain('shell-bar-pill');
  });
  // Worst case: the glass over solid black, where blur cannot lighten anything.
  for(const {id} of themes)test(`${id}: active and inactive labels keep 4.5:1 on the glass over black, white and the theme shell`,()=>{
    const tokens=themed(id),share=Number(glass![1])/100,surface=channels(tokens['--surface']);
    for(const below of ['#000000','#ffffff',tokens['--shell'],tokens['--accent']]){
      const behind=over(surface,share,channels(below));
      expect(contrast(channels(tokens['--accent']),behind),`accent over ${below}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(channels(tokens['--muted']),behind),`muted over ${below}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
