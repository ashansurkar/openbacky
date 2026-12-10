import type {Levels,PhotoRecipe} from './recipe';

export const looks=['Original','Classic','Sepia','Film','Mono'] as const;
export type Look={name:typeof looks[number];amount:number};
// Every slider, in the editor tab that shows it. Most are neutral at 0 in the middle of -100 to 100;
// Sharpness and Grain only add, from 0 to 100.
export const controls=[
  {key:'exposure',label:'Exposure',group:'light',min:-100},{key:'contrast',label:'Contrast',group:'light',min:-100},
  {key:'highlights',label:'Highlights',group:'light',min:-100},{key:'shadows',label:'Shadows',group:'light',min:-100},
  {key:'whites',label:'Whites',group:'light',min:-100},{key:'blacks',label:'Blacks',group:'light',min:-100},
  {key:'warmth',label:'Warmth',group:'colour',min:-100},{key:'tint',label:'Tint',group:'colour',min:-100},
  {key:'vibrance',label:'Vibrance',group:'colour',min:-100},{key:'saturation',label:'Saturation',group:'colour',min:-100},
  {key:'sharpness',label:'Sharpness',group:'detail',min:0},{key:'clarity',label:'Clarity',group:'detail',min:-100},
  {key:'vignette',label:'Vignette',group:'detail',min:-100},{key:'grain',label:'Grain',group:'detail',min:0}
] as const;
export type Control=typeof controls[number];
export type Adjustments=Partial<Record<Control['key'],number>>;
// Settings added with the detail panel. A renderer that predates them must refuse the recipe (version 5).
export const detailKeys=new Set<string>(['whites','blacks','tint','vibrance','sharpness','clarity','vignette','grain']);

export function selectedLook(r:PhotoRecipe):Look{
  return r.look??(r.sepia?{name:'Sepia',amount:r.sepia}:{name:'Original',amount:0});
}
export function hasColor(r:PhotoRecipe){
  const look=selectedLook(r);
  return (look.name!=='Original'&&look.amount>0)||Object.values(r.adjust??{}).some(Boolean)||!!r.restore;
}
const luma=(r:number,g:number,b:number)=>.2126*r+.7152*g+.0722*b;

export function applyColor(p:Uint8ClampedArray,recipe:PhotoRecipe){
  const look=selectedLook(recipe),mix=look.amount/100;
  const a=recipe.adjust??{},gain=2**((a.exposure??0)/50),contrast=1+(a.contrast??0)/100;
  const sat=1+(a.saturation??0)/100,warmth=(a.warmth??0)*.3,shadow=(a.shadows??0)*1.2,highlight=(a.highlights??0)*1.2;
  // Whites and Blacks move only the ends of the range; Tint runs from green to magenta, beside Warmth;
  // Vibrance changes muted colours most and leaves colours that are already strong nearly alone.
  const whites=(a.whites??0)*.55,blacks=(a.blacks??0)*.55,tint=(a.tint??0)*.24,vibrance=(a.vibrance??0)/100;
  // Restore stretches each channel between its own black and white points, then bends its midtones
  // by its gamma, before any other change. One table per channel holds the result for each input value.
  const lo=recipe.restore?.black??[0,0,0],hi=recipe.restore?.white??[255,255,255],gamma=recipe.restore?.gamma??[1,1,1];
  const level=[0,1,2].map(c=>{
    const table=new Float64Array(256),k=255/(hi[c]-lo[c]);
    for(let v=0;v<256;v++){const x=Math.max(0,Math.min(255,(v-lo[c])*k));table[v]=gamma[c]===1?x:255*(x/255)**gamma[c];}
    return table;
  });
  for(let i=0;i<p.length;i+=4){
    let r=level[0][p[i]]*gain,g=level[1][p[i+1]]*gain,b=level[2][p[i+2]]*gain;
    const y=luma(r,g,b),t=Math.min(1,y/255);
    const offset=shadow*(1-t)**3+highlight*t**3+(whites&&whites*t**5)+(blacks&&blacks*(1-t)**5);
    const muted=vibrance&&(1-Math.min(1,(Math.max(r,g,b)-Math.min(r,g,b))/255))**2;
    const s=vibrance?sat*(1+vibrance*muted):sat;
    r=((y+(r-y)*s+offset)-128)*contrast+128+warmth+tint*.5;
    g=((y+(g-y)*s+offset)-128)*contrast+128-tint;
    b=((y+(b-y)*s+offset)-128)*contrast+128-warmth+tint*.5;
    let R=r,G=g,B=b;
    switch(look.name){
      case 'Classic': R=(r-128)*1.12+134;G=(g-128)*1.1+130;B=(b-128)*1.06+125;break;
      case 'Sepia': R=.393*r+.769*g+.189*b;G=.349*r+.686*g+.168*b;B=.272*r+.534*g+.131*b;break;
      case 'Film': R=.89*r+20;G=.85*g+16;B=.81*b+22;break;
      case 'Mono': R=G=B=luma(r,g,b);break;
    }
    p[i]=r+mix*(R-r);p[i+1]=g+mix*(G-g);p[i+2]=b+mix*(B-b);
  }
}

