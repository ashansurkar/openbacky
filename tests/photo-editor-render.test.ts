import {expect,test} from 'bun:test';
import sharp from 'sharp';
import {renderPhoto} from '../media-container/render-photo';
import {original,versioned,type PhotoRecipe} from '../media-container/photo-edit/recipe';
import {applyColor,restoreLevels} from '../media-container/photo-edit/color';
import {validRecipe} from '../media-container/photo-edit/validate';

test('photo renderer rejects unsupported recipes and limits sources before rendering',async()=>{
  const input=await sharp({create:{width:4,height:3,channels:3,background:'red'}}).png().toBuffer();
  for(const edit of [{version:2},{turns:1.5},{angle:46},{flipY:'yes'},{look:{name:'Unknown',amount:50}},
    {adjust:{exposure:Infinity}},{adjust:{shadows:-101}},{crop:{x:.6,y:0,width:.5,height:1}}]){
    await expect(renderPhoto(input,{...original(),...edit} as PhotoRecipe)).rejects.toThrow('Invalid photo edit recipe');
  }
  const wide=await sharp({create:{width:16385,height:1,channels:3,background:'red'}}).png().toBuffer();
  await expect(renderPhoto(wide,original())).rejects.toThrow('size limit');
  await expect(renderPhoto(await sharp(input).webp().toBuffer(),original())).rejects.toThrow('JPEG or PNG');
});

test('untouched PNGs preserve alpha and native output omits source EXIF metadata',async()=>{
  const input=await sharp({create:{width:7,height:9,channels:4,background:{r:20,g:30,b:40,alpha:.5}}})
    .png().withMetadata({orientation:6}).toBuffer();
  const output=await renderPhoto(input,original()),meta=await sharp(output).metadata();
  expect([meta.width,meta.height,meta.format,meta.hasAlpha]).toEqual([9,7,'png',true]);
  expect(meta.exif).toBeUndefined();expect(meta.orientation).toBeUndefined();
  expect([...(await sharp(output).raw().toBuffer()).subarray(0,4)]).toEqual([20,30,40,128]);
});

test('a levelled opaque photo keeps solid corners at every quarter turn',async()=>{
  for(const [width,height] of [[61,97],[38,47],[100,7],[3,3]]){
    const source=await sharp({create:{width,height,channels:4,background:'white'}}).png().toBuffer();
    for(const turns of [0,1,2,3])for(const angle of [-45,-15.5,.1,7.9,45]){
      const alpha=await sharp(await renderPhoto(source,{...original(),angle,turns})).extractChannel('alpha').raw().toBuffer();
      expect(Math.min(...alpha)).toBe(255);
    }
  }
  const line=await sharp({create:{width:2,height:50,channels:3,background:'white'}}).png().toBuffer();
  await expect(renderPhoto(line,{...original(),angle:5})).rejects.toThrow('at least three pixels');
});

test('Restore is version 2 only, with whole-number levels and a usable range per channel',()=>{
  const levels={black:[12,30,8],white:[210,235,190]} as NonNullable<PhotoRecipe['restore']>;
  expect(validRecipe(versioned({...original(),restore:levels}))).toBe(true);
  expect(versioned({...original(),restore:levels}).version).toBe(2);
  expect(versioned({...original(),version:2,restore:undefined}).version).toBe(1);
  // A renderer that predates Restore rejects version 2, so it can never drop Restore silently.
  for(const recipe of [{...original(),restore:levels},{...original(),version:2},
    {...original(),version:2,restore:{black:[12,30],white:[210,235,190]}},
    {...original(),version:2,restore:{black:[12.5,30,8],white:[210,235,190]}},
    {...original(),version:2,restore:{black:[12,30,8],white:[210,235,Number.NaN]}},
    {...original(),version:2,restore:{black:[170,30,8],white:[250,235,190]}},
    {...original(),version:2,restore:{black:[12,30,8],white:[40,235,190]}},
    {...original(),version:2,restore:{black:[100,30,8],white:[120,235,190]}},
    {...original(),version:2,restore:'yes'}])expect(validRecipe(recipe as PhotoRecipe),JSON.stringify(recipe)).toBe(false);
});

