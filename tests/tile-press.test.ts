import {expect,test} from 'bun:test';
import {createTilePress,type TilePressState} from '../src/lib/tile-press';
import {visibleBand} from '../src/lib/drag-select';

/** A tile press driven by hand: `fire()` runs the pending hold timer as if 450ms passed. */
function harness(initial:Partial<TilePressState>={}){
  const state:TilePressState={selectable:true,selectionMode:false,canDrag:true,hasMore:true,...initial},log:string[]=[];
  let pending:(()=>void)|null=null;
  const press=createTilePress({state:()=>state,
    onPressing:value=>log.push('pressing:'+value),
    // Selecting the tile turns selection mode on, as every grid's onSelect does.
    onHold:()=>{log.push('select');state.selectionMode=true;},
    onMore:()=>log.push('more'),
    onDrag:phase=>log.push('drag:'+phase),
    schedule:run=>{pending=run;return 1;},unschedule:()=>{pending=null;}});
  const touch=(x=20,y=20)=>({x,y,pointerType:'touch',button:0});
  return {state,log,press,touch,fire(){const run=pending;pending=null;run?.();},click(){return press.click()?(state.selectionMode?'toggle':'open'):'none';}};
}

test('holding a tile selects it at once, and the release never opens the viewer',()=>{
  const {log,press,touch,fire,click,state}=harness();
  press.down(touch());expect(log).toEqual(['pressing:true']);
  fire();
  // Selected the moment the hold is reached, before any release, with the press-in still shown.
  expect(log).toEqual(['pressing:true','select']);expect(state.selectionMode).toBe(true);
  press.up(touch());expect(log.at(-1)).toBe('pressing:false');
  expect(click()).toBe('none');
  expect(state.selectionMode).toBe(true);expect(log).not.toContain('more');
  // The next tap acts normally: it toggles, since selection mode stayed on.
  press.down(touch());press.up(touch());expect(click()).toBe('toggle');
});

test('Android cancelling a held press, then clicking late, still does not open the viewer',()=>{
  const {press,touch,fire,click,log}=harness();
  press.down(touch());fire();press.cancel();
  expect(click()).toBe('none');expect(log).toContain('select');
});

test('a hold with no click afterwards does not swallow the next tap',()=>{
  const {press,touch,fire,click,state}=harness();
  press.down(touch());fire();press.up(touch());
  state.selectionMode=false;
  press.down(touch());press.up(touch());expect(click()).toBe('open');
});

test('a short tap opens, and a vertical swipe scrolls without selecting',()=>{
  const {press,touch,click,log,fire}=harness();
  press.down(touch());press.up(touch());expect(click()).toBe('open');
  press.down(touch());press.move({x:21,y:60});fire();
  expect(log).not.toContain('select');expect(press.held).toBe(false);
});

test('hold then move drags across tiles; a sideways start while selecting drags at once',()=>{
  const first=harness();
  first.press.down(first.touch());first.fire();first.press.move({x:60,y:24});first.press.move({x:90,y:200});first.press.up({x:90,y:200});
  expect(first.log.filter(item=>item.startsWith('drag'))).toEqual(['drag:start','drag:move','drag:move','drag:end']);
  expect(first.click()).toBe('none');
  const second=harness({selectionMode:true});
  second.press.down(second.touch());second.press.move({x:40,y:24});
  expect(second.log.filter(item=>item.startsWith('drag'))).toEqual(['drag:start','drag:move']);
  second.press.cancel();expect(second.log.at(-1)).toBe('drag:end');
});

test('tiles that cannot be selected keep the hold-and-release action sheet',()=>{
  const {press,touch,fire,click,log}=harness({selectable:false});
  press.down(touch());fire();expect(log).not.toContain('select');
  press.up(touch());expect(log).toContain('more');expect(click()).toBe('none');
});

test('mouse presses are left to click and right-click',()=>{
  const {press,fire,click,log}=harness();
  press.down({x:0,y:0,pointerType:'mouse',button:0});fire();press.up({x:0,y:0});
  expect(log).toEqual([]);expect(click()).toBe('open');
});

test('the auto-scroll band starts below the header and ends above a bottom bar',()=>{
  const view={top:0,bottom:844};
  expect(visibleBand(view,[{top:0,bottom:96},{top:700,bottom:832}])).toEqual({top:96,bottom:700});
  // A bar slid off screen (drag-selecting) no longer counts.
  expect(visibleBand(view,[{top:870,bottom:1000}])).toEqual(view);
  // Bars that would leave almost nothing fall back to the whole view.
  expect(visibleBand(view,[{top:0,bottom:400},{top:450,bottom:844}])).toEqual(view);
});
