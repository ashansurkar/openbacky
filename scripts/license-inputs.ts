import {createHash} from 'node:crypto';
import {existsSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import type {Lock} from './license-npm';

const skip=new Set(['node_modules','build','out','coverage','data','backups','factory','test-results','playwright-report','capacitor-cordova-android-plugins','captures']);
const excluded=new Set(['marketing-video/media','android/app/src/main/assets/public']);
const unsupported=/^(?:bun\.lockb|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|go\.mod|Cargo\.toml|pyproject\.toml|requirements.*\.txt|pom\.xml)$/;
const asset=/\.(?:woff2?|[ot]tf|eot|ogg|wav|flac|mp3|mp4|webm|m4a|mov|wasm|jar|aar|so|dylib|dll|zip|jpe?g|webp|avif|gif|riv)$|^(?:static|marketing-site|android\/app\/src\/main)\/.*\.(?:png|svg|ico)$|\.min\.(?:js|css)$/i;
const notice=/(?:^|\/)(?:[^/]+-)?(?:LICEN[CS]E|OFL)\.(?:md|txt)$|^licenses\/bun\/(?:inventory\.json|THIRD_PARTY_LICENSES\.txt)$|^marketing-video\/media-credits.md$/;
const gradle=/^android\/.*(?:\.gradle(?:\.kts)?|\.toml|gradle-wrapper\.properties|gradle\.properties)$/;
const read=(path:string)=>readFileSync(path,'utf8');
const hash=(file:string)=>createHash('sha256').update(readFileSync(file)).digest('hex');

export function inputs(){
 const manifests:string[]=[],locks:string[]=[],assets:string[]=[],android:string[]=[],docker:string[]=[];
 function visit(dir:string){
  for(const entry of readdirSync(dir,{withFileTypes:true})){
   const name=entry.name,path=join(dir,name);
   if(name.startsWith('.')||excluded.has(path))continue;
   if(entry.isDirectory()){
    if(!skip.has(name))visit(path);
    continue;
   }
   if(unsupported.test(name))throw Error('Add license coverage for '+path);
   if(name==='package.json')manifests.push(path);
   else if(name==='bun.lock')locks.push(path);
   else if(gradle.test(path))android.push(path);
   else if(asset.test(path)||notice.test(path))assets.push(path);
   else if(/^Dockerfile(?:\.|$)/.test(name))docker.push(path);
   else continue;
   if(!entry.isFile())throw Error('Expected regular license input '+path);
  }
 }
 visit('.');
 for(const lock of locks)if(!manifests.includes(join(lock,'..','package.json')))throw Error('Orphan lock '+lock);
 for(const lock of ['bun.lock','media-container/bun.lock','server/bun.lock','marketing-video/bun.lock']){
  if(!locks.includes(lock))throw Error('Missing '+lock);
 }
 return {manifests:manifests.sort(),assets:assets.sort(),android:android.sort(),docker:docker.sort()};
}

export function androidInventory(files:string[],refresh=false){
 const path='licenses/android.json',digest=createHash('sha256');
 for(const file of files){
  // A Play version bump alone doesn't change dependency resolution.
  const text=read(file).replace(/^\s*version(?:Name\s*=\s*"[^"\n]+"|Code\s*=\s*\d+)[ \t]*$/gm,'');
  digest.update(file+'\0'+text+'\0');
 }
 const {packages}=Bun.JSONC.parse(read('bun.lock')) as Lock;
 for(const key of Object.keys(packages).sort())if(key.startsWith('@capacitor/'))digest.update(JSON.stringify(packages[key]));
 const fingerprint=digest.digest('hex');
 if(refresh){
  execFileSync('./android/gradlew',['-p','android','collectReleaseLicenses'],{stdio:'inherit'});
  const packages=JSON.parse(read('android/build/reports/third-party-licenses.json'));
  writeFileSync(path,JSON.stringify({fingerprint,packages},null,2)+'\n');
 }
 const data=JSON.parse(read(path));
 if(data.fingerprint!==fingerprint||!Object.keys(data.packages).length)throw Error('Android inputs changed. Run bun run licenses:android and review the diff.');
 return Object.entries(data.packages as Record<string,string>).map(([id,license])=>({id,license,scopes:['android/releaseRuntimeClasspath']}));
}

export function checkAssets(files:string[],refresh=false){
 const path='licenses/assets.json',current=Object.fromEntries(files.map(file=>[file,hash(file)]));
 for(const required of ['static/fonts/Archivo-LICENSE.txt','marketing-site/assets/fonts/LICENSE.txt','static/stickers/LICENSE.txt',
  'static/fonts/cards/yellowtail-LICENSE.txt','static/fonts/cards/baloo-2-OFL.txt','static/fonts/cards/kalam-OFL.txt',
  'static/fonts/cards/rozha-one-OFL.txt','design/brand/final/fonts/LICENSE.md','marketing-video/media-credits.md',
  'licenses/bun/THIRD_PARTY_LICENSES.txt','licenses/bun/inventory.json']){
  if(!current[required]||!read(required).trim())throw Error('Missing notice '+required);
 }
 if(refresh)writeFileSync(path,JSON.stringify(current,null,2)+'\n');
 const saved=JSON.parse(read(path));
 const changed=[...new Set([...files,...Object.keys(saved)])].filter(key=>current[key]!==saved[key]);
 if(changed.length)throw Error('Review rights and notices, then run bun run licenses:assets for changes to '+changed.join(', '));
 return current;
}

// The Bun notices in licenses/bun cover the Bun inside the self-hosted image, the only image we publish, so only the
// root Dockerfile is pinned to them. The hosted media container and the memory service are never distributed and may run
// another released Bun. The media container's Debian base, packages and in-image licence scan are still checked; the
// memory service is tracked by image reference only.
export function checkImages(files:string[],root='.'){
 const at=(file:string)=>read(join(root,file));
 const bun=JSON.parse(at('licenses/bun/inventory.json')).bun_version;
 if(!bun)throw Error('Check Bun notice version');
 for(const file of ['Dockerfile','media-container/Dockerfile'])if(!files.includes(file))throw Error('Missing '+file);
 for(const file of files){
  const docker=at(file).replace(/\\\n\s*/g,' ');
  const bases=Array.from(docker.matchAll(/^FROM\s+(?:--platform=\S+\s+)?(\S+)/gim),m=>m[1]);
  if(file==='memory-service/Dockerfile'&&bases.length===1&&/^oven\/bun:\d+\.\d+\.\d+-alpine$/.test(bases[0]))continue;
  const buns=[...new Set(bases.filter(base=>base.startsWith('oven/bun:')))];
  if(file==='Dockerfile'&&buns.some(base=>base!=='oven/bun:'+bun+'-debian'))
   throw Error(`The self-hosted image uses ${buns.join(', ')}, but licenses/bun covers Bun ${bun}. Regenerate the Bun notices and source companion first.`);
  if(!['Dockerfile','media-container/Dockerfile'].includes(file)||buns.length!==1||!/^oven\/bun:\d+\.\d+\.\d+-debian$/.test(buns[0])
   ||!bases.includes('debian:trixie-slim')||!bases.every(base=>base===buns[0]||base==='debian:trixie-slim'))
   throw Error('Review container base licenses for '+file);
  const installs=docker.match(/apt-get install [^&;\n|]+/g)??[];
  if(installs.length!==1||installs[0].trim()!=='apt-get install -y --no-install-recommends ca-certificates libstdc++6 ffmpeg poppler-utils libimage-exiftool-perl libraw-bin'
   ||!/^RUN bun licenses\/scan-debian\.ts$/m.test(docker))throw Error('Review Debian package and notice changes for '+file);
 }
 if(existsSync(join(root,'memory-service/compose.yaml'))){
  const {services}=Bun.YAML.parse(at('memory-service/compose.yaml')) as {services:Record<string,{image?:string}>};
  const images=Object.values(services).flatMap(service=>service.image?[service.image]:[]).sort();
  if(images.join('\n')!==at('memory-service/license-images.txt').trim())throw Error('Review changed memory service images');
 }
}
