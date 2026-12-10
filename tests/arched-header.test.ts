import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

// The arched header's condensed shape (user decision 2026-11-27, "A3"): the elliptical curve eases
// into a flat bar with rounded bottom corners, driven by a clip path so only compositor properties move.
const root=join(import.meta.dir,'..');
const css=readFileSync(join(root,'src/shell.css'),'utf8'),header=readFileSync(join(root,'src/lib/shell/ArchedHeader.svelte'),'utf8');

describe('arched header condensing',()=>{
  test('the arch is a clip path between a rest curve and rounded corners, on phones and under a wide hero',()=>{
    expect(css).toContain('--arch-rest:inset(-200px 0 0 round 0 0 50% 50% / 0 0 30px 30px);--arch-condensed:inset(-200px 0 0 round 0 0 var(--radius-card) var(--radius-card))');
    expect(css).toContain('--arch-rest:inset(-200px 0 0 round 0 0 50% 50% / 0 0 40px 40px);--arch-condensed:inset(-200px 0 0 round 0 0 var(--radius-card) var(--radius-card))');
    // The clip keeps the status-bar cover above the arch, and nothing rounds the arch with border-radius any more.
    expect(css).toContain('.shell-header-arch::before{content:\'\';position:absolute;left:0;right:0;bottom:100%;height:200px;background:var(--shell)}');
    expect(css).not.toMatch(/\.shell-header-arch\{[^}]*border-radius/);
  });
  test('the scroll eases the clip path with the arch, and reduced motion snaps it',()=>{
    expect(header).toContain("condenseHeader(arch,[{clipPath:shape('--arch-rest')},{clipPath:shape('--arch-condensed')}].map(frame=>reduced?{...frame,easing:'step-end'}:frame),{distance:span})");
    // Only a highlight's tall hero condenses over its own lift; cover heroes and plain headers keep 96px.
    expect(header).toContain('const tall=hero&&!!heroAction&&!prefersReducedMotion();');
    expect(header).toContain('span=tall?Math.max(96,lift):96;quick=tall?Math.max(72,Math.round(span*.75)):72;');
  });
  test('each row of the condensed bar is centred between the status bar and the flat bottom, by transform',()=>{
    expect(header).toContain('const centre=(top:number,height:number)=>Math.round(((pinned-top-height)-(top-statusBar))/2);');
    expect(header).toContain('...slide(account,accountShift),...slide(hero?lead:null,leadShift)');
  });
  test('the condensed height keeps its measure, so pages reading it do not move',()=>{
    expect(header).toContain('lift=Math.max(0,Math.round(header.offsetHeight-(row.offsetTop+row.offsetHeight*.87+12)))');
    expect(header).toContain("header.parentElement?.style.setProperty('--shell-condensed-height',header.offsetHeight-lift+'px')");
  });
});
