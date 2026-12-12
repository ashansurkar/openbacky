import {test,expect,describe,beforeAll,afterAll} from 'bun:test';
import {spawn} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from 'bun:sqlite';
import {SHARE_PAGE_PATH,sharePreviewTags,withSharePreview} from '../server/share-preview';

const token='A'.repeat(43);
const meta=(html:string,name:string)=>new RegExp(`<meta (?:property|name)="${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}" content="([^"]*)"/>`).exec(html)?.[1]??null;

describe('share preview tags',()=>{
  test('only exact shared-link addresses get a preview',()=>{
    expect(SHARE_PAGE_PATH.exec('/s/'+token)?.[1]).toBe(token);
    expect(SHARE_PAGE_PATH.exec('/s/'+token+'/')?.[1]).toBe(token);
    for(const path of ['/s/short','/s/'+token+'/extra','/s/'+token+'A','/api/public/'+token,'/x/s/'+token])expect(SHARE_PAGE_PATH.exec(path)).toBeNull();
  });
  test('an album link names the album and shows its cover',()=>{
    const tags=sharePreviewTags({kind:'album',name:'Goa trip',allowDownload:true,coverId:'cover-1'},'https://photos.example/',token);
    expect(meta(tags,'og:title')).toBe('Goa trip');
    expect(meta(tags,'og:description')).toBeNull();
    expect(meta(tags,'description')).toBeNull();
    expect(meta(tags,'og:image')).toBe(`https://photos.example/api/public/${token}/thumbnail?entry=cover-1&amp;variant=library`);
    expect(meta(tags,'og:image:width')).toBeNull();
  });
  test('file and folder links name who shared them, never the file or folder name',()=>{
    const file=sharePreviewTags({kind:'file',name:'Photo card 2026-12-12 07.07.jpg',allowDownload:true,coverId:'p1',sharedBy:'Asha'},'https://photos.example',token);
    expect(meta(file,'og:title')).toBe('Shared by Asha');
    expect(file).not.toContain('Photo card');
    expect(meta(sharePreviewTags({kind:'folder',name:'Receipts',allowDownload:false,coverId:null,sharedBy:'Asha'},null,token),'og:title')).toBe('Shared by Asha');
    expect(meta(sharePreviewTags({kind:'file',name:'a.pdf',allowDownload:false,coverId:null},null,token),'og:title')).toBe('openBacky');
    expect(meta(sharePreviewTags({kind:'file',name:'a.pdf',allowDownload:false,coverId:null,sharedBy:'\u202e\u200b '},null,token),'og:title')).toBe('openBacky');
    expect([...meta(sharePreviewTags({kind:'file',name:'a',allowDownload:true,coverId:null,sharedBy:'é'.repeat(500)},null,token),'og:title')!].length).toBe(90);
  });
  test('unknown, locked and revoked links all get the same generic preview',()=>{
    const generic=sharePreviewTags(null,'https://photos.example',token);
    expect(meta(generic,'og:title')).toBe('openBacky');
    expect(meta(generic,'og:image')).toBe('https://photos.example/icons/brand/social-card-1200x630.png');
    expect(generic).not.toContain(token);
  });
  test('without a configured origin no image address is guessed',()=>{
    const tags=sharePreviewTags({kind:'album',name:'Trip',allowDownload:true,coverId:'cover-1'},null,token);
    expect(meta(tags,'og:image')).toBeNull();
    expect(meta(tags,'og:title')).toBe('Trip');
  });
  test('names are escaped, stripped of control and direction characters, and bounded',()=>{
    const tags=sharePreviewTags({kind:'album',name:'"><script>alert(1)</script>\u202e\u0000 $& \'x\'',allowDownload:true,coverId:null},'https://photos.example',token);
    expect(tags).not.toContain('<script>');
    expect(tags).not.toContain('\u202e');
    expect(meta(tags,'og:title')).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; &#39;x&#39;');
    expect([...meta(sharePreviewTags({kind:'album',name:'é'.repeat(500),allowDownload:true,coverId:null},null,token),'og:title')!].length).toBe(120);
    expect(meta(sharePreviewTags({kind:'album',name:'\u200b \u0007',allowDownload:true,coverId:null},null,token),'og:title')).toBe('openBacky');
  });
  test('tags go before </head> literally, even with replacement patterns in the text',()=>{
    const shell='<html><head><meta charset="utf-8"/></head><body></body></html>';
    expect(withSharePreview(shell,'<meta name="x" content="$& $1 $$"/>')).toBe('<html><head><meta charset="utf-8"/><meta name="x" content="$& $1 $$"/></head><body></body></html>');
    expect(withSharePreview('<p>no head</p>','<meta/>')).toBe('<p>no head</p>');
  });
});

