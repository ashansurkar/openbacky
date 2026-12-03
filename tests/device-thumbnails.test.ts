import {describe,expect,test} from 'bun:test';
import {createDeviceThumbnailLoader} from '../src/lib/device-thumbnails';
const jpeg='data:image/jpeg;base64,c2FtcGxl';
const item={id:'external:42',revision:'revision-1'};
describe('Local thumbnail scheduling',()=>{
  test('bounds bridge concurrency, deduplicates requests and caches by revision and pixel size',async()=>{
    let active=0,peak=0,calls=0;const gates:(()=>void)[]=[];
    const loader=createDeviceThumbnailLoader(async input=>{calls++;peak=Math.max(peak,++active);expect(input.size).toBe(512);await new Promise<void>(resolve=>gates.push(resolve));active--;return {data:jpeg};});
    const first=loader.load(item,500),duplicate=loader.load(item,500);
    expect(duplicate).toBe(first);
    const rest=Array.from({length:8},(_,id)=>loader.load({...item,id:String(id)},500));
    expect(calls).toBe(4);
    while(gates.length||active){gates.splice(0).forEach(release=>release());await Bun.sleep(0);}
    await Promise.all([first,...rest]);expect(peak).toBe(4);expect(calls).toBe(9);
    expect(await loader.load(item,500)).toBe(jpeg);expect(calls).toBe(9);loader.dispose();
  });
  test('edited files and higher density thumbnails never reuse lower quality data',async()=>{
    const requests:any[]=[];const loader=createDeviceThumbnailLoader(async input=>{requests.push(input);return {data:jpeg};});
    await loader.load(item,256);await loader.load(item,700);await loader.load({...item,revision:'edited'},700);
    expect(requests.map(input=>input.size)).toEqual([256,768,768]);
    expect(requests[2].items).toEqual([{id:item.id,revision:'edited'}]);loader.dispose();
  });
  test('failed or missing thumbnails are retryable and disposed galleries never return or start queued media',async()=>{
    let calls=0;const loader=createDeviceThumbnailLoader(async()=>{if(++calls===1)throw Error('permission changed');return {data:jpeg};});
    expect(await loader.load(item,512)).toBeNull();expect(await loader.load(item,512)).toBe(jpeg);loader.dispose();
    expect(await loader.load(item,512)).toBeNull();expect(calls).toBe(2);
    const releases:(()=>void)[]=[];let started=0;
    const closing=createDeviceThumbnailLoader(async()=>{started++;await new Promise<void>(resolve=>releases.push(resolve));return {data:jpeg};});
    const pending=Array.from({length:8},(_,id)=>closing.load({...item,id:String(id)},512));
    closing.dispose();releases.forEach(release=>release());expect(await Promise.all(pending)).toEqual(Array(8).fill(null));expect(started).toBe(4);
  });
  test('cache is bounded and never survives a gallery/account boundary',async()=>{
    let calls=0;const fetchThumbnail=async()=>{calls++;return {data:jpeg};};const first=createDeviceThumbnailLoader(fetchThumbnail);
    for(let id=0;id<65;id++)await first.load({...item,id:String(id)},512);
    await first.load({...item,id:'0'},512);expect(calls).toBe(66);first.dispose();
    const next=createDeviceThumbnailLoader(fetchThumbnail);await next.load({...item,id:'0'},512);expect(calls).toBe(67);next.dispose();
  });
});
