// Draws a card in card units onto a canvas of any size; the preview and the saved image both use this.
import {fontCss,type CardFont} from './card-fonts';
import {cardSizes,layoutBlocks,templateFor,type Block,type Card,type PhotoSlot} from './card-layout';
import {loadedStickers} from './card-stickers';
import {frameColour,frameFor} from './card-frames';

export function cardMeasure(ctx:CanvasRenderingContext2D){
  return (text:string,font:CardFont,size:number)=>{ctx.font=fontCss(font,size);return ctx.measureText(text).width;};
}

function slotPath(ctx:CanvasRenderingContext2D,slot:PhotoSlot){
  const {x,y,width:w,height:h}=slot;ctx.beginPath();
  if(slot.shape==='circle')ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2);
  else if(slot.shape==='arch'){const r=w/2;ctx.moveTo(x,y+h);ctx.lineTo(x,y+r);ctx.arc(x+r,y+r,r,Math.PI,0);ctx.lineTo(x+w,y+h);ctx.closePath();}
  else ctx.roundRect(x,y,w,h,slot.radius);
}

/** Where the photo sits in its slot: covering it, zoomed, with the chosen point as near the middle as it can be. */
export function photoPlacement(slot:PhotoSlot,image:{width:number;height:number},photo:Card['photo']){
  const scale=Math.max(slot.width/image.width,slot.height/image.height)*photo.zoom,width=image.width*scale,height=image.height*scale;
  const left=Math.min(slot.x,Math.max(slot.x+slot.width-width,slot.x+slot.width/2-photo.x*width));
  const top=Math.min(slot.y,Math.max(slot.y+slot.height-height,slot.y+slot.height/2-photo.y*height));
  return {left,top,width,height};
}

const light=(hex:string)=>{const n=parseInt(hex.slice(1),16);return (.2126*(n>>16)+.7152*(n>>8&255)+.0722*(n&255))>150;};

function drawBlock(ctx:CanvasRenderingContext2D,block:Block){
  const {style,lines,size,lineHeight}=block;
  // A tilted block turns about its own centre; the band and shadow turn with it.
  ctx.save();
  if(style.rotate){const cx=block.x+block.width/2,cy=block.y+block.height/2;ctx.translate(cx,cy);ctx.rotate(style.rotate*Math.PI/180);ctx.translate(-cx,-cy);}
  if(style.backing==='band'){
    ctx.fillStyle=light(style.color)?'rgb(16 39 42 / .58)':'rgb(255 255 255 / .82)';
    const pad=size*.32;ctx.beginPath();ctx.roundRect(block.x-pad,block.y-pad*.55,block.width+pad*2,block.height+pad*1.1,Math.min(28,size*.3));ctx.fill();
  }
  ctx.save();
  if(style.backing==='shadow'){ctx.shadowColor='rgb(0 0 0 / .55)';ctx.shadowBlur=size*.16;ctx.shadowOffsetY=size*.04;}
  ctx.font=fontCss(style.font,size);ctx.fillStyle=style.color;ctx.textAlign=style.align;ctx.textBaseline='alphabetic';
  lines.forEach((line,i)=>ctx.fillText(line,style.x,block.y+i*lineHeight+size*.9));
  ctx.restore();ctx.restore();
}

export function drawCard(canvas:HTMLCanvasElement,card:Card,image:CanvasImageSource&{width:number;height:number},pixelWidth:number){
  const {width,height}=cardSizes[card.size],scale=pixelWidth/width;
  canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
  const ctx=canvas.getContext('2d')!;ctx.setTransform(scale,0,0,scale,0,0);ctx.imageSmoothingQuality='high';
  const layout=templateFor(card.template).layout(width,height);
  ctx.fillStyle=card.background;ctx.fillRect(0,0,width,height);
  const mat=layout.photo.mat;
  if(mat){
    const {x,y,width:w,height:h}=layout.photo;
    ctx.save();ctx.shadowColor='rgb(0 0 0 / .22)';ctx.shadowBlur=34;ctx.shadowOffsetY=12;ctx.fillStyle=mat.color;
    ctx.fillRect(x-mat.padding,y-mat.padding,w+mat.padding*2,h+mat.padding+mat.bottom);ctx.restore();
  }
  ctx.save();slotPath(ctx,layout.photo);ctx.clip();
  const place=photoPlacement(layout.photo,image,card.photo);ctx.drawImage(image,place.left,place.top,place.width,place.height);
  if(layout.scrim){const fade=ctx.createLinearGradient(0,height*.42,0,height);fade.addColorStop(0,'rgb(0 0 0 / 0)');fade.addColorStop(1,'rgb(0 0 0 / .62)');ctx.fillStyle=fade;ctx.fillRect(0,0,width,height);}
  ctx.restore();
  // The frame sits over the photo and under the words, stickers and pen.
  const frame=frameFor(card.frame?.id);
  if(frame){ctx.save();frame.draw(ctx,width,height,frameColour(frame,card.frame?.colour??null,card.background),layout.photo);ctx.restore();}
  const blocks=layoutBlocks(card,cardMeasure(ctx));
  for(const block of Object.values(blocks))if(block)drawBlock(ctx,block);
  // Stickers sit above the words and below the pen. The preview draws the ones that have loaded.
  for(const item of card.stickers??[]){
    const picture=loadedStickers.get(item.key);if(!picture)continue;
    ctx.save();ctx.translate(item.x,item.y);if(item.rotate)ctx.rotate(item.rotate*Math.PI/180);
    ctx.drawImage(picture,-item.size/2,-item.size/2,item.size,item.size);ctx.restore();
  }
  ctx.lineCap='round';ctx.lineJoin='round';
  for(const stroke of card.strokes){
    ctx.strokeStyle=stroke.color;ctx.lineWidth=stroke.width;ctx.beginPath();
    const p=stroke.points;ctx.moveTo(p[0],p[1]);
    if(p.length===2)ctx.lineTo(p[0]+.01,p[1]);else for(let i=2;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1]);
    ctx.stroke();
  }
  return blocks;
}

/** The finished card as a JPEG at twice the card units: 2160 px wide. */
export async function exportCard(card:Card,image:CanvasImageSource&{width:number;height:number},pixelWidth:number){
  const canvas=document.createElement('canvas');
  try{
    drawCard(canvas,card,image,pixelWidth);
    return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not make this card. Try a smaller size.')),'image/jpeg',.92));
  }finally{canvas.width=canvas.height=1;}
}
