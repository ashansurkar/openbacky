import {expect,test} from 'bun:test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {contentDisposition,downloadFile,downloadTypes} from '../server/download-headers';

type Case={name:string;stored:string;rendered?:boolean;header:string;type:string;legacy:string;app:string};
const fixture=JSON.parse(readFileSync(join(import.meta.dir,'fixtures/android-native/download-names.json'),'utf8')) as {url:string;before:{header:string;type:string;legacy:string};types:Record<string,string>;downloads:Case[]};

// Android 14 and older (URLUtil.guessFileNameRfc2616): this pattern must reach the end of the header, and a
// known extension that disagrees with the response type is swapped for the type's own. DownloadPolicyTest
// runs the real Android code against the same fixture, and checks Android's table matches downloadTypes.
const androidTypes:Record<string,string>={...downloadTypes,html:'text/html',htm:'text/html',svg:'image/svg+xml',xml:'text/xml',bin:'application/octet-stream'};
const androidExtensions:Record<string,string>={'image/jpeg':'jpg','application/octet-stream':'bin','text/plain':'txt','application/pdf':'pdf','video/mp4':'mp4','image/heic':'heic'};
function legacyName(url:string,header:string,type:string){
  let name=/attachment;\s*filename\s*=\s*("?)([^"]*)\1\s*$/i.exec(header)?.[2]??null;
  if(name===null){const path=decodeURIComponent(url).split('?')[0];name=path.endsWith('/')?'downloadfile':path.slice(path.lastIndexOf('/')+1);}
  const dot=name.indexOf('.');
  if(dot<0)return name+'.'+(androidExtensions[type]||'bin');
  const known=androidTypes[name.slice(name.lastIndexOf('.')+1).toLowerCase()];
  return name.slice(0,dot)+(known&&known!==type?'.'+androidExtensions[type]:name.slice(dot));
}

test('before: the old header saves every original as download.bin on Android 14 and older',()=>{
  expect(legacyName(fixture.url,fixture.before.header,fixture.before.type)).toBe(fixture.before.legacy);
  // A real name in the fallback alone does not help while filename* follows it, nor while the type stays generic.
  expect(legacyName(fixture.url,"attachment; filename=\"IMG_1234.jpg\"; filename*=UTF-8''IMG_1234.jpg",'image/jpeg')).toBe('download.jpg');
  expect(legacyName(fixture.url,'attachment; filename="IMG_1234.jpg"','application/octet-stream')).toBe('IMG_1234.bin');
});

test('after: every fixture download keeps its name and a type that matches its extension',()=>{
  expect(fixture.types).toEqual({...downloadTypes});
  for(const item of fixture.downloads){
    const saved=downloadFile(item.name,item.stored,item.rendered);
    expect(saved.type).toBe(item.type);
    expect(contentDisposition(saved.name)).toBe(item.header);
    expect(legacyName(fixture.url,item.header,item.type)).toBe(item.legacy);
  }
});

test('active and unknown content stays generic binary',()=>{
  for(const name of ['page.html','page.htm','index.xhtml','logo.svg','feed.xml','app.js','module.mjs','setup.exe','app.apk','archive.rar','raw.cr3','README'])
    expect(downloadFile(name,'text/html').type).toBe('application/octet-stream');
  expect(downloadFile('README','image/svg+xml')).toEqual({name:'README',type:'application/octet-stream'});
  expect(downloadFile('photo.','image/jpeg')).toEqual({name:'photo.jpg',type:'image/jpeg'});
  expect(downloadFile('','video/mp4')).toEqual({name:'download.mp4',type:'video/mp4'});
  expect(downloadFile('scan.PDF','application/octet-stream')).toEqual({name:'scan.PDF',type:'application/pdf'});
  // A rendered edit follows the bytes; an unedited original keeps its own name.
  expect(downloadFile('IMG.CR2','image/png',true)).toEqual({name:'IMG.png',type:'image/png'});
  expect(downloadFile('IMG.jpeg','image/jpeg',true)).toEqual({name:'IMG.jpeg',type:'image/jpeg'});
  expect(downloadFile('IMG.CR2','image/x-canon-cr2')).toEqual({name:'IMG.CR2',type:'image/x-canon-cr2'});
});

test('unlisted extensions keep a passive stored type; inherited keys and dot-files cannot bend the answer',()=>{
  expect(downloadFile('clip.hevc','video/hevc')).toEqual({name:'clip.hevc',type:'video/hevc'});
  expect(downloadFile('raw.CR3','image/x-canon-cr3; q=1')).toEqual({name:'raw.CR3',type:'image/x-canon-cr3'});
  for(const [name,stored] of [['logo.svgz','image/svg+xml'],['page.html','text/html'],['app.apk','application/vnd.android.package-archive'],['feed.atom','application/atom+xml']])
    expect(downloadFile(name,stored).type).toBe('application/octet-stream');
  for(const name of ['x.constructor','x.__proto__','x.toString','x.hasOwnProperty'])expect(downloadFile(name,null)).toEqual({name,type:'application/octet-stream'});
  for(const stored of ['constructor','__proto__','toString'])expect(downloadFile('notes',stored)).toEqual({name:'notes',type:'application/octet-stream'});
  expect(downloadFile('.bashrc','text/plain')).toEqual({name:'.bashrc',type:'text/plain'});
  expect(downloadFile('.jpg','image/jpeg')).toEqual({name:'.jpg',type:'image/jpeg'});
  expect(downloadFile('...','image/jpeg').name).toBe('...');
});

test('names that are not plain ASCII keep a safe fallback beside filename*',()=>{
  expect(contentDisposition('a "quoted" \\name.jpg')).toBe("attachment; filename=\"a _quoted_ _name.jpg\"; filename*=UTF-8''a%20%22quoted%22%20%5Cname.jpg");
  expect(contentDisposition('line\r\nbreak.jpg')).toBe("attachment; filename=\"line__break.jpg\"; filename*=UTF-8''line%0D%0Abreak.jpg");
  expect(contentDisposition('broken \ud800.jpg')).toBe("attachment; filename=\"broken _.jpg\"; filename*=UTF-8''broken%20%EF%BF%BD.jpg");
  expect(contentDisposition("it's (1) *final*!.pdf")).toBe("attachment; filename=\"it's (1) *final*!.pdf\"");
  expect(contentDisposition('a%20b.jpg')).toBe("attachment; filename=\"a%20b.jpg\"; filename*=UTF-8''a%2520b.jpg");
  expect(contentDisposition('Summer ☀.mp4','inline')).toBe("inline; filename=\"Summer _.mp4\"; filename*=UTF-8''Summer%20%E2%98%80.mp4");
  expect(contentDisposition('')).toBe('attachment; filename="download"');
  for(const value of ['plain.jpg','Été.jpg','line\r\nbreak.jpg'])expect(contentDisposition(value)).not.toMatch(/[\r\n]/);
});
