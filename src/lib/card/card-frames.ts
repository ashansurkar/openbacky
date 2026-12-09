// Card frames: one decoration around the whole card, drawn here in card units so it fits Square,
// Portrait and Story alike and the preview matches the saved card. A frame sits above the photo and
// below the words, stickers and pen. Each frame says how much edge it needs (`clear`), and the words
// keep out of it; `zones` are the areas it draws in, which tests keep the default words clear of.
import type {Swatch} from './card-layout';

export type FrameId='hand-drawn'|'film-strip'|'scrapbook'|'ribbons'|'confetti'|'botanical'|'art-deco'|'toran'|'mandala';
export type Rect={x:number;y:number;width:number;height:number};
type PhotoSlot={x:number;y:number;width:number;height:number;shape:'rect'|'arch'|'circle';radius:number;mat?:{padding:number;bottom:number;color:string}};
export type FrameStyle={
  id:FrameId;name:string;
  // Colour choices; empty when the frame keeps its own natural colours.
  colours:(Swatch&{css?:string})[];
  clear:{top:number;bottom:number;sides:number};
  zones:(w:number,h:number,photo:PhotoSlot)=>Rect[];
  draw:(ctx:CanvasRenderingContext2D,w:number,h:number,colour:string,photo:PhotoSlot)=>void;
};

// A small deterministic random sequence, so a frame looks the same every time it is drawn.
function sequence(seed:number){return ()=>{seed|=0;seed=seed+0x6d2b79f5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};}
const bands=(w:number,h:number,top:number,bottom:number,sides:number):Rect[]=>[
  ...(top?[{x:0,y:0,width:w,height:top}]:[]),...(bottom?[{x:0,y:h-bottom,width:w,height:bottom}]:[]),
  ...(sides?[{x:0,y:0,width:sides,height:h},{x:w-sides,y:0,width:sides,height:h}]:[])];
const ink:Swatch={name:'Ink',value:'#1f2a44'},white:Swatch={name:'White',value:'#ffffff'},gold:Swatch={name:'Gold',value:'#c9a85c'};

function heart(ctx:CanvasRenderingContext2D,x:number,y:number,s:number){
  ctx.beginPath();ctx.moveTo(x,y+s*.3);ctx.bezierCurveTo(x,y-s*.1,x-s*.5,y-s*.1,x-s*.5,y+s*.3);
  ctx.bezierCurveTo(x-s*.5,y+s*.6,x,y+s*.85,x,y+s);ctx.bezierCurveTo(x,y+s*.85,x+s*.5,y+s*.6,x+s*.5,y+s*.3);
  ctx.bezierCurveTo(x+s*.5,y-s*.1,x,y-s*.1,x,y+s*.3);ctx.stroke();
}
function star(ctx:CanvasRenderingContext2D,x:number,y:number,r:number){
  ctx.beginPath();for(let i=0;i<10;i++){const a=Math.PI/5*i-Math.PI/2,rr=i%2?r*.45:r;ctx[i?'lineTo':'moveTo'](x+Math.cos(a)*rr,y+Math.sin(a)*rr);}ctx.closePath();ctx.stroke();
}
function bow(ctx:CanvasRenderingContext2D,x:number,y:number,s:number){
  ctx.save();ctx.translate(x,y);ctx.scale(s,s);ctx.beginPath();
  ctx.moveTo(0,0);ctx.bezierCurveTo(-14,-12,-22,-2,-14,6);ctx.bezierCurveTo(-9,10,-4,5,0,0);
  ctx.moveTo(0,0);ctx.bezierCurveTo(14,-12,22,-2,14,6);ctx.bezierCurveTo(9,10,4,5,0,0);
  ctx.moveTo(-1,1);ctx.lineTo(-9,18);ctx.lineTo(-5,17);ctx.lineTo(-3,20);ctx.lineTo(1,2);
  ctx.moveTo(1,1);ctx.lineTo(9,18);ctx.lineTo(5,17);ctx.lineTo(3,20);ctx.lineTo(-1,2);ctx.fill();
  ctx.beginPath();ctx.arc(0,0,3,0,Math.PI*2);ctx.fill();ctx.restore();
}
// The top corners of the photo, on its outline whatever its shape, for the scrapbook tape.
function photoCorners(photo:PhotoSlot):[[number,number],[number,number]]{
  if(photo.shape==='circle'||photo.shape==='arch'){const r=photo.width/2,cx=photo.x+r,cy=photo.y+r;return [[cx-r*.72,cy-r*.72],[cx+r*.72,cy-r*.72]];}
  const pad=photo.mat?.padding??0;return [[photo.x-pad+40,photo.y-pad+24],[photo.x+photo.width+pad-40,photo.y-pad+24]];
}
const tapeSize={width:300,height:76};

