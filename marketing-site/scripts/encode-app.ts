// Encodes the real-app captures in store-assets/marketing-2026-11 (capture-app.mjs) into the copies openbacky.com serves:
// AVIF and WebP, with a JPEG fallback, 720px wide (twice the largest phone frame). Needs ImageMagick, avifenc and cwebp.
import {mkdir,readdir} from 'node:fs/promises';
const source='store-assets/marketing-2026-11',target='marketing-site/assets/app';
await mkdir(target,{recursive:true});
async function run(...args:string[]){const child=Bun.spawn(args,{stdout:'ignore',stderr:'inherit'});if(await child.exited)throw Error(args[0]+' failed');}
for(const file of (await readdir(source)).filter(name=>name.endsWith('.png'))){
  const name=file.slice(0,-4),png=`${target}/${name}.tmp.png`;
  await run('magick',`${source}/${file}`,'-resize','720x','-strip',png);
  await run('magick',png,'-quality','80','-sampling-factor','4:2:0','-interlace','Plane',`${target}/${name}.jpg`);
  await run('cwebp','-quiet','-q','78','-m','6',png,'-o',`${target}/${name}.webp`);
  await run('avifenc','-q','62','-s','4',png,`${target}/${name}.avif`);
  await Bun.file(png).delete();
  console.log('Encoded '+name);
}
