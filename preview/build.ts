import {build,type Plugin} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {phonePrelude} from './phone';

const previewRoot=dirname(fileURLToPath(import.meta.url));
const mime:Record<string,string>={svg:'image/svg+xml',png:'image/png',ico:'image/x-icon',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg',woff2:'font/woff2',mp4:'video/mp4'};
const dataUrl=(path:string)=>'data:'+(mime[path.split('.').pop()!]||'application/octet-stream')+';base64,'+readFileSync(path).toString('base64');
export async function buildPreview(source:string,output:string,watch=false){
 source=resolve(source);output=resolve(output);
 if(!existsSync(resolve(source,'src/routes/+page.svelte')))throw Error('The preview source must be an openBacky checkout with src/routes/+page.svelte.');
 if(!existsSync(resolve(source,'.svelte-kit/tsconfig.json'))){
  const sync=Bun.spawn([process.execPath,'--no-env-file','x','--no-install','svelte-kit','sync'],{cwd:source,stdout:'inherit',stderr:'inherit'});
  if(await sync.exited)throw Error('SvelteKit type configuration could not be generated for this checkout.');
 }
 const browser=resolve(previewRoot,'browser.ts'),sourceDir=resolve(source,'src'),staticDir=resolve(source,'static'),publicFiles=new Set<string>();
 const inlinePublic=(text:string)=>text.replace(/\/(?:icons\/|fonts\/|auth\/|icon-)[\w./-]+\.(?:svg|png|ico|webp|jpe?g|woff2)(?:\?[^\s"'`<>)]*)?/g,path=>{
  const file=resolve(staticDir,'.'+path.split('?')[0]);if(!file.startsWith(staticDir+sep)||!existsSync(file))return path;publicFiles.add(file);return dataUrl(file);
 });
 const plugin:Plugin={name:'openbacky-single-file-preview',enforce:'pre',
  resolveId(name){if(name==='virtual:preview-app')return resolve(sourceDir,'routes/+page.svelte');if(name==='virtual:preview-assets')return '\0'+name;},
  load(name){if(name==='\0virtual:preview-assets'){const files={beach:resolve(source,'marketing-site/assets/family-beach.jpg'),family:resolve(source,'marketing-site/assets/family-moment.jpg'),video:resolve(previewRoot,'samples/weekend.mp4')};for(const file of Object.values(files))this.addWatchFile(file);return 'export const assets='+JSON.stringify(Object.fromEntries(Object.entries(files).map(([key,file])=>[key,dataUrl(file)])))+';';}},
  transform(code,path){
   if(!path.split('?')[0].startsWith(sourceDir+sep)||!/^.*\.(?:svelte|ts)(?:\?|$)/.test(path))return;
   let changed=code.replace(/(?<![\w.])(?:window\.)?location\.(pathname|search|hash|origin|href|assign|replace|reload)\b/g,'__visualLocation.$1');
   if(changed===code)return;
   const statement=`import {previewLocation as __visualLocation} from ${JSON.stringify(browser)};`;
   if(path.endsWith('.svelte'))changed=changed.replace(/<script(?![^>]*\b(?:context|module)\b)[^>]*>/,tag=>tag+'\n'+statement);
   else changed=statement+'\n'+changed;
   return{code:changed,map:null};
  },
  generateBundle:{order:'post',handler(_options,bundle){
   const scripts:string[]=[],styles:string[]=[];
   for(const item of Object.values(bundle)){
    if(item.type==='chunk')scripts.push(inlinePublic(item.code));
    else if(item.fileName.endsWith('.css'))styles.push(inlinePublic(typeof item.source==='string'?item.source:new TextDecoder().decode(item.source)));
   }
   for(const key of Object.keys(bundle))delete bundle[key];
   const js=scripts.join('\n').replace(/<\/script/gi,'<\\/script'),css=styles.join('\n').replace(/<\/style/gi,'<\\/style');
   for(const file of publicFiles)this.addWatchFile(file);
   if(!css.includes('--canvas:')||!css.includes('font-family'))throw Error('The preview stylesheet was not bundled. Refusing to export an unstyled preview.');
   this.emitFile({type:'asset',fileName:'index.html',source:`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src data: blob:; worker-src blob:; frame-src data: blob:; object-src data: blob:; form-action 'none'; base-uri 'none'"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#f7f5f0"><meta name="robots" content="noindex,nofollow"><title>openBacky — Sample visual preview</title><style>${css}</style></head><body><div id="app"></div><script>${phonePrelude}</script><script type="module">${js}</script></body></html>`});
  }},
  writeBundle(){console.log(`\nStatic preview ready: ${resolve(output,'index.html')}\nOpen it directly in your browser. Sample changes reset on reload.`);}
 };
 return build({configFile:false,root:source,envDir:false,envPrefix:'__PREVIEW_DO_NOT_EXPORT_ENV__',publicDir:false,base:'./',plugins:[plugin,...svelte({configFile:false,emitCss:true})],resolve:{dedupe:['svelte','@capacitor/core'],alias:{$lib:resolve(sourceDir,'lib'),'$app/environment':resolve(previewRoot,'app-environment.ts')}},define:{'import.meta.env.SSR':'false'},build:{outDir:output,emptyOutDir:false,copyPublicDir:false,assetsInlineLimit:Number.MAX_SAFE_INTEGER,cssCodeSplit:false,target:'es2022',minify:true,watch:watch?{}:null,lib:{entry:resolve(previewRoot,'main.ts'),formats:['es'],fileName:'preview'},rollupOptions:{output:{codeSplitting:false}}}});
}
