// Shared-element open and close for the photo viewer, on the spring engine.
// The flying picture is a detached, decorative copy: the real viewer keeps a
// stable layout underneath, so focus, hit-testing and taps never wait on motion.
// A copy keeps one uniform scale and crops with clip-path, so the tile's crop
// grows into the uncropped photo without stretching.
import {ElementSpring,prefersReducedMotion,type MotionStyle} from './animation';

type Box={left:number;top:number;width:number;height:number};
const neutral:MotionStyle={x:0,y:0,scale:1,clipTop:0,clipRight:0,clipBottom:0,clipLeft:0,clipRadius:0,opacity:1};

/**
 * Finds the grid thumbnail a preview was opened from: the opener when it still
 * shows this item, otherwise the tile labelled for the item now on screen.
 */
export function viewerTile(opener:Element|null,name:string,viewer:Element):HTMLImageElement|null{
  const candidates:(Element|null)[]=[opener];
  try{candidates.push(...document.querySelectorAll(`[aria-label^="Preview ${CSS.escape(name)}"]`));}catch{/* A name the selector cannot express keeps the opener only. */}
  for(const candidate of candidates){
    if(!candidate?.isConnected||viewer.contains(candidate))continue;
    const image=candidate.querySelector('.thumbnail img')||candidate.closest('.media-card,.file-row,li,article,figure')?.querySelector('.thumbnail img');
    if(!(image instanceof HTMLImageElement)||!image.currentSrc)continue;
    const box=image.getBoundingClientRect();
    if(box.width<8||box.height<8||box.bottom<0||box.top>innerHeight||box.right<0||box.left>innerWidth)continue;
    return image;
  }
  return null;
}

/** Where `object-position` puts the crop, as 0 to 1 on each axis. */
function focus(position:string){
  const words=position.split(/\s+/),read=(word:string|undefined,fallback=.5)=>word==='left'||word==='top'?0:word==='right'||word==='bottom'?1:word?.endsWith('%')?Number.parseFloat(word)/100:fallback;
  return{x:read(words[0]),y:read(words[1]??words[0])};
}

/**
 * Motion values that make an element laid out at `picture` look exactly like
 * `tile`: one uniform scale from the top left corner, cropped by clip-path.
 */
export function morphValues(picture:Box,tile:Box,position='50% 50%',radius=0):MotionStyle{
  const scale=Math.max(tile.width/picture.width,tile.height/picture.height),spill={x:picture.width*scale-tile.width,y:picture.height*scale-tile.height},at=focus(position);
  const clipLeft=spill.x*at.x/scale,clipTop=spill.y*at.y/scale;
  return{x:tile.left-picture.left-clipLeft*scale,y:tile.top-picture.top-clipTop*scale,scale,clipLeft,clipTop,clipRight:spill.x/scale-clipLeft,clipBottom:spill.y/scale-clipTop,clipRadius:radius/scale};
}

const box=(node:Element):Box=>{const rect=node.getBoundingClientRect();return{left:rect.left,top:rect.top,width:rect.width,height:rect.height};};
const radiusOf=(node:Element)=>Number.parseFloat(getComputedStyle(node).borderTopLeftRadius)||0;

function float<T extends HTMLElement>(node:T,at:Box){
  node.setAttribute('aria-hidden','true');node.removeAttribute('class');
  Object.assign(node.style,{position:'fixed',left:at.left+'px',top:at.top+'px',width:at.width+'px',height:at.height+'px',zIndex:'2147483000',pointerEvents:'none',objectFit:'cover',margin:'0',maxWidth:'none',transformOrigin:'0 0'});
  document.body.append(node);
  return node;
}

/** The picture's own box inside a letterboxed image element. */
function pictureBox(image:HTMLImageElement):Box|null{
  if(!image.complete||!image.naturalWidth)return null;
  const frame=image.getBoundingClientRect(),ratio=image.naturalWidth/image.naturalHeight;
  const width=Math.min(frame.width,frame.height*ratio),height=width/ratio;
  return width<8||height<8?null:{left:frame.left+(frame.width-width)/2,top:frame.top+(frame.height-height)/2,width,height};
}

