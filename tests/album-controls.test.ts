import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {albumCountLine} from '../src/lib/album-hero';
import {albumViewChanged,readAlbumViewState} from '../src/lib/album-view-state';
import {themes} from '../src/lib/theme';

// Album page controls, option B (2026-11-27): the count line on the cover and the View options dot.
describe('album count line',()=>{
  test('your own album gives the count and how many can add, never "Yours"',()=>{
    expect(albumCountLine({count:12,contributors:2})).toBe('12 items · 2 people can add');
    expect(albumCountLine({count:1})).toBe('1 item');
    expect(albumCountLine({count:0,contributors:1})).toBe('0 items');
    expect(albumCountLine({count:12,contributors:2})).not.toContain('Yours');
  });
  test('a partly loaded album without a total says there are more',()=>{
    expect(albumCountLine({count:1,more:true})).toBe('1＋ items');
    expect(albumCountLine({count:40,more:true})).toBe('40＋ items');
  });
  test('received albums name who shared them, or say shared with you',()=>{
    expect(albumCountLine({count:5,received:true,sharedBy:'Jamie',own:false})).toBe('5 items · Shared by Jamie');
    expect(albumCountLine({count:5,received:true,sharedBy:null,own:false,contributors:3})).toBe('5 items · Shared with you · 3 people can add');
    expect(albumCountLine({count:5,own:false})).toBe('5 items · Shared with you');
  });
});

describe('View options dot',()=>{
  const defaults=readAlbumViewState(new URLSearchParams(),true);
  test('the default album view has no dot',()=>{
    expect(albumViewChanged(defaults)).toBe(false);
    expect(albumViewChanged({...defaults,name:'   '})).toBe(false);
  });
  test('any filter, sort or grouping away from the defaults marks it',()=>{
    for(const change of [{fileType:'video'},{fileType:'image'},{favourite:true},{tag:'11111111-1111-4111-8111-111111111111'},{from:'2026-01-01'},{to:'2026-02-01'},{name:'beach'},{sort:'uploaded'},{direction:'asc'},{grouping:'day'}] as const)
      expect(albumViewChanged({...defaults,...change}),JSON.stringify(change)).toBe(true);
  });
  test('a view read from the address marks it the same way',()=>{
    expect(albumViewChanged(readAlbumViewState(new URLSearchParams('kind=video'),true))).toBe(true);
    expect(albumViewChanged(readAlbumViewState(new URLSearchParams('group=month'),true))).toBe(false);
  });
});

// Contrast: the count line is on-shell text (on the hero scrim, covered by album-hero.test.ts, or on the
// plain shell); the apricot marks are fills with an ink ring, so they need 3:1 against what touches them.
function channels(hex:string){return hex.slice(1).match(/../g)!.map(value=>parseInt(value,16));}
function luminance(rgb:number[]){const [r,g,b]=rgb.map(value=>value/255).map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;}
const contrast=(a:string,b:string)=>{const [bright,dark]=[luminance(channels(a)),luminance(channels(b))].sort((x,y)=>y-x);return (bright+.05)/(dark+.05);};
describe('album controls contrast',()=>{
  const daylight=readFileSync(join(import.meta.dir,'..','src/daylight.css'),'utf8');
  const base=Object.fromEntries([...daylight.matchAll(/:root\{([^}]+)\}/g)].flatMap(match=>[...match[1].matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()])));
  const themed=(id:string)=>({...base,...Object.fromEntries([...(new RegExp(`:root\\[data-theme=${id}\\]\\{([^}]+)\\}`).exec(daylight)?.[1]??'').matchAll(/(--[\w-]+):([^;]+)/g)].map(token=>[token[1],token[2].trim()]))});
  for(const {id} of themes)test(`${id}: count line, dot ring and solid Add pass`,()=>{
    const t=themed(id);
    expect(contrast(t['--on-shell'],t['--shell'])).toBeGreaterThanOrEqual(4.5);
    // The dot's ring is --shade: the ink in the light themes, near-black on the dark one.
    const shade=t['--shade'].startsWith('var(')?t[t['--shade'].slice(4,-1)]:t['--shade'];
    expect(contrast(t['--signal'],shade)).toBeGreaterThanOrEqual(3);
    expect(contrast(t['--ink'],t['--surface'])).toBeGreaterThanOrEqual(3);
    expect(contrast(t['--on-accent'],t['--accent'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t['--accent'],t['--tint'])).toBeGreaterThanOrEqual(4.5);
  });
  test('the dot is a mark with a shade ring, and the count line is not apricot',()=>{
    const controls=readFileSync(join(import.meta.dir,'..','src/lib/CollectionControls.svelte'),'utf8'),css=readFileSync(join(import.meta.dir,'..','src/shell.css'),'utf8');
    expect(controls).toContain('.view-dot{position:absolute;top:7px;right:7px;width:10px;height:10px;border-radius:50%;background:var(--signal);box-shadow:0 0 0 2px var(--shade)}');
    expect(css).toContain('.shell-header.has-backdrop .shell-header-title .shell-header-detail{margin-top:6px;color:var(--on-shell)}');
    expect(css).not.toMatch(/shell-header-detail[^}]*--signal/);
  });
});
