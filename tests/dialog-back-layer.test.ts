import {describe,expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {closeTopBackLayer,registerBackLayer} from '../src/lib/native-back-navigation';
import {dialogBackLayer} from '../src/lib/dialog';

describe('dialog Back layers',()=>{
  test('an open dialog closes before the viewer beneath it, then releases its layer',()=>{
    const closed:string[]=[];
    const releaseViewer=registerBackLayer(()=>closed.push('viewer'));
    let open=true;const dialog=dialogBackLayer(()=>{closed.push('dialog');open=false;dialog.update(open);});
    dialog.update(open);
    expect(closeTopBackLayer()).toBe(true);
    expect(closed).toEqual(['dialog']);
    expect(closeTopBackLayer()).toBe(true);
    expect(closed).toEqual(['dialog','viewer']);
    releaseViewer();
    expect(closeTopBackLayer()).toBe(false);
  });

  test('a busy dialog swallows Back instead of letting it reach the page',()=>{
    const closed:string[]=[];let dismissable=false;
    const releaseViewer=registerBackLayer(()=>closed.push('viewer'));
    const dialog=dialogBackLayer(()=>{if(dismissable)closed.push('dialog');});
    dialog.update(true);
    expect(closeTopBackLayer()).toBe(true);
    expect(closed).toEqual([]);
    dismissable=true;
    expect(closeTopBackLayer()).toBe(true);
    expect(closed).toEqual(['dialog']);
    dialog.destroy();releaseViewer();
  });

  test('registers once while open, and closing or unmounting releases it',()=>{
    const dialog=dialogBackLayer(()=>{});
    dialog.update(true);dialog.update(true);
    dialog.update(false);
    expect(closeTopBackLayer()).toBe(false);
    dialog.update(true);dialog.destroy();
    expect(closeTopBackLayer()).toBe(false);
  });

  test('AppDialog keeps its layer for the open state and moves with the motion library',()=>{
    const source=readFileSync('src/lib/AppDialog.svelte','utf8');
    expect(source).toContain('dialogBackLayer(');
    expect(source).toContain('$: back.update(open)');
    expect(source).toContain("from './animation'");
    expect(source).not.toContain('motion/');
    // The viewer's delete confirmation is an AppDialog, so it is a Back layer above the viewer.
    expect(readFileSync('src/lib/MediaViewer.svelte','utf8')).toMatch(/<AppDialog bind:open=\{confirmDelete\}/);
  });
});
