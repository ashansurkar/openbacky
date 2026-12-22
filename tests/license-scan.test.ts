import {expect,test} from 'bun:test';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {evaluate} from '../scripts/license-scan';
import {inputs,androidInventory,checkAssets,checkImages} from '../scripts/license-inputs';
import {npmGraph,npmInventory} from '../scripts/license-npm';
import {debianReport} from '../media-container/license-scan';
import {auditSources,missingSources,publicTags} from '../scripts/license-releases';

const example={id:'sample@1.0.0',license:'MPL-2.0',scopes:['bun.lock']};
const tracked={name:'Example',action:'Review covered files',scopes:example.scopes,packages:{[example.id]:example.license}};

test('only complete known declarations pass without review',()=>{
 for(const license of ['MIT','Apache-2.0','(Apache-2.0 AND MIT)','MIT OR Apache-2.0']){
  expect(evaluate([{...example,license}],[]).errors).toEqual([]);
 }
 for(const license of ['','UNKNOWN','SEE LICENSE IN LICENSE','AGPL-3.0-only','GPL-2.0-or-later','LGPL-3.0-only','SSPL-1.0','MIT AND GPL-2.0','MIT OR custom','MIT WITH unknown','UNLICENSED']){
  expect(evaluate([{...example,license}],[]).errors).toHaveLength(1);
 }
});

test('an existing review only matches the exact version, license and scope',()=>{
 const result=evaluate([example],[tracked]);
 expect(result.errors).toEqual([]);
 expect(result.results[0].status).toBe('tracked');
 for(const changed of [{id:'sample@2.0.0'},{license:'AGPL-3.0-only'},{license:'MIT'},{scopes:['bun.lock','server/bun.lock']}]){
  expect(evaluate([{...example,...changed}],[tracked]).errors.length).toBeGreaterThan(0);
 }
 expect(evaluate([],[tracked]).errors[0]).toContain('stale');
 expect(()=>evaluate([example],[tracked,tracked])).toThrow('Duplicate');
});

test('all lockfiles and Android runtime dependencies have a policy result',async()=>{
 const files=inputs();
 const npm=await npmInventory(files.manifests),android=androidInventory(files.android);
 const scopes=new Set(npm.flatMap(item=>item.scopes));
 for(const scope of ['bun.lock','server/bun.lock','media-container/bun.lock','marketing-video/bun.lock'])expect(scopes.has(scope)).toBe(true);
 expect(npm.some(row=>row.id.startsWith('@img/sharp-libvips-linux-x64@'))).toBe(true);
 expect(android.some(row=>row.id.startsWith('androidx.room:room-runtime'))).toBe(true);
 expect(evaluate([...npm,...android],JSON.parse(readFileSync('licenses/review.json','utf8'))).errors).toEqual([]);
 expect(()=>androidInventory(files.android.slice(1))).toThrow('Android inputs changed');
 checkImages(files.docker);
 checkAssets(files.assets);
 expect(()=>checkAssets(files.assets.filter(file=>file!=='static/stickers/LICENSE.txt'))).toThrow('Missing notice');
 expect(()=>checkAssets(files.assets.filter(file=>file!=='media-container/happy-loop.ogg'))).toThrow('Review rights');
});

