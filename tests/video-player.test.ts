import {expect,test} from 'bun:test';
import {parsePlayerPreferences,qualityPlaylistURL,tapZone} from '../src/lib/video-player';

const master='/entries/video-1/stream?video=version-1&asset=master.m3u8';

test('adaptive quality uses the master playlist',()=>{
  expect(qualityPlaylistURL(master,[720,1080],null)).toBe(master);
});

test('manual quality resolves its exact variant playlist',()=>{
  expect(qualityPlaylistURL(master,[720,1080],720)).toBe('/entries/video-1/stream?video=version-1&asset=v0.m3u8');
});

test('unadvertised quality cannot name an arbitrary asset',()=>{
  expect(qualityPlaylistURL(master,[720,1080],2160)).toBe(master);
});

test('stored player preferences are validated before use',()=>{
  expect(parsePlayerPreferences('{"volume":0.4,"muted":true,"quality":"720"}')).toEqual({volume:.4,muted:true,quality:'720'});
  expect(parsePlayerPreferences('{"volume":7,"muted":"yes","quality":"../v0"}')).toEqual({volume:1,muted:false,quality:'auto'});
  // The Playback sheet's Original choice is remembered too, and nothing that only resembles it.
  expect(parsePlayerPreferences('{"quality":"original"}').quality).toBe('original');
  for(const quality of ['Original','original ','originals','orig'])expect(parsePlayerPreferences(JSON.stringify({quality})).quality).toBe('auto');
  for(const raw of [null,'','not json','null','[]'])expect(parsePlayerPreferences(raw)).toEqual({volume:1,muted:false,quality:'auto'});
});

test('double-tap zones split the picture into thirds',()=>{
  expect([10,150,300].map(x=>tapZone(x,390))).toEqual(['back','center','forward']);
});

import {controlsHideDelay,createControlsTimer} from '../src/lib/video-player';
function fakeClock(){
  let now=0,id=0;const queue=new Map<number,{at:number;run:()=>void}>();
  return{timers:{set:(run:()=>void,ms:number)=>{queue.set(++id,{at:now+ms,run});return id;},clear:(handle:unknown)=>{queue.delete(handle as number);}},
    advance(ms:number){now+=ms;for(const [key,item] of [...queue])if(item.at<=now){queue.delete(key);item.run();}}};
}
test('controls hide 3 seconds after the last interaction while playing',()=>{
  const clock=fakeClock(),log:boolean[]=[];let playing=true;
  const controls=createControlsTimer(()=>playing,visible=>log.push(visible),{timers:clock.timers});
  expect(controlsHideDelay).toBe(3000);
  controls.reveal();clock.advance(2999);expect(controls.visible).toBe(true);
  clock.advance(1);expect(controls.visible).toBe(false);expect(log).toEqual([false]);
  // A tap brings them back and restarts the countdown.
  controls.reveal();clock.advance(2000);controls.reveal();clock.advance(2000);expect(controls.visible).toBe(true);
  clock.advance(1000);expect(controls.visible).toBe(false);expect(log).toEqual([false,true,false]);
  playing=false;
});
test('controls stay while paused, hovered or open, and hide later once allowed',()=>{
  const clock=fakeClock();let allowed=false;
  const controls=createControlsTimer(()=>allowed,()=>{},{timers:clock.timers});
  controls.reveal();clock.advance(10000);expect(controls.visible).toBe(true);
  allowed=true;controls.schedule();clock.advance(3000);expect(controls.visible).toBe(false);
});
test('a timer that runs out after the state changed does not hide',()=>{
  const clock=fakeClock();let allowed=true;
  const controls=createControlsTimer(()=>allowed,()=>{},{timers:clock.timers});
  controls.reveal();clock.advance(1500);allowed=false;clock.advance(2000);expect(controls.visible).toBe(true);
  controls.hide();expect(controls.visible).toBe(false);
});

import {bottomSpace} from '../src/lib/video-player';
test('the glass bar clears the action bar, including its safe-area padding',()=>{
  // An 844px viewer whose action bar (with a 48px navigation inset) starts at 690.
  expect(bottomSpace({bottom:844},{top:690,height:154})).toBe(154);
  expect(bottomSpace({bottom:844},{top:690.4,height:153.6})).toBe(154);
  // Fullscreen hides the bar: the glass bar drops to the safe area.
  expect(bottomSpace({bottom:844},{top:0,height:0})).toBe(0);expect(bottomSpace({bottom:844},null)).toBe(0);
  expect(bottomSpace({bottom:844},{top:900,height:40})).toBe(0);
});