// Copied to a canvas so the copy survives the viewer revoking its object URL as it closes or moves on.
function pictureCopy(surface:Element|null){
  const image=surface?.querySelector<HTMLImageElement>('.original-image img,img.ready');
  const at=image&&pictureBox(image);
  if(!image||!at)return null;
  const node=document.createElement('canvas'),scale=Math.min(devicePixelRatio||1,1600/Math.max(at.width,at.height));
  node.width=Math.round(at.width*scale);node.height=Math.round(at.height*scale);
  try{node.getContext('2d')?.drawImage(image,0,0,node.width,node.height);}catch{return null;}
  return{at,node};
}

/**
 * Grows a copy of the grid tile into `surface` (already laid out at the photo's
 * size) while the surface waits hidden. Returns a release function that fades the
 * copy once the real picture is ready, or null when there is nothing to grow from.
 */
export function openFromTile(surface:HTMLElement,tile:HTMLImageElement|null){
  if(prefersReducedMotion()||!tile)return null;
  const to=box(surface);
  if(to.width<8||to.height<8)return null;
  const copy=float(tile.cloneNode() as HTMLImageElement,to),spring=new ElementSpring(copy,{},'open');
  spring.jump(morphValues(to,box(tile),getComputedStyle(tile).objectPosition,radiusOf(tile)));
  surface.style.opacity='0';
  let flown=false,ready=false,done=false;
  const finish=()=>{
    if(done||!flown||!ready)return;done=true;
    surface.style.opacity='';
    void spring.to({opacity:0},{spring:'fade-fast'}).finally(()=>copy.remove());
  };
  // A press anywhere lands the copy at once; the viewer below already has the tap.
  const land=()=>{spring.jump(neutral);flown=true;finish();};
  addEventListener('pointerdown',land,{capture:true,once:true});
  void spring.to(neutral).then(()=>{flown=true;removeEventListener('pointerdown',land,{capture:true});finish();});
  const timer=setTimeout(()=>{ready=true;finish();},1500);
  return()=>{clearTimeout(timer);ready=true;finish();};
}

/** Sends a copy of the visible picture back to its tile, or fades it in place; the caller closes the viewer at once. */
export function closeToTile(surface:Element|null,tile:HTMLImageElement|null,backdrop=1){
  if(prefersReducedMotion())return;
  const picture=pictureCopy(surface);
  if(!picture)return;
  const copy=float(picture.node,picture.at),spring=new ElementSpring(copy,{...neutral},tile?'space':'fade');
  const scrim=document.createElement('div');
  Object.assign(scrim.style,{position:'fixed',inset:'0',zIndex:'2147482999',pointerEvents:'none',background:'var(--bg)'});
  scrim.setAttribute('aria-hidden','true');document.body.append(scrim);
  const fade=new ElementSpring(scrim,{opacity:backdrop},'fade');
  void fade.to({opacity:0}).finally(()=>scrim.remove());
  const target=tile?morphValues(picture.at,box(tile),getComputedStyle(tile).objectPosition,radiusOf(tile)):{scale:.92,opacity:0,x:picture.at.width*.04,y:picture.at.height*.04};
  void spring.to(target).finally(()=>copy.remove());
}

/** Carries the outgoing picture off screen at the release speed while the next one arrives, under the viewer's controls. */
export function slideOut(surface:Element|null,direction:-1|1,velocity=0){
  const stage=surface?.closest<HTMLElement>('.media-stage');
  if(prefersReducedMotion()||!stage)return;
  const picture=pictureCopy(surface);
  if(!picture)return;
  const frame=stage.getBoundingClientRect(),copy=picture.node;
  copy.setAttribute('aria-hidden','true');
  Object.assign(copy.style,{position:'absolute',zIndex:'1',left:picture.at.left-frame.left+'px',top:picture.at.top-frame.top+'px',width:picture.at.width+'px',height:picture.at.height+'px',pointerEvents:'none'});
  stage.append(copy);
  const spring=new ElementSpring(copy,{x:0,opacity:1},'space');
  void spring.to({x:-direction*innerWidth*.7,opacity:0},{velocity:{x:velocity}}).finally(()=>copy.remove());
}