test('Restore with midtone balance is version 4, with a bounded gamma per channel',()=>{
  const levels={black:[88,30,74],white:[255,255,255],gamma:[.92,1.06,.64]} as NonNullable<PhotoRecipe['restore']>;
  const recipe=versioned({...original(),restore:levels});
  expect(recipe.version).toBe(4);expect(validRecipe(recipe)).toBe(true);
  // Version 4 needs everything older renderers support, so a perspective fix with it is still version 4.
  expect(versioned({...recipe,perspective:{tl:[.1,.1],tr:[.9,.1],br:[.9,.9],bl:[.1,.9]}}).version).toBe(4);
  // A renderer without midtone balance rejects version 4 rather than saving Restore without it.
  for(const bad of [{...recipe,version:2},{...recipe,restore:{...levels,gamma:[.3,1,1]}},{...recipe,restore:{...levels,gamma:[1,2.6,1]}},
    {...recipe,restore:{...levels,gamma:[1,1]}},{...recipe,restore:{...levels,gamma:[1,Number.NaN,1]}},{...recipe,restore:{...levels,gamma:'auto'}}])
    expect(validRecipe(bad as PhotoRecipe),JSON.stringify(bad)).toBe(false);
});

test('Restore makes the midtones of a print neutral when its cast changes with brightness',()=>{
  // A faded print: purple shadows, warm midtones and a white scanner border. Pinning only each channel's
  // darkest and brightest values made these midtones green.
  const width=64,height=48,pixels=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++)pixels.set(i<300?[88,30,74,255]:i<600?[255,255,255,255]:[180+i%5,164+i%5,151+i%5,255],i*4);
  const levels=restoreLevels(pixels)!;
  expect(levels.black).toEqual([88,30,74]);expect(levels.white).toEqual([255,255,255]);expect(levels.gamma).toBeDefined();
  const recipe=versioned({...original(),restore:levels});expect(validRecipe(recipe)).toBe(true);
  const out=new Uint8ClampedArray(pixels);applyColor(out,recipe);
  const mid=[0,1,2].map(c=>{let sum=0;for(let i=600;i<width*height;i++)sum+=out[i*4+c];return sum/(width*height-600);});
  expect(Math.max(...mid)-Math.min(...mid),JSON.stringify(mid)).toBeLessThan(4);
  expect([...out.subarray(0,3)]).toEqual([0,0,0]);expect([...out.subarray(300*4,300*4+3)]).toEqual([255,255,255]);
});

test('Restore levels stretch a faded, tinted photo and leave a full-range photo alone',async()=>{
  const width=64,height=48,faded=new Uint8ClampedArray(width*height*4),full=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<width*height;i++){
    const t=i/(width*height-1);
    faded.set([Math.round(90+t*120),Math.round(60+t*110),Math.round(50+t*90),255],i*4);
    full.set([Math.round(t*255),Math.round(t*255),Math.round(t*255),255],i*4);
  }
  const levels=restoreLevels(faded)!;
  expect(levels.black.every((v,c)=>v>=[88,58,48][c]&&v<=[92,62,52][c])).toBe(true);
  expect(levels.white.every((v,c)=>v>=[207,167,137][c]&&v<=[211,171,141][c])).toBe(true);
  expect(restoreLevels(full)).toBeNull();
  // The saved copy stretches each channel to the full range, which also removes the warm cast.
  const input=await sharp(Buffer.from(faded.buffer),{raw:{width,height,channels:4}}).png().toBuffer();
  const output=await sharp(await renderPhoto(input,versioned({...original(),restore:levels}))).raw().toBuffer({resolveWithObject:true});
  const first=[...output.data.subarray(0,3)],last=[...output.data.subarray(output.data.length-output.info.channels,output.data.length-output.info.channels+3)];
  expect(Math.max(...first)).toBeLessThanOrEqual(3);expect(Math.min(...last)).toBeGreaterThanOrEqual(252);
});

