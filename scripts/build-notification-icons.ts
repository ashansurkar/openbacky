import sharp from 'sharp';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const root=join(import.meta.dir,'..');
const {data,info}=await sharp(await readFile(join(root,'design/brand/final/marks/backy-white.svg'))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
for(let i=0;i<data.length;i+=4){data[i]=data[i+1]=data[i+2]=255;data[i+3]=data[i+3]>128?255:0;}
const mark=await sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).trim({background:'#00000000',threshold:0}).png().toBuffer();

// Status icons need their own padding: 22dp artwork inside a 24dp canvas.
export async function notificationIcon(size:number){
 const edge=Math.round(size*22/24),glyph=await sharp(mark).resize(edge,edge,{fit:'contain',background:'#00000000'}).png().toBuffer();
 return sharp({create:{width:size,height:size,channels:4,background:'#00000000'}}).composite([{input:glyph,gravity:'center'}]).png().toBuffer();
}

if(import.meta.main){
 for(const [density,size] of [['mdpi',24],['hdpi',36],['xhdpi',48],['xxhdpi',72],['xxxhdpi',96]] as const){
  const icon=await notificationIcon(size);
  for(const res of ['static/icons/android/res','android/app/src/main/res']){
   const path=join(root,res,`drawable-${density}/ic_notification.png`);
   await mkdir(join(path,'..'),{recursive:true});await writeFile(path,icon);
  }
 }
 console.log('Generated Android notification icons with 22dp artwork.');
}
