import sharp from 'sharp';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {notificationIcon} from './build-notification-icons';

// User-approved Harbour Fold Backy vector and outlined Source Sans 3 wordmark.
const root=join(import.meta.dir,'..'),icons=join(root,'static/icons');
const wave=await readFile(join(root,'design/brand/final/marks/backy-teal.svg'));
const whiteWave=await readFile(join(root,'design/brand/final/marks/backy-white.svg'));
const splash=wave;
const outlinedLogo=await readFile(join(root,'design/brand/final/logos/openbacky-horizontal-primary.svg'));
const outlinedReverse=await readFile(join(root,'design/brand/final/logos/openbacky-horizontal-reversed.svg'));
const placedLogo=(data:Buffer,x:number,y:number,width:number,height:number)=>`<image href="data:image/svg+xml;base64,${data.toString('base64')}" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
// Opaque icon backgrounds use the harbour shell (UI upgrade Phase 10); the masters keep the older teal #116A63.
const masterTeal=/#116a63/gi,navy='#0d5a55',sky='#116a63',white='#f7f5f0';
async function save(path:string,data:Uint8Array){await mkdir(join(path,'..'),{recursive:true});await writeFile(path,data);}
async function icon(size:number,background:string|null,scale=.82,source=wave){
 if(background===navy&&source===wave)source=whiteWave;
 const edge=Math.round(size*scale),mark=await sharp(source).resize(edge,edge,{fit:'contain',background:'#00000000'}).png().toBuffer();
 const output=sharp({create:{width:size,height:size,channels:4,background:background||'#00000000'}}).composite([{input:mark,gravity:'center'}]);
 return (background?output.removeAlpha():output).png().toBuffer();
}
async function exportIcon(path:string,size:number,background:string|null,scale=.82,source=wave){await save(join(root,path),await icon(size,background,scale,source));}
function svg(width:number,height:number,body:string){return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`);}
const image=(data:Buffer,x:number,y:number,size:number)=>`<image href="data:image/png;base64,${data.toString('base64')}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
const text=(label:string,x:number,y:number,size:number,color:string)=>`<text x="${x}" y="${y}" font-family="DejaVu Sans,sans-serif" font-size="${size}" font-weight="700" fill="${color}">${label}</text>`;
for(const size of [64,128,256,512,1024])await exportIcon(`static/icons/brand/whale-${size}.png`,size,null,.98);
await exportIcon('static/icons/splash/splash-transparent-512.png',512,null,.98,splash);
for(const [mode,color] of [['light',white],['dark',navy]]){
 await exportIcon(`static/icons/brand/app-icon-${mode}-1024.png`,1024,color,.82);
 await save(join(icons,`brand/logo-horizontal-${mode}.png`),await sharp(await readFile(join(root,`design/brand/final/logos/openbacky-horizontal-${mode==='light'?'primary':'reversed'}.svg`))).resize(1200,300,{fit:'contain',background:'#00000000'}).png().toBuffer());
 for(const size of [512,1024])await exportIcon(`static/icons/splash/splash-${mode}-${size}.png`,size,color,.84,splash);
}
await save(join(icons,'brand/social-card-1200x630.png'),await sharp(svg(1200,630,`<rect width="1200" height="630" fill="${white}"/>`+placedLogo(outlinedLogo,120,210,960,240))).png().toBuffer());
for(const size of [16,32,48,96])await exportIcon(`static/icons/web/icons/favicon-${size}.png`,size,navy,.94);
for(const size of [192,512]){
 await exportIcon(`static/icons/web/icons/icon-${size}.png`,size,navy);
 await exportIcon(`static/icons/web/icons/maskable-${size}.png`,size,navy,.60);
 await exportIcon(`static/icon-${size}.png`,size,navy);
}
await exportIcon('static/icons/web/apple-touch-icon.png',180,navy);
const faviconResult=Bun.spawnSync(['magick',join(icons,'web/icons/favicon-16.png'),join(icons,'web/icons/favicon-32.png'),join(icons,'web/icons/favicon-48.png'),join(icons,'web/favicon.ico')]);
if(faviconResult.exitCode!==0)throw Error('ImageMagick favicon export failed');
for(const size of [20,29,40,58,60,76,80,87,120,152,167,180,1024])await exportIcon(`static/icons/ios/Assets.xcassets/AppIcon.appiconset/icon-${size}.png`,size,navy);
await exportIcon('static/icons/ios/appearance-sources/dark-1024.png',1024,navy);
await exportIcon('static/icons/ios/icon-composer-source/foreground-1024.png',1024,null);
await save(join(icons,'ios/icon-composer-source/background-1024.png'),await sharp({create:{width:1024,height:1024,channels:3,background:navy}}).png().toBuffer());
for(const [density,launcher,adaptive,notification] of [['mdpi',48,108,24],['hdpi',72,162,36],['xhdpi',96,216,48],['xxhdpi',144,324,72],['xxxhdpi',192,432,96]] as const){
 const foreground=await icon(adaptive,null,.54,whiteWave),legacy=await icon(launcher,navy);
 const {data,info}=await sharp(foreground).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=255;data[i+3]=data[i+3]>128?255:0;}
 const silhouette=await sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).png().toBuffer();
 const notificationAsset=await notificationIcon(notification);
 const splashIcon=await icon(adaptive,null,.60,splash);
 for(const res of ['static/icons/android/res','android/app/src/main/res']){
  await save(join(root,res,`mipmap-${density}/ic_launcher.png`),legacy);
  await save(join(root,res,`drawable-${density}/ic_launcher_foreground.png`),foreground);
  await save(join(root,res,`drawable-${density}/ic_launcher_monochrome.png`),silhouette);
  await save(join(root,res,`drawable-${density}/ic_notification.png`),notificationAsset);
  await save(join(root,res,`drawable-${density}/splash_whale.png`),splashIcon);
 }
}
await exportIcon('static/icons/android/play-store-icon-512.png',512,navy);
await exportIcon('marketing-site/assets/whale-64.png',64,null,.98);
await copyFile(join(icons,'brand/whale-128.png'),join(root,'marketing-site/assets/whale-128.png'));
await exportIcon('marketing-site/assets/backy.png',1024,null,.98);
await exportIcon('marketing-site/assets/app-icon-light-1024.png',1024,white);
await exportIcon('marketing-site/assets/app-icon-dark-1024.png',1024,navy);
await copyFile(join(icons,'web/apple-touch-icon.png'),join(root,'marketing-site/assets/apple-touch-icon.png'));
await copyFile(join(icons,'web/favicon.ico'),join(root,'marketing-site/assets/favicon.ico'));
await writeFile(join(root,'static/icon.svg'),(await readFile(join(root,'design/brand/final/icons/app-icon.svg'),'utf8')).replace(masterTeal,navy.toUpperCase()));
await save(join(icons,'PREVIEW.png'),await sharp(svg(1400,700,`<rect width="700" height="700" fill="${white}"/><rect x="700" width="700" height="700" fill="${navy}"/>`+image(wave,125,60,450)+image(splash,825,60,450)+placedLogo(outlinedLogo,90,510,520,130)+placedLogo(outlinedReverse,790,510,520,130))).png().toBuffer());
console.log('Generated brand, web, Android, iOS and splash assets from approved masters.');