// Restore for faded or tinted photos (old prints, scans). A faded print's cast changes with brightness
// (dyes fade unevenly: shadows may turn purple while midtones turn warm), so Restore takes the average
// colour of the photo's darkest 1%, middle half and brightest 1%, ranked by brightness. Each channel is
// stretched so the darkest colour becomes black and the brightest white, and its midtone curve is bent
// so the middle colour becomes a neutral grey. Taking the extremes of each channel separately instead
// pins only the two ends and can push the midtones into the opposite cast. Returns null when the photo
// already uses nearly the full range with neutral midtones, so Restore would change nothing visible.
export function restoreLevels(pixels:Uint8ClampedArray):Levels|null{
  const histogram=new Float64Array(256);let total=0;
  for(let i=0;i<pixels.length;i+=4){
    const weight=pixels[i+3];if(weight)histogram[Math.round(luma(pixels[i],pixels[i+1],pixels[i+2]))]+=weight,total+=weight;
  }
  if(!total)return null;
  const percentile=(fraction:number)=>{let sum=0;for(let v=0;v<256;v++){sum+=histogram[v];if(sum>=total*fraction)return v;}return 255;};
  const [dark,low,high,bright]=[.01,.25,.75,.99].map(percentile);
  const sums=[[0,0,0,0],[0,0,0,0],[0,0,0,0]];
  for(let i=0;i<pixels.length;i+=4){
    const weight=pixels[i+3];if(!weight)continue;
    const y=Math.round(luma(pixels[i],pixels[i+1],pixels[i+2]));
    for(const band of [y<=dark?0:-1,y>=low&&y<=high?1:-1,y>=bright?2:-1])if(band>=0){
      const s=sums[band];s[0]+=pixels[i]*weight;s[1]+=pixels[i+1]*weight;s[2]+=pixels[i+2]*weight;s[3]+=weight;
    }
  }
  const [shadow,mid,light]=sums.map(s=>[0,1,2].map(c=>s[c]/s[3]));
  const black=[0,0,0] as Levels['black'],white=[255,255,255] as Levels['white'];
  for(let c=0;c<3;c++){
    let lo=Math.round(Math.min(160,shadow[c])),hi=Math.round(Math.max(96,Math.min(255,light[c])));
    // Keep at least 64 levels (at most a fourfold stretch) so a nearly flat channel is not stretched into noise.
    if(hi-lo<64){hi=Math.max(96,Math.min(255,lo+64));lo=Math.min(lo,hi-64);}
    black[c]=lo;white[c]=hi;
  }
  // The middle colour lands where its brightness sits between the new black and white, in every channel.
  const target=(luma(mid[0],mid[1],mid[2])-luma(...black))/(luma(...white)-luma(...black));
  const gamma=[0,1,2].map(c=>{
    const x=(mid[c]-black[c])/(white[c]-black[c]);
    if(!(x>.02&&x<.98&&target>.02&&target<.98))return 1;
    return Math.round(Math.max(.5,Math.min(2,Math.log(target)/Math.log(x)))*100)/100;
  }) as [number,number,number];
  const neutral=gamma.every(g=>Math.abs(g-1)<=.03);
  if(neutral&&black.every(v=>v<=4)&&white.every(v=>v>=251))return null;
  return neutral?{black,white}:{black,white,gamma};
}

// A bounded correction from the current composition, independent of the applied look.
export function autoLight(pixels:Uint8ClampedArray):Adjustments{
  const histogram=new Uint32Array(256);let total=0;
  for(let i=0;i<pixels.length;i+=4){
    const weight=pixels[i+3];if(!weight)continue;
    histogram[Math.round(luma(pixels[i],pixels[i+1],pixels[i+2]))]+=weight;total+=weight;
  }
  if(!total)return {};
  function percentile(fraction:number){
    let sum=0;
    for(let i=0;i<256;i++){sum+=histogram[i];if(sum>=total*fraction)return i;}
    return 255;
  }
  return {exposure:Math.round(Math.max(-22,Math.min(22,(118-percentile(.5))*.28))),
    shadows:Math.round(Math.max(0,28-percentile(.1))*.55),
    highlights:-Math.round(Math.max(0,percentile(.9)-225)*.55)};
}