test('a perspective fix straightens a photographed print in the saved copy, and needs version 3',async()=>{
  const {validQuad,perspectiveSize,warpPerspective}=await import('../media-container/photo-edit/perspective');
  expect(validQuad({tl:[.1,.1],tr:[.9,.1],br:[.9,.9],bl:[.1,.9]})).toBe(true);
  for(const quad of [{tl:[.1,.1],tr:[.9,.9],br:[.9,.1],bl:[.1,.9]},{tl:[.1,.1],tr:[.2,.1],br:[.2,.2],bl:[.1,.2]},{tl:[-.1,.1],tr:[.9,.1],br:[.9,.9],bl:[.1,.9]},{tl:[.1,.1],tr:[.9,.1],br:[.9,.9]},'square'])expect(validQuad(quad)).toBe(false);
  // A white card drawn as a keystone (narrower at the top) on a dark table.
  const width=200,height=160,raw=Buffer.alloc(width*height*3,30);
  const quad={tl:[.3,.2],tr:[.7,.2],br:[.85,.85],bl:[.15,.85]} as const;
  const inside=(x:number,y:number)=>{const v=(y/height-.2)/.65;if(v<0||v>1)return false;const left=.3-.15*v,right=.7+.15*v;return x/width>=left&&x/width<=right;};
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(inside(x+.5,y+.5))raw.fill(235,(y*width+x)*3,(y*width+x)*3+3);
  const input=await sharp(raw,{raw:{width,height,channels:3}}).png().toBuffer();
  // Width is the longer (bottom) edge; height follows the print's recovered proportions.
  const size=perspectiveSize({width,height},quad as any);expect(size.width).toBe(140);expect(size.height).toBeGreaterThan(Math.round(.65*height));
  // A rectangle seen straight on keeps its own proportions.
  expect(perspectiveSize({width:1000,height:800},{tl:[.1,.1],tr:[.7,.1],br:[.7,.6],bl:[.1,.6]})).toEqual({width:600,height:400});
  // A 3:2 print photographed at an angle by a real camera comes back as 3:2.
  const {printRatio}=await import('../media-container/photo-edit/perspective');
  const project=(rx:number,ry:number,rz:number)=>[[-1.5,-1],[1.5,-1],[1.5,1],[-1.5,1]].map(([x,y])=>{let X=x,Y=y,Z=0;[Y,Z]=[Y*Math.cos(rx),Y*Math.sin(rx)];[X,Z]=[X*Math.cos(ry)+Z*Math.sin(ry),-X*Math.sin(ry)+Z*Math.cos(ry)];[X,Y]=[X*Math.cos(rz)-Y*Math.sin(rz),X*Math.sin(rz)+Y*Math.cos(rz)];Z+=6;return [(900*X/Z+600)/1200,(900*Y/Z+450)/900] as [number,number];});
  for(const angles of [[.4,.3,-.1],[.6,-.2,.05],[.5,0,0]] as const){const [tl,tr,br,bl]=project(...angles);expect(printRatio({width:1200,height:900},{tl,tr,br,bl})!).toBeCloseTo(1.5,1);}
  const recipe=versioned({...original(),perspective:quad as any});expect(recipe.version).toBe(3);
  expect(validRecipe({...recipe,version:2})).toBe(false);
  expect(validRecipe(versioned({...recipe,restore:{black:[10,10,10],white:[240,240,240]}}))).toBe(true);
  const out=await sharp(await renderPhoto(input,recipe)).raw().toBuffer({resolveWithObject:true});
  expect([out.info.width,out.info.height]).toEqual([size.width,size.height]);
  // The straightened card fills the frame: nearly every pixel is the card, not the table.
  let light=0;for(let i=0;i<out.data.length;i+=out.info.channels)if(out.data[i]>200)light++;
  expect(light/(out.info.width*out.info.height)).toBeGreaterThan(.97);
  // The shared warp is deterministic for the browser and the renderer.
  const rgba=new Uint8ClampedArray(width*height*4);for(let i=0;i<width*height;i++)rgba.set([raw[i*3],raw[i*3+1],raw[i*3+2],255],i*4);
  expect(warpPerspective(rgba,width,height,quad as any,size.width,size.height)).toEqual(warpPerspective(rgba,width,height,quad as any,size.width,size.height));
});
