// A card is laid out in fixed card units, 1080 wide, and drawn by scaling the canvas. Text is measured
// in those units, so the preview and the 2160 px export wrap lines identically. Colours are fixed per
// template rather than taken from the app theme, so a card looks the same whichever theme made it.
import type {CardFont} from './card-fonts';
import {isStickerKey,type StickerKey} from './card-stickers';
import {frameFor,isFrameId,type FrameId} from './card-frames';

export type CardSize='square'|'portrait'|'story';
export const cardSizes:Record<CardSize,{label:string;width:number;height:number}>={
  square:{label:'Square',width:1080,height:1080},
  portrait:{label:'Portrait',width:1080,height:1350},
  story:{label:'Story',width:1080,height:1920}
};
export const exportScale=2;

export type FieldId='title'|'subtitle'|'details';
export const fieldIds:FieldId[]=['title','subtitle','details'];
export const fieldLabels:Record<FieldId,string>={title:'Title',subtitle:'Subtitle',details:'Details'};
export type Align='left'|'center'|'right';
export type Backing='none'|'shadow'|'band';
// x is the left edge, centre or right edge for the alignment; y is the top of the block. A field with
// `after` and no y of its own sits under that field, so a longer title pushes the subtitle down.
// rotate tilts the block about its own centre, in degrees (−20 to 20).
export type FieldStyle={font:CardFont;size:number;color:string;align:Align;x:number;y?:number;after?:FieldId;gap?:number;width:number;backing:Backing;rotate?:number};
// A mat is a printed border around the photo (an instant-photo frame), drawn with a soft shadow.
export type PhotoSlot={x:number;y:number;width:number;height:number;shape:'rect'|'arch'|'circle';radius:number;mat?:{padding:number;bottom:number;color:string}};
export type Stroke={color:string;width:number;points:number[]};
export type TemplateId='caption'|'birthday'|'christmas'|'new-year'|'seasons'|'invitation'|'thanks'|'save-date'|'congrats'|'anniversary'|'baby'|'festival'|'get-well'|'graduation';
// Until the person moves any words, the words sit centred in textArea (below the photo, or low on a full photo).
type Layout={photo:PhotoSlot;fields:Record<FieldId,FieldStyle>;scrim?:boolean;textArea:{top:number;bottom:number}};
export type Swatch={name:string;value:string};
// A sticker sits by its centre in card units; size is its width (stickers are square), rotate in degrees.
export type Sticker={key:StickerKey;x:number;y:number;size:number;rotate:number};
export type Template={id:TemplateId;name:string;fileName:string;defaults:Record<FieldId,string>;backgrounds:Swatch[];layout:(width:number,height:number)=>Layout;
  // A few suggested stickers, kept to the photo's corners and the margins, which the person can replace or remove.
  stickers?:(width:number,height:number,layout:Layout)=>Sticker[];
  // A suggested frame, which the person can change or remove.
  frame?:{id:FrameId;colour?:string}};
const sticker=(key:StickerKey,x:number,y:number,size:number,rotate=0):Sticker=>({key,x:Math.round(x),y:Math.round(y),size:Math.round(size),rotate});

export const textColours:Swatch[]=[{name:'White',value:'#ffffff'},{name:'Cream',value:'#fff4e0'},{name:'Ink',value:'#10272a'},{name:'Harbour teal',value:'#0d5a55'},
  {name:'Apricot',value:'#ffb164'},{name:'Coral',value:'#d9482b'},{name:'Plum',value:'#4b1e78'}];
export const penColours:Swatch[]=[{name:'White',value:'#ffffff'},{name:'Ink',value:'#10272a'},{name:'Coral',value:'#d9482b'},{name:'Apricot',value:'#ffb164'},{name:'Harbour teal',value:'#0d5a55'},{name:'Plum',value:'#4b1e78'}];

const field=(style:Partial<FieldStyle>&Pick<FieldStyle,'font'|'size'|'color'>,width:number):FieldStyle=>
  ({align:'center',x:width/2,width:width-160,backing:'none',...style});

