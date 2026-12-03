import sharp from 'sharp';
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join} from 'node:path';

// Ink Backy (user decision 2026-12-03): the approved master path (design/brand/final/source/backy-path.json)
// filled flat with the wordmark's text colour, so the whale always matches "openBacky" beside it.
// On dark surfaces it is the Dark ink text #f1eeea; on light pages of openbacky.com it is the light theme's
// ink #1a1f29. It replaced the earlier silver trial. design/brand/final stays untouched.
// Run: bun scripts/build-ink-backy.ts (then bun scripts/build-brand-assets.ts and bun scripts/build-ink-lockups.ts).
export const INK='#f1eeea',INK_ON_LIGHT='#1a1f29';
const root=join(import.meta.dir,'..');
const master=JSON.parse(await readFile(join(root,'design/brand/final/source/backy-path.json'),'utf8')) as {width:number;height:number;path:string};
const {width:W,height:H,path:D}=master;
export const backySvg=(fill:string)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Backy whale"><title>Backy whale</title><path fill="${fill}" fill-rule="evenodd" d="${D}"/></svg>\n`;

async function save(path:string,data:string|Uint8Array){await mkdir(join(path,'..'),{recursive:true});await writeFile(path,data);}
// Same geometry as the teal whale-N.png in scripts/build-brand-assets.ts: the mark fills 98% of a transparent square.
async function square(svg:string,size:number){
  const edge=Math.round(size*.98),mark=await sharp(Buffer.from(svg)).resize(edge,edge,{fit:'contain',background:'#00000000'}).png().toBuffer();
  return sharp({create:{width:size,height:size,channels:4,background:'#00000000'}}).composite([{input:mark,gravity:'center'}]).png().toBuffer();
}
if(import.meta.main){
  await save(join(root,'design/brand/ink/backy-ink.svg'),backySvg(INK));
  await save(join(root,'design/brand/ink/backy-ink-on-light.svg'),backySvg(INK_ON_LIGHT));
  for(const size of [64,128,256,512])await save(join(root,`static/icons/brand/whale-ink-${size}.png`),await square(backySvg(INK),size));
  // Vector copy for large uses, such as the sign-in panel (src/lib/AuthArt.svelte), so it stays sharp on 2x screens.
  await save(join(root,'static/icons/brand/whale-ink.svg'),backySvg(INK));
  // Light Ink and coral (theme id coral): the same whale in that theme's text colour.
  for(const size of [64,128,256,512])await save(join(root,`static/icons/brand/whale-ink-dark-${size}.png`),await square(backySvg(INK_ON_LIGHT),size));
  // openbacky.com: the logo on its dark header and footer, and the hero whale on light pages.
  for(const size of [64,128,256])await copyFile(join(root,`static/icons/brand/whale-ink-${size}.png`),join(root,`marketing-site/assets/whale-ink-${size}.png`));
  await copyFile(join(root,'static/icons/brand/whale-ink-dark-256.png'),join(root,'marketing-site/assets/whale-ink-dark-256.png'));
  console.log('ink Backy written');
}
