import {chromium} from '@playwright/test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

// Renders marketing-site/assets/og-image.png (1200×630), the link preview for openbacky.com, from the Play feature
// graphic's art: the shell with its arched edge, the white whale and wordmark, apricot only as a mark, and Backy
// carrying files across the harbour (static/auth/backy-harbour.svg, uncropped). Run from the worktree root.
const root=resolve(import.meta.dirname,'../..'),url=path=>'file://'+join(root,path);
const html=`<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Archivo;src:url('${url('static/fonts/archivo-latin-standard-normal.woff2')}') format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{margin:0}html,body{width:1200px;height:630px;overflow:hidden}body{position:relative;background:#0d5a55;color:#fff;font-family:Archivo,sans-serif}
.scene{position:absolute;right:0;top:0;width:504px;height:630px}.sea{position:absolute;left:640px;top:0;width:100px;height:630px}
.shell{position:absolute;left:0;top:0;width:730px;height:630px;background:#0d5a55;border-radius:0 50% 50% 0/0 330px 330px 0}
.mark{position:absolute;left:76px;top:96px;width:48px;height:9px;border-radius:5px;background:#ffb164}
.brand{position:absolute;left:72px;top:128px;display:flex;align-items:center;gap:16px;font-size:56px;font-weight:700;letter-spacing:-.04em}
.whale{width:80px;height:66px;object-fit:contain;filter:brightness(0) invert(1)}
h1{position:absolute;left:76px;top:250px;font-size:66px;line-height:1.06;font-weight:700;letter-spacing:-.035em}
p{position:absolute;left:78px;top:432px;width:560px;font-size:27px;line-height:1.35;font-weight:500;color:#c8e6e1}
</style></head><body><canvas class="sea" width="100" height="630"></canvas><img class="scene" src="${url('static/auth/backy-harbour.svg')}" alt=""><div class="shell"></div>
<div class="mark"></div><div class="brand"><img class="whale" src="${url('static/icons/brand/whale-512.png')}" alt=""><span>openBacky</span></div>
<h1>Your photos.<br>Your own cloud.</h1><p>Backup and sharing on storage you own.<br>10&nbsp;GB free to start.</p><script>
const scene=document.querySelector('.scene'),draw=()=>{const art=Object.assign(document.createElement('canvas'),{width:504,height:630});art.getContext('2d').drawImage(scene,0,0,504,630);document.querySelector('.sea').getContext('2d').drawImage(art,0,0,1,630,0,0,100,630);document.body.dataset.ready='1';};
scene.complete?draw():scene.addEventListener('load',draw);
</script></body></html>`;
const work=await mkdtemp(join(tmpdir(),'openbacky-og-')),browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
  await writeFile(join(work,'og.html'),html);await page.goto('file://'+join(work,'og.html'));await page.evaluate(()=>document.fonts.ready);
  if(!await page.evaluate(()=>document.fonts.check('700 66px Archivo')))throw Error('Archivo did not load');
  await page.waitForFunction(()=>[...document.images].every(img=>img.complete&&img.naturalWidth>0)&&document.body.dataset.ready==='1');
  await page.screenshot({path:join(root,'marketing-site/assets/og-image.png'),type:'png',omitBackground:false});
  console.log('Rendered marketing-site/assets/og-image.png');
}finally{await browser.close();await rm(work,{recursive:true,force:true});}