export const templates:Template[]=[
  {id:'caption',name:'Photo and words',fileName:'Photo card',stickers:w=>[sticker('sparkles',w-130,130,150,8)],defaults:{title:'Happy birthday!',subtitle:'',details:''},backgrounds:[{name:'Ink',value:'#10272a'}],
    layout:(w,h)=>{const s=h>1500?1.2:1;return {photo:{x:0,y:0,width:w,height:h,shape:'rect',radius:0},scrim:true,textArea:{top:h*(h>1500?.55:.6),bottom:h-(h>1500?260:70)},fields:{
      title:field({font:'playful',size:Math.round(110*s),color:'#ffffff',y:h*.7,backing:'shadow'},w),
      subtitle:field({font:'modern',size:Math.round(42*s),color:'#ffffff',after:'title',gap:10,backing:'shadow'},w),
      details:field({font:'modern',size:Math.round(34*s),color:'#fff4e0',after:'subtitle',gap:14,backing:'shadow'},w)}};}},
  {id:'birthday',name:'Birthday',fileName:'Birthday card',frame:{id:'confetti'},stickers:(w,h,{photo})=>[sticker('balloon',photo.x+70,photo.y+95,180,-8),sticker('party-popper',photo.x+photo.width-70,photo.y+80,150,10)],defaults:{title:'Happy birthday',subtitle:'With love from all of us',details:''},backgrounds:[{name:'Apricot',value:'#ffb164'},{name:'Mint',value:'#c8e6e1'},{name:'Blush',value:'#fbd5cf'},{name:'Cream',value:'#fff4e0'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:60,y:60,width:w-120,height:Math.round(h*(h>1500?.6:.6)),shape:'rect' as const,radius:40};return {photo,textArea:{top:photo.y+photo.height+16,bottom:h-40},fields:{
      title:field({font:'script',size:Math.round(128*s),color:'#0d4a46',y:photo.y+photo.height+34},w),
      subtitle:field({font:'modern',size:Math.round(40*s),color:'#2a1500',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#2a1500',after:'subtitle',gap:12},w)}};}},
  // Christmas: pine green, the photo in a cream border hung under a gold bow, a script greeting. No snow,
  // so it suits a summer Christmas too.
  {id:'christmas',name:'Christmas',fileName:'Christmas card',frame:{id:'ribbons',colour:'#c9a85c'},stickers:(w,h,{photo})=>[sticker('christmas-tree',photo.x+40,photo.y+photo.height-85,170,-6),sticker('wrapped-gift',photo.x+photo.width-40,photo.y+photo.height-70,140,8)],defaults:{title:'Merry Christmas',subtitle:'and a joyful New Year',details:'With love from all of us'},backgrounds:[{name:'Pine',value:'#1d4a35'},{name:'Cranberry',value:'#8a1c2b'},{name:'Midnight',value:'#1b1838'},{name:'Ink',value:'#10272a'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:100,y:h>1500?210:150,width:w-200,height:Math.round(h*(h>1500?.54:h>1100?.5:.47)),shape:'rect' as const,radius:6,mat:{padding:16,bottom:16,color:'#fff4e0'}};return {photo,textArea:{top:photo.y+photo.height+36,bottom:h-(h>1500?120:40)},fields:{
      title:field({font:'script',size:Math.round(120*s),color:'#fff4e0',y:photo.y+photo.height+56},w),
      subtitle:field({font:'modern',size:Math.round(40*s),color:'#f4c36b',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#ffffff',after:'subtitle',gap:12},w)}};}},
  // New Year: the photo edge to edge over midnight, a champagne-gold title, gold and silver confetti. The
  // words hold no year, so the template never goes stale; people add one if they like.
  {id:'new-year',name:'New Year',fileName:'New Year card',frame:{id:'confetti',colour:'gold'},stickers:(w,h,{photo})=>[sticker('sparkles',w-125,125,150,8),sticker('party-popper',115,photo.height-95,160,-10)],defaults:{title:'Happy New Year',subtitle:'Wishing you love, laughter and good health',details:'From our family to yours'},backgrounds:[{name:'Midnight',value:'#1b1838'},{name:'Charcoal',value:'#1e1e24'},{name:'Plum',value:'#3b1250'},{name:'Ink',value:'#10272a'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:0,y:0,width:w,height:Math.round(h*(h>1500?.58:.6)),shape:'rect' as const,radius:0};return {photo,textArea:{top:photo.height+20,bottom:h-(h>1500?110:40)},fields:{
      // The confetti frame narrows the words to 848 units: at the Story scale the title broke after "New" and
      // the subtitle after "and", so both stay near their Square size.
      title:field({font:'elegant',size:h>1500?104:100,color:'#f6d58e',y:photo.height+40},w),
      subtitle:field({font:'modern',size:40,color:'#e9e6f7',after:'title',gap:h>1500?10:6},w),
      details:field({font:'modern',size:h>1500?34:32,color:'#ffffff',after:'subtitle',gap:h>1500?16:12},w)}};}},
  // Season's greetings: light colours, an arch photo and Botanical line art in sage, for families of any
  // faith or none (Christmas, Hanukkah, Kwanzaa and the New Year alike). The candle and star suit them all.
  {id:'seasons',name:'Season’s greetings',fileName:'Greetings card',frame:{id:'botanical',colour:'#6f8f6a'},stickers:(w,h,{photo})=>[sticker('glowing-star',photo.x+photo.width-20,photo.y+photo.width*.14,130,8),sticker('candle',photo.x+photo.width-10,photo.y+photo.height-80,150,0)],defaults:{title:'Season’s greetings',subtitle:'Warm wishes for the year ahead',details:'From our family to yours'},backgrounds:[{name:'Paper',value:'#f7f4ee'},{name:'Mist',value:'#e4edf3'},{name:'Linen',value:'#f1e8da'},{name:'Blush',value:'#f3d9d6'}],
    layout:(w,h)=>{const s=h>1500?1.3:1,pw=Math.round(w*(h>1500?.72:.6)),photo={x:Math.round((w-pw)/2),y:h>1500?170:64,width:pw,height:Math.round(h*(h>1500?.48:h>1100?.47:.46)),shape:'arch' as const,radius:0};return {photo,textArea:{top:photo.y+photo.height+16,bottom:h-(h>1500?120:40)},fields:{
      title:field({font:'elegant',size:Math.round(88*s),color:'#1d4a35',y:photo.y+photo.height+30},w),
      subtitle:field({font:'modern',size:Math.round(40*s),color:'#8a1c2b',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#3a3a3a',after:'subtitle',gap:14},w)}};}},
  {id:'invitation',name:'Invitation',fileName:'Invitation',stickers:(w,h,{photo})=>{const side=Math.min(150,Math.max(120,photo.x-30)),left=Math.max(side/2+12,photo.x-side/2-10);return [sticker('sparkles',left,photo.y+photo.width*.22,side,-6),sticker('glowing-star',w-left,photo.y+photo.width*.12,side*.8,8)];},defaults:{title:'You’re invited',subtitle:'Join us to celebrate',details:'Day, date · time\nPlace'},backgrounds:[{name:'Harbour teal',value:'#0d5a55'},{name:'Ink',value:'#10272a'},{name:'Plum',value:'#4b1e78'},{name:'Cobalt',value:'#182f8c'}],
    layout:(w,h)=>{const s=h>1500?1.3:1,photoWidth=Math.round(w*(h>1500?.76:.6)),photo={x:Math.round((w-photoWidth)/2),y:h>1500?170:64,width:photoWidth,height:Math.round(h*(h>1500?.48:h>1100?.46:.44)),shape:'arch' as const,radius:0};return {photo,textArea:{top:photo.y+photo.height+16,bottom:h-(h>1500?120:40)},fields:{
      title:field({font:'elegant',size:Math.round(88*s),color:'#fff4e0',y:photo.y+photo.height+30},w),
      subtitle:field({font:'modern',size:Math.round(40*s),color:'#ffd9b3',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(34*s),color:'#ffffff',after:'subtitle',gap:18},w)}};}},
  {id:'thanks',name:'Thank you',fileName:'Thank you card',stickers:(w,h,{photo})=>[sticker('bouquet',photo.x+photo.width-50,photo.y+photo.height-60,170,8)],defaults:{title:'Thank you!',subtitle:'It meant so much to us',details:''},backgrounds:[{name:'Blush',value:'#fbeaeb'},{name:'Cream',value:'#fff4e0'},{name:'Mint',value:'#dbefeb'},{name:'Sky',value:'#e2e8fa'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:80,y:80,width:w-160,height:Math.round(h*(h>1500?.6:.58)),shape:'rect' as const,radius:28};return {photo,textArea:{top:photo.y+photo.height+10,bottom:h-50},fields:{
      title:field({font:'handwritten',size:Math.round(112*s),color:'#4b1e78',y:photo.y+photo.height+24},w),
      subtitle:field({font:'modern',size:Math.round(40*s),color:'#21162e',after:'title',gap:4},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#21162e',after:'subtitle',gap:12},w)}};}},
  // Save the date: a round portrait, a small heading, the names large and the date beneath.
  {id:'save-date',name:'Save the date',fileName:'Save the date',frame:{id:'art-deco',colour:'#c9a85c'},stickers:(w,h,{photo})=>[sticker('two-hearts',photo.x+photo.width*.86,photo.y+photo.height*.86,Math.round(photo.width*.24),10)],defaults:{title:'SAVE THE DATE',subtitle:'Asha & Rohan',details:'Saturday 12 February 2027\nPune'},backgrounds:[{name:'Ivory',value:'#f6f1e7'},{name:'Sage',value:'#dfe7d6'},{name:'Rose',value:'#f3d9d6'},{name:'Sky',value:'#e2e8fa'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,d=Math.round(Math.min(w*.62,h*(h>1500?.4:h>1100?.44:.5))),photo={x:Math.round((w-d)/2),y:h>1500?220:h>1100?90:64,width:d,height:d,shape:'circle' as const,radius:0};return {photo,textArea:{top:photo.y+d+20,bottom:h-(h>1500?160:44)},fields:{
      title:field({font:'modern',size:Math.round(34*s),color:'#6b4b3e',y:photo.y+d+40},w),
      subtitle:field({font:'elegant',size:Math.round(92*s),color:'#2b2016',after:'title',gap:8},w),
      details:field({font:'modern',size:Math.round(34*s),color:'#4a3a2e',after:'subtitle',gap:14},w)}};}},
  // Congratulations: the photo edge to edge across the top, the words on a strong colour field.
  {id:'congrats',name:'Congratulations',fileName:'Congratulations card',stickers:(w,h,{photo})=>[sticker('confetti-ball',115,photo.height-95,160,-10),sticker('party-popper',w-115,photo.height-95,160,10)],defaults:{title:'Congratulations!',subtitle:'So proud of you',details:''},backgrounds:[{name:'Cobalt',value:'#182f8c'},{name:'Brick',value:'#b23a20'},{name:'Harbour teal',value:'#0d5a55'},{name:'Ink',value:'#10272a'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:0,y:0,width:w,height:Math.round(h*(h>1500?.58:.6)),shape:'rect' as const,radius:0};return {photo,textArea:{top:photo.height+20,bottom:h-(h>1500?110:40)},fields:{
      title:field({font:'playful',size:Math.round(104*s),color:'#ffffff',y:photo.height+40},w),
      subtitle:field({font:'modern',size:Math.round(42*s),color:'#ffe0b8',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#ffffff',after:'subtitle',gap:12},w)}};}},
  // Anniversary: the photo in a white instant-photo frame, a script greeting and the couple's names.
  {id:'anniversary',name:'Anniversary',fileName:'Anniversary card',frame:{id:'botanical'},stickers:(w,h,{photo})=>[sticker('heart-with-ribbon',photo.x+photo.width+8,photo.y+16,140,12)],defaults:{title:'Happy anniversary',subtitle:'Meera & Arjun',details:'25 wonderful years'},backgrounds:[{name:'Blush',value:'#f3d9d6'},{name:'Sage',value:'#dfe7d6'},{name:'Sand',value:'#efe4d2'},{name:'Sky',value:'#e2e8fa'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,pw=Math.round(w*.66),ph=Math.round(Math.min(pw*1.04,h*(h>1500?.46:h>1100?.47:.44))),photo={x:Math.round((w-pw)/2),y:h>1500?200:h>1100?92:58,width:pw,height:ph,shape:'rect' as const,radius:3,mat:{padding:24,bottom:72,color:'#ffffff'}};
      return {photo,textArea:{top:photo.y+ph+72+18,bottom:h-(h>1500?130:34)},fields:{
      title:field({font:'script',size:Math.round(92*s),color:'#5a2430',y:photo.y+ph+110},w),
      subtitle:field({font:'elegant',size:Math.round(50*s),color:'#3a1f24',after:'title',gap:2},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#5a3a3f',after:'subtitle',gap:10},w)}};}},
  // Welcome baby: a soft, rounded photo, a gentle greeting and the baby's name large.
  {id:'baby',name:'Welcome baby',fileName:'Welcome card',stickers:(w,h,{photo})=>[sticker('teddy-bear',photo.x+55,photo.y+photo.height-55,170,-8)],defaults:{title:'Welcome to the world',subtitle:'Kabir',details:'Born 3 March 2027 · 3.2 kg'},backgrounds:[{name:'Mint',value:'#d8efe7'},{name:'Sky',value:'#dce7f7'},{name:'Blush',value:'#f7dfe3'},{name:'Butter',value:'#f8eccb'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,pad=90,photo={x:pad,y:h>1500?180:pad,width:w-2*pad,height:Math.round(h*(h>1500?.46:h>1100?.5:.48)),shape:'rect' as const,radius:Math.round((w-2*pad)*.16)};return {photo,textArea:{top:photo.y+photo.height+16,bottom:h-(h>1500?120:36)},fields:{
      title:field({font:'handwritten',size:Math.round(64*s),color:'#2f4858',y:photo.y+photo.height+36},w),
      subtitle:field({font:'playful',size:Math.round(104*s),color:'#1d3546',after:'title',gap:0},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#35505f',after:'subtitle',gap:8},w)}};}},
  // Festival: a deep evening colour, the photo in a wide arch, the greeting in gold.
  {id:'festival',name:'Festival',fileName:'Festival greeting',frame:{id:'toran'},stickers:(w,h,{photo})=>{const side=Math.min(150,Math.max(130,photo.x-20)),left=Math.max(side/2+12,photo.x-side/2-6);return [sticker('diya-lamp',left,photo.y+photo.height-side/2,side),sticker('diya-lamp',w-left,photo.y+photo.height-side/2,side)];},defaults:{title:'Happy Diwali',subtitle:'Wishing you light, joy and sweets',details:'With love, the Sharma family'},backgrounds:[{name:'Midnight',value:'#1b1838'},{name:'Maroon',value:'#5b1420'},{name:'Plum',value:'#3b1250'},{name:'Ink',value:'#10272a'}],
    layout:(w,h)=>{const s=h>1500?1.3:1,pw=Math.round(w*(h>1500?.8:.7)),photo={x:Math.round((w-pw)/2),y:h>1500?160:60,width:pw,height:Math.round(h*(h>1500?.46:h>1100?.47:.45)),shape:'arch' as const,radius:0};return {photo,textArea:{top:photo.y+photo.height+14,bottom:h-(h>1500?120:36)},fields:{
      title:field({font:'elegant',size:Math.round(96*s),color:'#f4c36b',y:photo.y+photo.height+30},w),
      subtitle:field({font:'modern',size:Math.round(38*s),color:'#f8e6c4',after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#ffffff',after:'subtitle',gap:14},w)}};}},
  // Get well soon: the photo and the words side by side (stacked on a tall story).
  {id:'get-well',name:'Get well soon',fileName:'Get well card',stickers:(w,h)=>[sticker('sun',w-120,h>1500?120:120,150,0)],defaults:{title:'Get well soon',subtitle:'Thinking of you',details:''},backgrounds:[{name:'Sky',value:'#e2e8fa'},{name:'Mint',value:'#dbefeb'},{name:'Butter',value:'#f8eccb'},{name:'Blush',value:'#fbeaeb'}],
    layout:(w,h)=>{
      if(h>1500){const photo={x:80,y:170,width:w-160,height:Math.round(h*.52),shape:'rect' as const,radius:28};return {photo,textArea:{top:photo.y+photo.height+16,bottom:h-130},fields:{
        title:field({font:'handwritten',size:130,color:'#1f3a5f',y:photo.y+photo.height+40},w),
        subtitle:field({font:'modern',size:48,color:'#24364f',after:'title',gap:4},w),
        details:field({font:'modern',size:40,color:'#24364f',after:'subtitle',gap:12},w)}};}
      const photo={x:0,y:0,width:Math.round(w*.5),height:h,shape:'rect' as const,radius:0},left=photo.width+56,tw=w-left-56;
      return {photo,textArea:{top:60,bottom:h-60},fields:{
        title:field({font:'handwritten',size:96,color:'#1f3a5f',align:'left',x:left,width:tw,y:h*.36},w),
        subtitle:field({font:'modern',size:38,color:'#24364f',align:'left',x:left,width:tw,after:'title',gap:10},w),
        details:field({font:'modern',size:30,color:'#24364f',align:'left',x:left,width:tw,after:'subtitle',gap:12},w)}};}},
  // Graduation: an editorial layout, the photo above left-aligned words.
  {id:'graduation',name:'Graduation',fileName:'Graduation card',stickers:(w,h,{photo})=>[sticker('graduation-cap',photo.x+photo.width-60,photo.y+45,180,14)],defaults:{title:'Class of 2027',subtitle:'Congratulations, Asha!',details:'B.Sc. Computer Science'},backgrounds:[{name:'Ink',value:'#10272a'},{name:'Cobalt',value:'#182f8c'},{name:'Forest',value:'#1f3d2b'},{name:'Plum',value:'#4b1e78'}],
    layout:(w,h)=>{const s=h>1500?1.25:1,photo={x:70,y:h>1500?150:70,width:w-140,height:Math.round(h*(h>1500?.52:.56)),shape:'rect' as const,radius:12};return {photo,textArea:{top:photo.y+photo.height+24,bottom:h-(h>1500?120:40)},fields:{
      title:field({font:'modern',size:Math.round(100*s),color:'#ffffff',align:'left',x:70,width:w-140,y:photo.y+photo.height+44},w),
      subtitle:field({font:'elegant',size:Math.round(50*s),color:'#ffd9b3',align:'left',x:70,width:w-140,after:'title',gap:6},w),
      details:field({font:'modern',size:Math.round(32*s),color:'#d7e3e6',align:'left',x:70,width:w-140,after:'subtitle',gap:12},w)}};}}
];
export const templateFor=(id:TemplateId)=>templates.find(t=>t.id===id)??templates[0];

export type Card={template:TemplateId;size:CardSize;background:string;texts:Record<FieldId,string>;
  styles:Partial<Record<FieldId,Partial<FieldStyle>>>;photo:{zoom:number;x:number;y:number};strokes:Stroke[];stickers:Sticker[];
  // One frame or none; colour null follows the background.
  frame:CardFrame|null};
export type CardFrame={id:FrameId;colour:string|null};
export function defaultFrame(template:TemplateId):CardFrame|null{
  const suggested=templateFor(template).frame;
  return suggested&&isFrameId(suggested.id)?{id:suggested.id,colour:suggested.colour??null}:null;
}

/** The template's layout with the words kept clear of the card's frame. */
export function cardLayout(card:Pick<Card,'template'|'size'|'frame'>):Layout{
  const {width:w,height:h}=cardSizes[card.size],layout=templateFor(card.template).layout(w,h),frame=frameFor(card.frame?.id);
  if(!frame)return layout;
  const {top,bottom,sides}=frame.clear,minX=sides+12,maxX=w-sides-12;
  const area={top:Math.max(layout.textArea.top,top+10),bottom:Math.min(layout.textArea.bottom,h-bottom-10)};
  const fields=Object.fromEntries(Object.entries(layout.fields).map(([id,style])=>{
    if(style.align==='center')return [id,{...style,width:Math.min(style.width,maxX-minX)}];
    if(style.align==='left'){const x=Math.max(style.x,minX);return [id,{...style,x,width:Math.min(style.width,maxX-x)}];}
    const x=Math.min(style.x,maxX);return [id,{...style,x,width:Math.min(style.width,x-minX)}];
  })) as Layout['fields'];
  return {...layout,fields,textArea:area.bottom-area.top>=60?area:layout.textArea};
}

export function defaultStickers(template:TemplateId,size:CardSize):Sticker[]{
  const t=templateFor(template),{width,height}=cardSizes[size];
  return (t.stickers?.(width,height,t.layout(width,height))??[]).filter(item=>isStickerKey(item.key));
}
/**
 * A new card for a template, keeping any words the person already typed. Stickers follow the same
 * rule: untouched suggestions become the new template's; the person's own stay, moved with the size.
 */
export function newCard(template:TemplateId,size:CardSize,subject:{x:number;y:number},previous?:Card):Card{
  const t=templateFor(template),texts={...t.defaults};
  if(previous){const before=templateFor(previous.template);for(const id of fieldIds)if(previous.texts[id]!==before.defaults[id])texts[id]=previous.texts[id];}
  let stickers=defaultStickers(template,size);
  if(previous&&JSON.stringify(previous.stickers??[])!==JSON.stringify(defaultStickers(previous.template,previous.size))){
    const from=cardSizes[previous.size],to=cardSizes[size];
    stickers=(previous.stickers??[]).map(item=>({...item,x:Math.round(item.x*to.width/from.width),y:Math.round(item.y*to.height/from.height)}));
  }
  // The frame follows the same rule: an untouched suggestion becomes the new template's.
  const frame=previous&&JSON.stringify(previous.frame??null)!==JSON.stringify(defaultFrame(previous.template))?previous.frame??null:defaultFrame(template);
  return {template,size,background:t.backgrounds[0].value,texts,styles:{},photo:previous?.photo??{zoom:1,...subject},strokes:previous?.size===size?previous.strokes:[],stickers,frame};
}

export const styleOf=(card:Card,id:FieldId):FieldStyle=>{
  const base=cardLayout(card).fields[id];
  return {...base,...card.styles[id]};
};

/**
 * Lines break at spaces and line breaks only, never inside a word, so Devanagari conjuncts stay whole.
 * A word wider than the box shrinks the whole block instead of splitting.
 */
export function wrapText(text:string,maxWidth:number,size:number,measure:(text:string,size:number)=>number){
  const words=text.split(/\s+/).filter(Boolean),widest=Math.max(0,...words.map(word=>measure(word,size)));
  const fitted=widest>maxWidth?Math.max(12,Math.floor(size*maxWidth/widest)):size,lines:string[]=[];
  for(const paragraph of text.split('\n')){
    let line='';
    for(const word of paragraph.split(/ +/).filter(Boolean)){
      const next=line?line+' '+word:word;
      if(!line||measure(next,fitted)<=maxWidth)line=next;else{lines.push(line);line=word;}
    }
    lines.push(line);
  }
  while(lines.length&&!lines[lines.length-1])lines.pop();
  return {lines,size:fitted};
}

export type Block={id:FieldId;style:FieldStyle;lines:string[];size:number;lineHeight:number;x:number;y:number;width:number;height:number};
/** Every visible text block in card units, top to bottom, with its box for dragging and tapping. */
export function layoutBlocks(card:Card,measure:(text:string,font:CardFont,size:number)=>number){
  const area=cardLayout(card).textArea,placed=fieldIds.some(id=>card.styles[id]?.y!==undefined);
  const build=(scale:number)=>{
    const blocks:Partial<Record<FieldId,Block>>={},bottoms:Partial<Record<FieldId,number>>={};
    for(const id of fieldIds){
      const base=styleOf(card,id),style=card.styles[id]?.size===undefined&&scale<1?{...base,size:Math.round(base.size*scale)}:base,text=card.texts[id]??'';
      const {lines,size}=wrapText(text,style.width,style.size,(value,s)=>measure(value,style.font,s));
      const lineHeight=Math.round(size*1.18),height=lines.length*lineHeight;
      const above=style.after?bottoms[style.after]??bottoms.title:undefined;
      const top=style.y??(above!==undefined?above+(style.gap??0):cardSizes[card.size].height/2);
      bottoms[id]=lines.length?top+height:above??top;
      if(!lines.length)continue;
      const width=Math.min(style.width,Math.max(...lines.map(line=>measure(line,style.font,size))));
      const x=style.align==='center'?style.x-width/2:style.align==='right'?style.x-width:style.x;
      blocks[id]={id,style,lines,size,lineHeight,x,y:top,width,height};
    }
    return blocks;
  };
  let blocks=build(1);
  const extent=(list:Block[])=>Math.max(...list.map(b=>b.y+b.height))-Math.min(...list.map(b=>b.y));
  // Words the person has not placed shrink a little to fit the text area (a frame can narrow it).
  if(!placed){
    for(let pass=0,scale=1;pass<3;pass++){
      const visible=Object.values(blocks) as Block[];if(!visible.length)break;
      const room=area.bottom-area.top,used=extent(visible);if(used<=room)break;
      scale=Math.max(.6,scale*room/used);blocks=build(scale);
    }
  }
  // Centre the words in the template's text area until the person places any of them.
  const visible=Object.values(blocks) as Block[];
  if(visible.length&&!placed){
    const top=Math.min(...visible.map(b=>b.y)),bottom=Math.max(...visible.map(b=>b.y+b.height));
    const shift=Math.max(area.top-top,Math.min(area.bottom-bottom,(area.top+area.bottom)/2-(top+bottom)/2));
    for(const block of visible)block.y+=shift;
  }
  return blocks;
}