test('only the published self-hosted image is pinned to the Bun notices',()=>{
 const dir=mkdtempSync(join(tmpdir(),'license-images-'));
 try{
  const put=(file:string,text:string)=>{mkdirSync(dirname(join(dir,file)),{recursive:true});writeFileSync(join(dir,file),text);};
  const selfHosted=readFileSync('Dockerfile','utf8'),media=readFileSync('media-container/Dockerfile','utf8');
  const withBun=(text:string,version:string)=>text.replaceAll(/oven\/bun:[\d.]+-(debian|alpine)/g,`oven/bun:${version}-$1`);
  const files=['Dockerfile','media-container/Dockerfile','memory-service/Dockerfile'];
  put('licenses/bun/inventory.json',readFileSync('licenses/bun/inventory.json','utf8'));
  put('Dockerfile',selfHosted);put('media-container/Dockerfile',withBun(media,'9.9.9'));put('memory-service/Dockerfile','FROM oven/bun:9.9.9-alpine\n');
  checkImages(files,dir);
  put('Dockerfile',withBun(selfHosted,'9.9.9'));
  expect(()=>checkImages(files,dir)).toThrow('Regenerate the Bun notices');
  // Moving only the stage whose binary is copied into the image is caught too.
  put('Dockerfile',selfHosted.replace(/^FROM oven\/bun:[\d.]+-debian AS runtime-deps$/m,'FROM oven/bun:9.9.9-debian AS runtime-deps'));
  expect(()=>checkImages(files,dir)).toThrow('Regenerate the Bun notices');
  put('Dockerfile',selfHosted);put('media-container/Dockerfile',media.replace(/oven\/bun:[\d.]+-debian/,'oven/bun:latest-debian'));
  expect(()=>checkImages(files,dir)).toThrow('Review container base licenses for media-container/Dockerfile');
  put('media-container/Dockerfile',withBun(media,'9.9.9')+'\nFROM oven/bun:9.9.8-debian AS extra\n');
  expect(()=>checkImages(files,dir)).toThrow('Review container base licenses for media-container/Dockerfile');
  put('media-container/Dockerfile',withBun(media,'9.9.9'));put('memory-service/Dockerfile','FROM oven/bun:latest-alpine\n');
  expect(()=>checkImages(files,dir)).toThrow('Review container base licenses for memory-service/Dockerfile');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Bun graph includes nested resolutions and rejects stale, unsupported or missing metadata',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'license-test-'));
 try{
  const manifest=join(dir,'package.json'),dependencies={sample:'1.0.0'};
  const entry=['sample@1.0.0','',{},'sha512-'+'A'.repeat(86)+'=='];
  const lock={lockfileVersion:2,workspaces:{'':{dependencies}},packages:{sample:entry,'other/sample':['sample@2.0.0',...entry.slice(1)]}};
  const save=()=>writeFileSync(join(dir,'bun.lock'),JSON.stringify(lock));
  writeFileSync(manifest,JSON.stringify({dependencies}));
  expect(()=>npmGraph([manifest])).toThrow('bun.lock');
  save();
  expect([...npmGraph([manifest]).keys()]).toEqual(['sample@1.0.0','sample@2.0.0']);
  await expect(npmInventory([manifest])).rejects.toThrow('Stale npm');
  entry[1]='file:unknown';
  save();
  expect(()=>npmGraph([manifest])).toThrow('Unsupported');
  writeFileSync(manifest,JSON.stringify({dependencies:{another:'1.0.0'}}));
  expect(()=>npmGraph([manifest])).toThrow('disagree');
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('Debian records source versions and fails closed on missing notices or changed FFmpeg terms',()=>{
 const installed='ffmpeg\t7.1+b1\tffmpeg\t7.1\npoppler-utils\t1\tpoppler\t1\n';
 const flags='--enable-gpl',read=()=>'License: GPL-2+\nLicense: LGPL-2.1+';
 const [ffmpeg,poppler]=debianReport(installed,flags,read);
 expect(ffmpeg).toMatchObject({sourceVersion:'7.1',hints:['GPL-2+','LGPL-2.1+'],copyleft:true});
 expect(poppler.path).toBe('/usr/share/doc/poppler-utils/copyright');
 expect(()=>debianReport(installed,flags,()=>'')).toThrow('Missing copyright');
 expect(()=>debianReport(installed,flags+' --enable-nonfree',read)).toThrow('FFmpeg');
 expect(()=>debianReport(installed,'',read)).toThrow('FFmpeg');
 expect(()=>debianReport(installed+'../x\t1\tx\t1',flags,read)).toThrow('Invalid Debian');
});

test('source tags must match each release exactly, including the release candidate number',()=>{
 expect(missingSources(['0.3.0-rc.1','0.3.0-rc.1-sources','0.3.0-rc.2','0.3.0','0.3.0-rc.1-amd64','latest'])).toEqual(['0.3.0','0.3.0-rc.2']);
 expect(missingSources(['1.0.0','1.0.0-sources'])).toEqual([]);
 expect(missingSources(['0.3.0','0.3.0-sources','0.3.1-beta.1'])).toEqual(['0.3.1-beta.1']);
 expect(missingSources(['0.3.1-alpha','0.3.1-alpha-sources','0.3.1-alpha-amd64','0.3.1-alpha-arm64',
  '0.3.1-preview-test.3','v1.0.0','1.0.0+build','01.0.0','latest'])).toEqual(['0.3.1-preview-test.3']);
 expect(()=>missingSources([])).toThrow('No published release');
});

test('the audit checks paired prerelease digests and skips auxiliary tags and the legacy companion',async()=>{
 const tags=['0.3.0-rc.1','0.3.0-rc.1-sources','0.3.1-beta.1','0.3.1-beta.1-sources',
  '0.3.1-beta.1-amd64','0.3.1-beta.1-arm64','latest'];
 const checked:string[]=[];
 await expect(auditSources(tags,async version=>{
  checked.push(version);
  throw Error('Published source companion does not match the runtime');
 })).rejects.toThrow('does not match');
 expect(checked).toEqual(['0.3.1-beta.1']);
});

test('registry audit pages through tags without following untrusted links or accepting duplicates',async()=>{
 const paths:string[]=[];
 const first=()=>Response.json({tags:['1.0.0']},{headers:{link:'<https://example.invalid/>; rel="next"'}});
 const tags=await publicTags(async path=>{
  paths.push(path);
  return paths.length===1?first():Response.json({tags:['1.0.0-sources']});
 });
 expect(paths).toEqual(['tags/list?n=100','tags/list?n=100&last=1.0.0']);
 expect(missingSources(tags)).toEqual([]);
 await expect(publicTags(async()=>first())).rejects.toThrow('repeated');
 await expect(publicTags(async()=>new Response(null,{status:429}))).rejects.toThrow('Cannot list');
});