export const frames:FrameStyle[]=[
  {id:'hand-drawn',name:'Hand-drawn',colours:[ink,{name:'Coral',value:'#d9482b'},{name:'Plum',value:'#4b1e78'},white,gold],
    clear:{top:64,bottom:64,sides:64},zones:(w,h)=>bands(w,h,60,60,60),
    draw:(ctx,w,h,colour)=>{
      // A slightly uneven pen line, drawn twice like a quick sketch, with a few doodles.
      const inset=40,wobble=(t:number,phase:number)=>Math.sin(t*.035+phase)*5+Math.sin(t*.011+phase*2)*3;
      ctx.strokeStyle=colour;ctx.lineJoin='round';ctx.lineCap='round';
      for(const [width,phase,alpha] of [[7,0,1],[3,1.7,.55]] as const){
        ctx.globalAlpha=alpha;ctx.lineWidth=width;ctx.beginPath();
        for(let t=inset;t<=w-inset;t+=20)ctx[t===inset?'moveTo':'lineTo'](t,inset+wobble(t,phase));
        for(let t=inset;t<=h-inset;t+=20)ctx.lineTo(w-inset+wobble(t,phase+1),t);
        for(let t=w-inset;t>=inset;t-=20)ctx.lineTo(t,h-inset+wobble(t,phase+2));
        for(let t=h-inset;t>=inset;t-=20)ctx.lineTo(inset+wobble(t,phase+3),t);
        ctx.closePath();ctx.stroke();
      }
      ctx.globalAlpha=1;ctx.lineWidth=5;
      ctx.strokeStyle='#e0533d';heart(ctx,w-86,62,40);heart(ctx,84,70,30);
      ctx.strokeStyle='#e0a12b';star(ctx,82,h-82,26);star(ctx,w-84,h-84,20);
    }},
  {id:'film-strip',name:'Film strip',colours:[{name:'Black',value:'#111111'},{name:'Ink',value:'#10272a'},white],
    clear:{top:90,bottom:90,sides:0},zones:(w,h)=>bands(w,h,82,82,0),
    draw:(ctx,w,h,colour)=>{
      const band=Math.round(w*.075),light=parseInt(colour.slice(1),16)>0x888888;
      ctx.fillStyle=colour;ctx.fillRect(0,0,w,band);ctx.fillRect(0,h-band,w,band);
      ctx.fillStyle=light?'#1a1a1a':'#f4f1ea';
      for(let x=18;x<w;x+=74){ctx.beginPath();ctx.roundRect(x,(band-30)/2,44,30,6);ctx.roundRect(x,h-band+(band-30)/2,44,30,6);ctx.fill();}
    }},
  {id:'scrapbook',name:'Scrapbook',colours:[{name:'Mustard',value:'#f2c94c'},{name:'Mint',value:'#9fd8c6'},{name:'Pink',value:'#f6a6c1'},{name:'Sky',value:'#9cc7f0'}],
    clear:{top:0,bottom:0,sides:0},
    zones:(w,h,photo)=>photoCorners(photo).map(([x,y])=>({x:x-150,y:y-90,width:300,height:180})),
    draw:(ctx,w,h,colour,photo)=>{
      // Two strips of washi tape holding the photo's top corners.
      photoCorners(photo).forEach(([x,y],index)=>{
        ctx.save();ctx.translate(x,y);ctx.rotate((index?28:-32)*Math.PI/180);
        const {width:tw,height:th}=tapeSize;ctx.beginPath();ctx.moveTo(-tw/2,-th/2);
        for(let i=0;i<=6;i++)ctx.lineTo(-tw/2+(i%2?7:0),-th/2+th*i/6);
        ctx.lineTo(tw/2,th/2);for(let i=6;i>=0;i--)ctx.lineTo(tw/2-(i%2?7:0),-th/2+th*i/6);ctx.closePath();
        ctx.globalAlpha=.8;ctx.fillStyle=colour;ctx.fill();
        ctx.globalAlpha=.25;ctx.strokeStyle='#ffffff';ctx.lineWidth=6;ctx.clip();
        for(let s=-tw;s<tw;s+=28){ctx.beginPath();ctx.moveTo(s,-th);ctx.lineTo(s+th,th);ctx.stroke();}
        ctx.restore();
      });
    }},
  {id:'ribbons',name:'Ribbons & bows',colours:[{name:'Pink',value:'#ec407a'},{name:'Red',value:'#c62828'},gold,{name:'Navy',value:'#1c2a5a'},white],
    clear:{top:124,bottom:96,sides:66},zones:(w,h)=>[...bands(w,h,0,90,62),{x:w/2-110,y:0,width:220,height:120},{x:0,y:0,width:w,height:62}],
    draw:(ctx,w,h,colour)=>{
      ctx.strokeStyle=colour;ctx.fillStyle=colour;
      ctx.lineWidth=6;ctx.beginPath();ctx.roundRect(36,36,w-72,h-72,22);ctx.stroke();
      ctx.lineWidth=2.5;ctx.beginPath();ctx.roundRect(52,52,w-104,h-104,14);ctx.stroke();
      bow(ctx,w/2,40,3.4);bow(ctx,74,h-58,1.8);bow(ctx,w-74,h-58,1.8);
    }},
  {id:'confetti',name:'Confetti edge',
    colours:[{name:'Rainbow',value:'rainbow',css:'conic-gradient(#ef476f,#ffd166,#06d6a0,#118ab2,#9b5de5,#ef476f)'},
      {name:'Gold and silver',value:'gold',css:'conic-gradient(#d4af37,#f0d98c,#c0c0c0,#b8913a,#d4af37)'},
      {name:'Pastel',value:'pastel',css:'conic-gradient(#f8bbd0,#b3e5fc,#c8e6c9,#fff59d,#d1c4e9,#f8bbd0)'}],
    clear:{top:104,bottom:104,sides:104},zones:(w,h)=>bands(w,h,100,100,100),
    draw:(ctx,w,h,colour)=>{
      const palettes:Record<string,string[]>={rainbow:['#ef476f','#ffd166','#06d6a0','#118ab2','#f78c6b','#9b5de5'],gold:['#d4af37','#f0d98c','#c0c0c0','#b8913a'],pastel:['#f8bbd0','#b3e5fc','#c8e6c9','#fff59d','#d1c4e9']};
      const colours=palettes[colour]??palettes.rainbow,random=sequence(7),count=Math.round((w+h)/15);
      for(let i=0;i<count;i++){
        const edge=Math.floor(random()*4),along=random(),depth=random()**1.6*96;
        const x=edge===0||edge===2?along*w:edge===1?w-depth:depth,y=edge===1||edge===3?along*h:edge===0?depth:h-depth;
        ctx.save();ctx.translate(x,y);ctx.rotate(random()*Math.PI);ctx.fillStyle=colours[i%colours.length];
        if(i%3)ctx.fillRect(-11,-5,22,10);else{ctx.beginPath();ctx.arc(0,0,7,0,Math.PI*2);ctx.fill();}
        ctx.restore();
      }
    }},
  {id:'botanical',name:'Botanical line art',colours:[{name:'Sage',value:'#6f8f6a'},gold,{name:'Ink',value:'#33413a'},white],
    clear:{top:0,bottom:104,sides:112},zones:(w,h)=>[{x:0,y:0,width:108,height:h},{x:0,y:h-100,width:w,height:100},{x:0,y:0,width:190,height:96}],
    draw:(ctx,w,h,colour)=>{
      // A leafy vine up the left edge, curling at the top, and a sprig along the bottom.
      ctx.strokeStyle=colour;ctx.lineWidth=3.5;ctx.lineCap='round';
      ctx.beginPath();ctx.moveTo(62,h-56);ctx.bezierCurveTo(70,h*.6,44,h*.35,62,180);ctx.bezierCurveTo(70,110,110,70,160,60);ctx.stroke();
      ctx.beginPath();ctx.moveTo(w-56,h-58);ctx.bezierCurveTo(w*.72,h-74,w*.58,h-44,w*.42,h-60);ctx.stroke();
      const leaf=(x:number,y:number,angle:number,s=1)=>{ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.beginPath();ctx.ellipse(0,0,28*s,11*s,0,0,Math.PI*2);ctx.moveTo(-28*s,0);ctx.lineTo(28*s,0);ctx.stroke();ctx.restore();};
      ctx.lineWidth=2.5;
      for(let y=h-110,i=0;y>200;y-=62,i++)leaf(62+(i%2?24:-22),y,i%2?-.7:.7,y>h*.5?1:.85);
      for(let x=w-100,i=0;x>w*.45;x-=60,i++)leaf(x,h-62+(i%2?-20:18),i%2?.5:-.5,.85);
      ctx.strokeStyle='#c98a8a';ctx.lineWidth=3;
      for(const [x,y,r] of [[160,60,10],[w*.42,h-60,9],[48,h*.5,7]] as const){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();}
    }},
  {id:'art-deco',name:'Art Deco gold',colours:[gold,{name:'Silver',value:'#b8bec6'},ink,white],
    clear:{top:84,bottom:84,sides:84},zones:(w,h)=>bands(w,h,80,80,80),
    draw:(ctx,w,h,colour)=>{
      ctx.strokeStyle=colour;ctx.lineCap='square';
      ctx.lineWidth=6;ctx.beginPath();
      for(const [x,y,sx,sy] of [[30,30,1,1],[w-30,30,-1,1],[30,h-30,1,-1],[w-30,h-30,-1,-1]] as const){ctx.moveTo(x,y+120*sy);ctx.lineTo(x,y);ctx.lineTo(x+120*sx,y);}
      ctx.stroke();ctx.lineWidth=2.5;ctx.strokeRect(50,50,w-100,h-100);
      for(const [x,y,sx,sy] of [[50,50,1,1],[w-50,50,-1,1],[50,h-50,1,-1],[w-50,h-50,-1,-1]] as const){
        ctx.save();ctx.translate(x,y);ctx.scale(sx,sy);ctx.beginPath();
        for(const r of [22,44,66]){ctx.moveTo(r,0);ctx.arc(0,0,r,0,Math.PI/2);}
        for(let i=0;i<=4;i++){const a=Math.PI/2*i/4;ctx.moveTo(0,0);ctx.lineTo(Math.cos(a)*66,Math.sin(a)*66);}
        ctx.stroke();ctx.restore();
      }
    }},
  {id:'toran',name:'Marigold toran',colours:[],clear:{top:200,bottom:0,sides:0},zones:w=>[{x:0,y:0,width:w,height:196}],
    draw:(ctx,w)=>{
      // A leafy rope across the top with strings of marigolds, each ending in a mango leaf.
      const flower=(x:number,y:number,i:number)=>{
        ctx.fillStyle=i%2?'#f59e0b':'#fbbf24';ctx.beginPath();ctx.arc(x,y,16,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=i%2?'#fb8c00':'#f59e0b';for(let p=0;p<8;p++){const a=p*Math.PI/4;ctx.beginPath();ctx.arc(x+Math.cos(a)*9,y+Math.sin(a)*9,5.5,0,Math.PI*2);ctx.fill();}
        ctx.fillStyle='#b45309';ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
      };
      const leaf=(x:number,y:number)=>{ctx.fillStyle='#3f8f3a';ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x-16,y+18,x-8,y+40,x,y+50);ctx.bezierCurveTo(x+8,y+40,x+16,y+18,x,y);ctx.fill();
        ctx.strokeStyle='#7cc36f';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y+4);ctx.lineTo(x,y+46);ctx.stroke();};
      ctx.strokeStyle='#2f6f2b';ctx.lineWidth=10;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(-10,14);ctx.quadraticCurveTo(w/2,40,w+10,14);ctx.stroke();
      const strings=Math.round(w/90)+1;
      for(let i=0;i<strings;i++){
        const x=20+i*(w-40)/(strings-1),top=14+26*(1-((2*x/w-1)**2)),length=i%2?92:132;
        ctx.strokeStyle='#8a6a1e';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top+length);ctx.stroke();
        for(let y=top+14,j=0;y<top+length-6;y+=26,j++)flower(x,y,i+j);
        leaf(x,top+length);
      }
    }},
  {id:'mandala',name:'Mandala corners',colours:[{name:'Gold',value:'#d9a441'},{name:'Maroon',value:'#7a1f1f'},white,ink],
    clear:{top:0,bottom:0,sides:150},zones:(w,h)=>[{x:0,y:0,width:146,height:146},{x:w-146,y:0,width:146,height:146},{x:0,y:h-146,width:146,height:146},{x:w-146,y:h-146,width:146,height:146}],
    draw:(ctx,w,h,colour)=>{
      const r=180;ctx.strokeStyle=colour;ctx.fillStyle=colour;ctx.lineWidth=4;
      for(const [x,y,sx,sy] of [[0,0,1,1],[w,0,-1,1],[0,h,1,-1],[w,h,-1,-1]] as const){
        ctx.save();ctx.translate(x,y);ctx.scale(sx,sy);
        for(const f of [.25,.45,.7,1]){ctx.beginPath();ctx.arc(0,0,r*f*.8,0,Math.PI/2);ctx.stroke();}
        for(let i=0;i<=6;i++){const a=Math.PI/2*i/6;ctx.save();ctx.translate(Math.cos(a)*r*.46,Math.sin(a)*r*.46);ctx.rotate(a);ctx.beginPath();ctx.ellipse(0,0,17,7.5,0,0,Math.PI*2);ctx.globalAlpha=.35;ctx.fill();ctx.globalAlpha=1;ctx.stroke();ctx.restore();}
        for(let i=0;i<=8;i++){const a=Math.PI/2*i/8;ctx.beginPath();ctx.arc(Math.cos(a)*r*.68,Math.sin(a)*r*.68,5,0,Math.PI*2);ctx.fill();}
        ctx.restore();
      }
    }}
];
export const frameFor=(id:FrameId|undefined|null)=>frames.find(frame=>frame.id===id);
export const isFrameId=(value:unknown):value is FrameId=>frames.some(frame=>frame.id===value);

const luminance=(hex:string)=>{const n=parseInt(hex.slice(1),16);return (.2126*(n>>16)+.7152*(n>>8&255)+.0722*(n&255))/255;};
/** The colour a frame draws in: the person's choice, or the first that stands out from the background. */
export function frameColour(frame:FrameStyle,chosen:string|null,background:string){
  if(chosen&&frame.colours.some(item=>item.value===chosen))return chosen;
  if(!frame.colours.length)return '';
  if(!frame.colours[0].value.startsWith('#'))return frame.colours[0].value;
  const base=luminance(background);
  return frame.colours.find(item=>Math.abs(luminance(item.value)-base)>.35)?.value??frame.colours[0].value;
}
