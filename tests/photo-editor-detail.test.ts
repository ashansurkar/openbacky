import {expect,test} from 'bun:test';
import sharp from 'sharp';
import {renderPhoto} from '../media-container/render-photo';
import {original,versioned,type PhotoRecipe} from '../media-container/photo-edit/recipe';
import {applyColor,controls,detailKeys,type Adjustments} from '../media-container/photo-edit/color';
import {applyDetail,detailReach,type DetailFrame} from '../media-container/photo-edit/detail';
import {editPixels} from '../media-container/photo-edit/pixels';
import {validRecipe} from '../media-container/photo-edit/validate';

// A photo-like test card: a soft diagonal gradient with a few hard edges and some texture.
function card(width:number,height:number){
  const p=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,edge=(x>width*.4&&x<width*.6)||(y>height*.45&&y<height*.5)?60:0;
    p[i]=40+x/width*150+edge+((x*7+y*13)%9);p[i+1]=60+y/height*120-edge/2;p[i+2]=90+((x+y)%23);p[i+3]=255;
  }
  return p;
}
const frameOf=(width:number,height:number,scale=1):DetailFrame=>({scale,edge:Math.max(width,height),width,height,x:0,y:0});
const recipe=(adjust:Adjustments)=>versioned({...original(),adjust});
const luma=(p:Uint8ClampedArray,i:number)=>.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];

test('the detail panel settings need version 5, within each slider\'s own range',()=>{
  for(const key of detailKeys){
    const edit=recipe({[key]:40});
    expect(edit.version,key).toBe(5);expect(validRecipe(edit),key).toBe(true);
    // A renderer that predates them rejects version 5, and an older version cannot carry them.
    expect(validRecipe({...edit,version:4}),key).toBe(false);
  }
  for(const key of ['exposure','contrast','highlights','shadows','warmth','saturation'])expect(recipe({[key]:40}).version,key).toBe(1);
  // Neutral settings are dropped, so an untouched slider never needs a newer renderer.
  expect(recipe({sharpness:0,exposure:12})).toEqual({...original(),adjust:{exposure:12}});
  expect(recipe({grain:0}).adjust).toBeUndefined();
  for(const [adjust,valid] of [[{sharpness:-1},false],[{grain:101},false],[{sharpness:100,grain:0.5},true],
    [{clarity:-100,vignette:100},true],[{vignette:-100.5},false],[{tint:Number.NaN},false],[{noise:10},false]] as const){
    const edit={...original(),version:5,adjust} as PhotoRecipe;
    expect(validRecipe(edit),JSON.stringify(adjust)).toBe(valid);
  }
  expect(controls.filter(c=>c.min===0).map(c=>c.key)).toEqual(['sharpness','grain']);
});

test('editing in bands gives exactly the same pixels as editing the whole picture at once',()=>{
  const width=173,height=611;
  for(const adjust of [{sharpness:80},{clarity:65},{clarity:-70,sharpness:40,vignette:-55,grain:35,whites:20,blacks:-30,tint:15,vibrance:40},{vignette:45}] as Adjustments[]){
    const edit=recipe(adjust),frame=frameOf(width,height,1);
    // A long side of 9000 source pixels drawn at a third of its size, so Clarity reaches past one band.
    const wide={...frame,edge:9000,scale:1/3};
    for(const f of [frame,wide]){
      expect(detailReach(edit,f)).toBeLessThan(height);
      const whole=card(width,height);applyColor(whole,edit);applyDetail(whole,width,height,edit,f);
      const banded=card(width,height),row=width*4;
      editPixels(width,height,edit,f,(top,rows)=>({data:banded.slice(top*row,(top+rows)*row)}),
        (band,top,y,rows)=>banded.set(band.data.subarray((y-top)*row,(y-top+rows)*row),y*row));
      expect(Buffer.from(banded).equals(Buffer.from(whole)),JSON.stringify([adjust,f.scale])).toBe(true);
    }
  }
});

