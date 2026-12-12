import {test,expect,describe,afterEach} from 'bun:test';
import {COVER_WAIT_MS,SEND_LINK_ALLOWS_DOWNLOAD,SEND_LINK_MINUTES,linkSettled,previewReady,rememberImportMode,rememberedImportMode,sendLinkTitle} from '../src/lib/send-as-link';
import {canOpenShareSheet,sendLink} from '../src/lib/send-link';

describe('send as link',()=>{
  test('links last 30 days, the longest quick link both runtimes accept, and allow saving originals',()=>{
    expect(SEND_LINK_MINUTES).toBe(30*24*60);
    expect(SEND_LINK_ALLOWS_DOWNLOAD).toBe(true);
  });
  test('the collection title names the sender, which chat previews show',()=>{
    const day=new Date(2026,11,10);
    expect(sendLinkTitle({displayName:'Asha',username:'asha'},day)).toMatch(/^Shared by Asha · /);
    expect(sendLinkTitle({displayName:null,username:'asha.k'},day)).toMatch(/^Shared by asha\.k · /);
    expect(sendLinkTitle({displayName:'  ',username:null},day)).toMatch(/^Shared photos · /);
    expect(sendLinkTitle({displayName:'A'.repeat(300),username:null},day).length).toBeLessThanOrEqual(200);expect(sendLinkTitle({displayName:'😀'.repeat(150),username:null},day).length).toBeLessThanOrEqual(200);expect(sendLinkTitle({displayName:'A'.repeat(300),username:null},day)).toMatch(/ · \S/);
  });
  test('the chat preview can show a photo once the first file and its preview exist',()=>{
    const now=1_000_000;
    expect(previewReady({expected:3,arrived:0,coverReady:false,firstArrivedAt:null},now)).toBe(false);
    expect(previewReady({expected:3,arrived:1,coverReady:false,firstArrivedAt:now},now)).toBe(false);
    expect(previewReady({expected:3,arrived:1,coverReady:true,firstArrivedAt:now},now)).toBe(true);
    // A slow preview stops counting after a while; the chat preview then shows the openBacky card.
    expect(previewReady({expected:3,arrived:1,coverReady:false,firstArrivedAt:now-COVER_WAIT_MS},now)).toBe(true);
  });
  test('watching stops only when every file has arrived and the preview is settled',()=>{
    const now=1_000_000;
    expect(linkSettled({expected:3,arrived:1,coverReady:true,firstArrivedAt:now},now)).toBe(false);
    expect(linkSettled({expected:3,arrived:3,coverReady:false,firstArrivedAt:now},now)).toBe(false);
    expect(linkSettled({expected:3,arrived:3,coverReady:true,firstArrivedAt:now},now)).toBe(true);
  });
  test('the last choice is remembered and storage failures fall back to Folder',()=>{
    const store=new Map<string,string>();
    (globalThis as any).localStorage={getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value)};
    expect(rememberedImportMode()).toBe('folder');
    rememberImportMode('link');expect(rememberedImportMode()).toBe('link');
    store.set('openbacky.share-import.mode','unexpected');expect(rememberedImportMode()).toBe('folder');
    (globalThis as any).localStorage={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
    expect(rememberedImportMode()).toBe('folder');expect(()=>rememberImportMode('album')).not.toThrow();
    delete (globalThis as any).localStorage;
  });
});

describe('sending a link outside the Android app',()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const use=(value:any)=>Object.defineProperty(globalThis,'navigator',{value,configurable:true});
  afterEach(()=>{if(original)Object.defineProperty(globalThis,'navigator',original);});
  test('the browser share sheet gets the link and title',async()=>{
    const shared:any[]=[];use({share:async(data:any)=>{shared.push(data);},clipboard:{writeText:async()=>{throw Error('unused');}}});
    expect(await canOpenShareSheet()).toBe(true);
    expect(await sendLink('https://app.example/s/abc','Shared by Asha')).toBe('sent');
    expect(shared).toEqual([{url:'https://app.example/s/abc',title:'Shared by Asha'}]);
  });
  test('dismissing the sheet is not an error and does not copy',async()=>{
    let copied=false;use({share:async()=>{throw Object.assign(Error('closed'),{name:'AbortError'});},clipboard:{writeText:async()=>{copied=true;}}});
    expect(await sendLink('https://app.example/s/abc')).toBe('cancelled');expect(copied).toBe(false);
  });
  test('without a share sheet the link is copied, and a blocked clipboard is reported',async()=>{
    let copied='';use({clipboard:{writeText:async(text:string)=>{copied=text;}}});
    expect(await canOpenShareSheet()).toBe(false);
    expect(await sendLink('https://app.example/s/abc')).toBe('copied');expect(copied).toBe('https://app.example/s/abc');
    use({clipboard:{writeText:async()=>{throw Error('denied');}}});
    expect(await sendLink('https://app.example/s/abc')).toBe('failed');
  });
});