// The self-hosted server serves the built shell; build the frontend first (bun run build).
const built=existsSync('build/index.html');
describe.skipIf(!built)('self-hosted shared link pages',()=>{
  const data=mkdtempSync(join(tmpdir(),'openbacky-share-preview-'));
  let child:any,base='',cookie='',logs='';
  const origin='http://photos.example';
  async function api(path:string,{method='GET',body,raw,type}:{method?:string;body?:any;raw?:Uint8Array;type?:string}={}){
    const response=await fetch(base+'/api'+path,{method,headers:{'X-Openbacky':'1',...(cookie?{Cookie:cookie}:{}),...(raw?{'X-Upload-Id':crypto.randomUUID()}:{}),'Content-Type':type||'application/json'},body:raw??(body===undefined?undefined:JSON.stringify(body))});
    const text=await response.text();let value:any;try{value=JSON.parse(text);}catch{value=text;}
    return {status:response.status,value,headers:response.headers};
  }
  const page=async(path:string,method='GET')=>{const response=await fetch(base+path,{method});return {status:response.status,html:await response.text(),headers:response.headers};};
  const tokenOf=(path:string)=>path.split('/').at(-1)!;
  let photo:any,albumLink='',fileLink='',lockedLink='',folderLink='';
  beforeAll(async()=>{
    child=spawn(process.execPath,['server/index.ts'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',DATA_DIR:data,SETUP_TOKEN:'test-setup-key-long-enough-key',PUBLIC_ORIGIN:origin}});
    await new Promise<void>((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error('Server startup timeout: '+logs)),10000);
      child.stderr.on('data',(d:any)=>logs+=d);
      child.stdout.on('data',(d:any)=>{logs+=d;const match=/listening on 127.0.0.1:(\d+)/.exec(String(d));if(match){base='http://127.0.0.1:'+match[1];clearTimeout(timeout);resolve();}});
      child.once('exit',(code:number)=>{clearTimeout(timeout);reject(new Error('Server exited '+code+': '+logs));});
    });
    const setup=await api('/auth/setup',{method:'POST',body:{email:'owner@example.com',password:'long-test-password',setupToken:'test-setup-key-long-enough-key'}});
    cookie=setup.headers.get('set-cookie')!.split(';')[0];
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    photo=(await api('/upload?name=beach.png',{method:'PUT',raw:png,type:'image/png'})).value.entry;
    const album=(await api('/albums',{method:'POST',body:{title:'Goa "trip" <2026>',entryIds:[photo.id]}})).value.album;
    albumLink=(await api('/albums/'+album.id+'/links',{method:'POST',body:{minutes:60,allowDownload:true}})).value.path;
    fileLink=(await api('/shares',{method:'POST',body:{entryId:photo.id,hours:1,allowDownload:false}})).value.path;
    lockedLink=(await api('/shares',{method:'POST',body:{entryId:photo.id,hours:1,password:'link-test-password'}})).value.path;
    const folder=(await api('/folders',{method:'POST',body:{name:'Receipts'}})).value.entry;
    folderLink=(await api('/shares',{method:'POST',body:{entryId:folder.id,hours:1}})).value.path;
  });
  afterAll(async()=>{if(child?.exitCode===null)await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGTERM');});rmSync(data,{recursive:true,force:true});});

  test('an album link previews its title and cover without a session',async()=>{
    expect(albumLink).toMatch(/^\/s\//);
    const {status,html,headers}=await page(albumLink);
    expect(status).toBe(200);
    expect(headers.get('cache-control')).toBe('private, no-store');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    expect(meta(html,'og:title')).toBe('Goa &quot;trip&quot; &lt;2026&gt;');
    expect(meta(html,'og:image')).toBe(`${origin}/api/public/${tokenOf(albumLink)}/thumbnail?entry=${photo.id}&amp;variant=library`);
    expect(html).toContain('<body');
    // The preview image is the public thumbnail route, which the link already allows.
    const thumbnail=await fetch(base+`/api/public/${tokenOf(albumLink)}/thumbnail?entry=${photo.id}&variant=library`);
    expect([200,202]).toContain(thumbnail.status);
  });
  test('a file link previews the file and its sharer; a folder link shows no image of its contents',async()=>{
    const db=new Database(join(data,'openbacky.sqlite'));db.prepare("UPDATE users SET display_name='Asha'").run();db.close();
    const file=(await page(fileLink)).html;
    expect(meta(file,'og:title')).toBe('Shared by Asha');
    expect(meta(file,'og:description')).toBeNull();
    expect(file).not.toContain('beach.png');
    expect(meta(file,'og:image')).toContain(`/api/public/${tokenOf(fileLink)}/thumbnail?entry=${photo.id}`);
    const folder=(await page(folderLink)).html;
    expect(meta(folder,'og:title')).toBe('Shared by Asha');
    expect(meta(folder,'og:image')).toBe(origin+'/icons/brand/social-card-1200x630.png');
  });
  test('password, unknown, expired and revoked links are indistinguishable',async()=>{
    const generic=(await page('/s/'+'Z'.repeat(43))).html;
    expect(meta(generic,'og:title')).toBe('openBacky');
    expect((await page(lockedLink)).html).toBe(generic);
    const db=new Database(join(data,'openbacky.sqlite'));
    db.prepare('UPDATE shares SET expires=1 WHERE token_hash=?').run(new Bun.CryptoHasher('sha256').update(tokenOf(fileLink)).digest('hex'));db.close();
    expect((await page(fileLink)).html).toBe(generic);
    const links=(await api('/shares')).value.shares;
    const folderShare=links.find((share:any)=>share.name==='Receipts');
    expect((await api('/shares/'+folderShare.id,{method:'DELETE'})).status).toBe(200);
    expect((await page(folderLink)).html).toBe(generic);
  });
  test('HEAD answers without a body and other pages keep the plain shell',async()=>{
    const head=await page(albumLink,'HEAD');
    expect(head.status).toBe(200);expect(head.html).toBe('');
    const plain=(await page('/albums')).html;
    expect(meta(plain,'og:title')).toBeNull();
  });
});