test('each setting moves the picture the way its name says',()=>{
  const width=120,height=90,base=card(width,height);
  const edited=(adjust:Adjustments,frame=frameOf(width,height))=>{const p=base.slice();const r=recipe(adjust);applyColor(p,r);applyDetail(p,width,height,r,frame);return p;};
  const at=(x:number,y:number)=>(y*width+x)*4;
  // Sharpness steepens an edge: the dark side gets darker and the light side lighter.
  const step=new Uint8ClampedArray(width*height*4).map((_,i)=>i%4===3?255:(i/4)%width<60?80:160);
  // Clarity's radius is relative to the photo: here a 1500 px photo, about 10 px.
  const stepped=(adjust:Adjustments)=>{const p=step.slice();applyDetail(p,width,height,recipe(adjust),{...frameOf(width,height),edge:1500});return p;};
  const left=at(59,20),right=at(60,20),sharp=stepped({sharpness:100});
  expect(luma(sharp,left)).toBeLessThan(80);expect(luma(sharp,right)).toBeGreaterThan(160);
  // Clarity raises local contrast across the edge; negative Clarity lowers it.
  const spread=(p:Uint8ClampedArray)=>luma(p,at(56,20))-luma(p,at(63,20));
  expect(spread(stepped({clarity:100}))).toBeLessThan(-80);expect(spread(stepped({clarity:-100}))).toBeGreaterThan(-80);
  // Vignette darkens or lightens the corners and leaves the centre alone.
  const corner=at(0,0),centre=at(60,30),dark=edited({vignette:-100}),light=edited({vignette:100});
  expect(luma(dark,corner)).toBeLessThan(luma(base,corner)*.5);expect(luma(light,corner)).toBeGreaterThan(luma(base,corner));
  expect([...dark.subarray(centre,centre+4)]).toEqual([...base.subarray(centre,centre+4)]);
  // Grain is noise, but the same noise every time, so the preview and the saved copy agree.
  const grain=edited({grain:100});
  expect(Buffer.from(grain).equals(Buffer.from(base))).toBe(false);expect(Buffer.from(grain).equals(Buffer.from(edited({grain:100})))).toBe(true);
  // Whites lift the brightest tones far more than the darkest; Blacks do the opposite.
  const bright=at(width-1,height-1),deep=at(0,0),whites=edited({whites:100}),blacks=edited({blacks:-100});
  expect(luma(whites,bright)-luma(base,bright)).toBeGreaterThan(5*Math.max(.2,luma(whites,deep)-luma(base,deep)));
  expect(luma(base,deep)-luma(blacks,deep)).toBeGreaterThan(5*Math.max(.2,luma(base,bright)-luma(blacks,bright)));
  // Tint runs from green (negative) to magenta (positive).
  const magenta=edited({tint:100}),green=edited({tint:-100});
  expect(magenta[centre+1]).toBeLessThan(base[centre+1]);expect(green[centre+1]).toBeGreaterThan(base[centre+1]);
  // Vibrance boosts a muted colour more than a strong one.
  const muted=new Uint8ClampedArray([120,128,136,255,230,40,40,255]),boosted=muted.slice();
  applyColor(boosted,recipe({vibrance:100}));
  const chroma=(p:Uint8ClampedArray,i:number)=>Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2]);
  expect(chroma(boosted,0)/chroma(muted,0)).toBeGreaterThan(1.5*chroma(boosted,4)/chroma(muted,4));
});

test('sharpening is faint in a small preview and full strength at 100%',()=>{
  const width=120,height=90,base=card(width,height),edit=recipe({sharpness:100});
  const change=(scale:number)=>{const p=base.slice();applyDetail(p,width,height,edit,frameOf(width,height,scale));let sum=0;for(let i=0;i<p.length;i+=4)sum+=Math.abs(luma(p,i)-luma(base,i));return sum;};
  expect(change(.1)).toBe(0);expect(change(.5)).toBeLessThan(change(1));expect(change(1)).toBeGreaterThan(0);
});

test('colour hidden under transparent pixels never leaks into sharpened or clarified edges',()=>{
  const width=40,height=30,edit=recipe({sharpness:100,clarity:100});
  const make=(hidden:number)=>{
    const p=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4,visible=x<20;
      p[i]=visible?90+y:hidden;p[i+1]=visible?140:hidden;p[i+2]=visible?60+x:hidden;p[i+3]=visible?(y<15?255:128):0;
    }
    applyDetail(p,width,height,edit,frameOf(width,height));return p;
  };
  const a=make(0),b=make(255);
  for(let i=0;i<a.length;i+=4)if(a[i+3])expect([...a.subarray(i,i+4)]).toEqual([...b.subarray(i,i+4)]);
});

test('the saved copy carries the new settings and old recipes render exactly as before',async()=>{
  const width=97,height=61,raw=Buffer.from(card(width,height));
  const input=await sharp(raw,{raw:{width,height,channels:4}}).png().toBuffer();
  const plain=await sharp(await renderPhoto(input,original())).raw().toBuffer();
  const sharpened=await sharp(await renderPhoto(input,recipe({sharpness:90,clarity:30,vignette:-40,grain:20}))).raw().toBuffer();
  expect(sharpened.equals(plain)).toBe(false);
  // A version 1 recipe still runs only the colour step, pixel for pixel.
  const light={exposure:18,highlights:-21,shadows:16,contrast:12,warmth:9,saturation:13};
  const expected=card(width,height);applyColor(expected,recipe(light));
  expect((await sharp(await renderPhoto(input,recipe(light))).raw().toBuffer()).equals(Buffer.from(expected))).toBe(true);
});
