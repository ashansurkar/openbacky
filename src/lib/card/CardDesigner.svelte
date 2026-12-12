<script lang="ts">
  // Make a card from a photo: a template, words in a few typefaces, the photo framed in its slot, and
  // a pen. It opens full screen like the photo editor, with the card in the middle and one floating
  // panel (under it on phones, beside it from 900px). The card is drawn here in the browser and saved
  // as a new JPEG through the normal upload path, so it works the same on every openBacky.
  import {onMount,tick} from 'svelte';
  import {X,Save,LayoutTemplate,Type,Image as ImageIcon,PenLine,TextAlignStart,TextAlignCenter,TextAlignEnd,Eraser,Undo2,LocateFixed,ArrowLeft,ArrowRight,ArrowUp,ArrowDown,RotateCcw,Sticker as StickerIcon,Plus,Trash2} from '@lucide/svelte';
  import {suggestFocalPoint} from '../../../media-container/focal-point';
  import {dialogBackLayer} from '../dialog';
  import {cardFonts,cardFontsReady,loadCardFonts,type CardFont} from './card-fonts';
  import {loadSticker,loadStickers,loadedStickers,stickerCategories,stickerLabels,type StickerKey} from './card-stickers';
  import {cardSizes,defaultStickers,exportScale,fieldIds,fieldLabels,newCard,penColours,styleOf,templateFor,templates,textColours,
    type Backing,type Block,type Card,type CardSize,type FieldId,type FieldStyle,type TemplateId} from './card-layout';
  import {drawCard,exportCard,photoPlacement} from './card-render';
  import {frameColour,frameFor,frames,type FrameId} from './card-frames';

  let {source,fallback='',subject='estimate',destination,onSave,onSaved,onClose}:{
    source:string;fallback?:string;subject?:{x:number;y:number}|'estimate';destination:string;
    onSave:(file:File)=>Promise<string>;onSaved:(message:string)=>void;onClose:()=>void;
  }=$props();

  let dialog:HTMLDialogElement,keep=$state<HTMLButtonElement>(),frame=$state<HTMLDivElement>(),canvas=$state<HTMLCanvasElement>();
  let image=$state<HTMLImageElement|null>(null),card=$state<Card|null>(null),blocks=$state<Partial<Record<FieldId,Block>>>({});
  let loading=$state(true),error=$state(''),fontsReady=$state(false),busy=$state(false),problem=$state(''),discarding=$state(false);
  let tab=$state<'design'|'text'|'stickers'|'photo'|'draw'>('design'),selected=$state<FieldId>('title'),shownWidth=$state(0);
  // The sticker being changed (replace mode), or null to add new ones; and the group shown in the panel.
  let chosenSticker=$state<number|null>(null),stickerGroup=$state('celebrate'),stickerVersion=$state(0);
  const templateGroups:Record<TemplateId,string>={caption:'celebrate',birthday:'celebrate',christmas:'festival','new-year':'celebrate',seasons:'celebrate',invitation:'celebrate',thanks:'love','save-date':'love',
    congrats:'achievement',anniversary:'love',baby:'baby',festival:'festival','get-well':'nature',graduation:'achievement'};
  const picked=$derived(card&&chosenSticker!==null?card.stickers[chosenSticker]??null:null);
  let penColour=$state('#ffffff'),penWidth=$state(12),first='',objectUrl='';
  const controller=new AbortController();
  const size=$derived(card?cardSizes[card.size]:cardSizes.square);
  const template=$derived(templateFor(card?.template??'birthday'));
  const style=$derived(card?styleOf(card,selected):null);
  const dirty=()=>!!card&&JSON.stringify(card)!==first;

  // Owned photos open from the original, decoded by the browser so EXIF orientation is applied; others,
  // RAW files and very large originals use the 1,440px preview.
  async function decode(url:string){
    const response=await fetch(url,{cache:'no-store',signal:controller.signal});
    if(!response.ok)throw Error('Could not open this photo.');
    const blob=await response.blob();
    if(blob.size>48*1024*1024)throw Error('This photo is too large for a card.');
    const address=URL.createObjectURL(blob),photo=new Image();photo.src=address;
    try{await photo.decode();}catch(reason){URL.revokeObjectURL(address);throw reason;}
    if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=address;return photo;
  }
  function estimate(photo:HTMLImageElement){
    const sample=document.createElement('canvas'),scale=Math.min(1,64/Math.max(photo.naturalWidth,photo.naturalHeight));
    sample.width=Math.max(1,Math.round(photo.naturalWidth*scale));sample.height=Math.max(1,Math.round(photo.naturalHeight*scale));
    const ctx=sample.getContext('2d')!;ctx.drawImage(photo,0,0,sample.width,sample.height);
    const data=ctx.getImageData(0,0,sample.width,sample.height).data;
    return suggestFocalPoint(new Uint8Array(data.buffer,data.byteOffset,data.byteLength),sample.width,sample.height,4);
  }
  async function open(){
    loading=true;error='';
    try{
      const [photo]=await Promise.all([decode(source).catch(reason=>{if(!fallback||controller.signal.aborted)throw reason;return decode(fallback);}),
        loadCardFonts().then(()=>fontsReady=true)]);
      image=photo;card=newCard('birthday','square',subject==='estimate'?estimate(photo):subject);first=JSON.stringify(card);stickerGroup=templateGroups[card.template];
      // The templates' suggested stickers, for their previews.
      void loadStickers(templates.flatMap(t=>defaultStickers(t.id,'square').map(item=>item.key))).then(()=>stickerVersion++,()=>{});
    }catch(reason){if(!controller.signal.aborted)error=reason instanceof Error&&reason.name!=='TypeError'?reason.message:'Could not open this photo or the card fonts. Check your connection and try again.';}
    finally{loading=false;}
  }

  // The preview is drawn at the screen's own pixel size, up to the export size.
  // Stickers load as the card uses them; each one that arrives redraws the card.
  $effect(()=>{
    for(const item of card?.stickers??[])if(!loadedStickers.has(item.key))void loadSticker(item.key).then(()=>stickerVersion++,()=>{});
  });
  $effect(()=>{
    void stickerVersion;
    if(!canvas||!card||!image||!fontsReady)return;
    const width=Math.min(size.width*exportScale,Math.ceil((shownWidth||360)*(window.devicePixelRatio||1)));
    blocks=drawCard(canvas,card,image,width);
  });
  onMount(()=>{
    dialog.showModal();const back=dialogBackLayer(()=>void close());back.update(true);void open();
    const observer=new ResizeObserver(()=>shownWidth=frame?.getBoundingClientRect().width??0);
    const watch=setInterval(()=>{if(frame){observer.observe(frame);clearInterval(watch);}},50);
    return ()=>{controller.abort();back.destroy();observer.disconnect();clearInterval(watch);if(objectUrl)URL.revokeObjectURL(objectUrl);dialog.close();};
  });

  async function close(){
    if(busy||discarding)return;
    if(dirty()){discarding=true;await tick();keep?.focus();return;}
    onClose();
  }
  function choose(id:TemplateId){if(card&&card.template!==id){card=newCard(id,card.size,card.photo,card);chosenSticker=null;stickerGroup=templateGroups[id];}}
  function resize(next:CardSize){if(card&&card.size!==next){card=newCard(card.template,next,card.photo,card);chosenSticker=null;}}
  // One frame at a time: picking another replaces it, None removes it.
  const chosenFrame=$derived(frameFor(card?.frame?.id));
  function setFrame(id:FrameId|null){if(card)card.frame=id?{id,colour:card.frame?.id===id?card.frame.colour:null}:null;}
  // Frame tiles: the frame alone on the card's colour, with a placeholder where the photo goes.
  function frameThumb(node:HTMLCanvasElement,args:{id:FrameId;background:string;colour:string|null}){
    const paint=(a:typeof args)=>{
      const frame=frameFor(a.id);if(!frame)return;
      const pixels=Math.round((node.clientWidth||64)*(window.devicePixelRatio||1));node.width=node.height=pixels;
      // Drawn on a half-size card so the frame's details are big enough to tell apart in a small tile.
      const ctx=node.getContext('2d')!,scale=pixels/540;ctx.setTransform(scale,0,0,scale,0,0);
      ctx.fillStyle=a.background;ctx.fillRect(0,0,540,540);
      const photo={x:110,y:110,width:320,height:250,shape:'rect' as const,radius:16};
      ctx.fillStyle='rgb(128 128 128 / .35)';ctx.beginPath();ctx.roundRect(photo.x,photo.y,photo.width,photo.height,photo.radius);ctx.fill();
      frame.draw(ctx,540,540,frameColour(frame,a.colour,a.background),photo);
    };
    paint(args);return {update:paint};
  }
  // With a sticker chosen, picking one replaces it in place; otherwise it is added near the middle.
  function pickSticker(key:StickerKey){
    if(!card)return;
    if(picked&&chosenSticker!==null){card.stickers[chosenSticker]={...picked,key};return;}
    const n=card.stickers.length,offset=((n%5)-2)*48;
    card.stickers.push({key,x:Math.round(size.width/2+offset),y:Math.round(size.height/2+offset),size:220,rotate:0});
    chosenSticker=card.stickers.length-1;
  }
  function chooseSticker(index:number){chosenSticker=index;tab='stickers';}
  function removeSticker(index:number){if(!card)return;card.stickers.splice(index,1);chosenSticker=null;}
  function restick(patch:{size?:number;rotate?:number}){if(card&&picked&&chosenSticker!==null)card.stickers[chosenSticker]={...picked,...patch};}
  function stickerKey(event:KeyboardEvent,index:number){
    if(!card)return;const item=card.stickers[index],step=event.shiftKey?40:8;
    const moves:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    // Handled keys stop here: the photo viewer underneath uses Delete for Trash and arrows for photos.
    if(moves[event.key]){event.preventDefault();event.stopPropagation();card.stickers[index]={...item,x:item.x+moves[event.key][0],y:item.y+moves[event.key][1]};}
    else if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();event.stopPropagation();removeSticker(index);}
    else if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();chooseSticker(index);}
  }
  function restyle(patch:Partial<FieldStyle>){if(card)card.styles[selected]={...card.styles[selected],...patch};}
  // Once any words move, every block keeps the place it is shown in, so nothing else jumps.
  function freeze(){if(!card)return;for(const id of fieldIds){const block=blocks[id];if(block&&card.styles[id]?.y===undefined)card.styles[id]={...card.styles[id],y:Math.round(block.y)};}}
  function nudge(id:FieldId,dx:number,dy:number){
    if(!card)return;freeze();const block=blocks[id],current=styleOf(card,id);
    card.styles[id]={...card.styles[id],x:current.x+dx,y:(current.y??block?.y??size.height/2)+dy};
  }
  function resetPosition(){if(!card)return;for(const id of fieldIds){const {x:_x,y:_y,...rest}=card.styles[id]??{};card.styles[id]=rest;}}
  function select(id:FieldId){selected=id;tab='text';}

  // Pointer gestures on the card: drag a text block to move it (a tap selects it), drag the photo to
  // frame it, or draw while Draw is open. Positions are converted to card units.
  type Gesture={kind:'text';id:FieldId;start:{x:number;y:number};origin:{x:number;y:number};moved:boolean}|{kind:'sticker';index:number;start:{x:number;y:number};origin:{x:number;y:number};moved:boolean}|{kind:'photo';start:{x:number;y:number};origin:{x:number;y:number}}|{kind:'pen'};
  let gesture:Gesture|null=null,pointer=-1,guideX=$state(false),guideY=$state(false);
  const snapDistance=24;
  function units(event:PointerEvent){const box=frame!.getBoundingClientRect();return {x:(event.clientX-box.left)/box.width*size.width,y:(event.clientY-box.top)/box.height*size.height};}
  function down(event:PointerEvent){
    if(!card||!image||!event.isPrimary||event.button!==0||gesture)return;
    const at=units(event),target=(event.target as HTMLElement).closest<HTMLElement>('[data-field]'),stuck=(event.target as HTMLElement).closest<HTMLElement>('[data-sticker]');
    if(tab==='draw'){card.strokes.push({color:penColour,width:penWidth,points:[Math.round(at.x),Math.round(at.y)]});gesture={kind:'pen'};}
    else if(stuck){const index=Number(stuck.dataset.sticker),item=card.stickers[index];gesture={kind:'sticker',index,start:at,origin:{x:item.x,y:item.y},moved:false};}
    else if(target){const id=target.dataset.field as FieldId,current=styleOf(card,id);gesture={kind:'text',id,start:at,origin:{x:current.x,y:blocks[id]?.y??current.y??0},moved:false};}
    else{const slot=templateFor(card.template).layout(size.width,size.height).photo;if(at.x<slot.x||at.y<slot.y||at.x>slot.x+slot.width||at.y>slot.y+slot.height)return;gesture={kind:'photo',start:at,origin:{x:card.photo.x,y:card.photo.y}};}
    pointer=event.pointerId;frame!.setPointerCapture(pointer);event.preventDefault();
  }
  function move(event:PointerEvent){
    if(!gesture||event.pointerId!==pointer||!card||!image)return;
    const at=units(event);
    if(gesture.kind==='pen'){const points=card.strokes[card.strokes.length-1].points,lx=points[points.length-2],ly=points[points.length-1];if(Math.hypot(at.x-lx,at.y-ly)>=3)points.push(Math.round(at.x),Math.round(at.y));}
    else if(gesture.kind==='sticker'){
      const dx=at.x-gesture.start.x,dy=at.y-gesture.start.y;if(!gesture.moved&&Math.hypot(dx,dy)<6)return;gesture.moved=true;
      let x=Math.round(gesture.origin.x+dx),y=Math.round(gesture.origin.y+dy);guideX=guideY=false;
      if(Math.abs(x-size.width/2)<snapDistance){x=size.width/2;guideX=true;}
      if(Math.abs(y-size.height/2)<snapDistance){y=size.height/2;guideY=true;}
      card.stickers[gesture.index]={...card.stickers[gesture.index],x,y};
    }
    else if(gesture.kind==='text'){
      const dx=at.x-gesture.start.x,dy=at.y-gesture.start.y;if(!gesture.moved&&Math.hypot(dx,dy)<6)return;if(!gesture.moved)freeze();gesture.moved=true;
      let x=Math.round(gesture.origin.x+dx),y=Math.round(gesture.origin.y+dy);
      // Words snap to the card's centre lines, which show while they hold there.
      const block=blocks[gesture.id],align=styleOf(card,gesture.id).align;guideX=guideY=false;
      if(block){
        const offset=align==='left'?block.width/2:align==='right'?-block.width/2:0;
        if(Math.abs(x+offset-size.width/2)<snapDistance){x=Math.round(size.width/2-offset);guideX=true;}
        if(Math.abs(y+block.height/2-size.height/2)<snapDistance){y=Math.round(size.height/2-block.height/2);guideY=true;}
      }
      card.styles[gesture.id]={...card.styles[gesture.id],x,y};
    }
    else{const slot=templateFor(card.template).layout(size.width,size.height).photo,place=photoPlacement(slot,image,card.photo);
      card.photo.x=Math.min(1,Math.max(0,gesture.origin.x-(at.x-gesture.start.x)/place.width));card.photo.y=Math.min(1,Math.max(0,gesture.origin.y-(at.y-gesture.start.y)/place.height));}
  }
  function up(event:PointerEvent){
    if(!gesture||event.pointerId!==pointer)return;
    if(gesture.kind==='text'&&!gesture.moved)select(gesture.id);
    if(gesture.kind==='sticker'&&!gesture.moved)chooseSticker(gesture.index);
    gesture=null;guideX=guideY=false;if(frame?.hasPointerCapture(pointer))frame.releasePointerCapture(pointer);pointer=-1;
  }
  function blockKey(event:KeyboardEvent,id:FieldId){
    const step=event.shiftKey?40:8,moves:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    if(moves[event.key]){event.preventDefault();event.stopPropagation();nudge(id,...moves[event.key]);}
    else if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();select(id);}
  }

  function stamp(){const d=new Date(),p=(n:number)=>String(n).padStart(2,'0');return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;}
  async function save(){
    if(!card||!image||busy)return;
    busy=true;problem='';
    try{
      await loadCardFonts();
      if(!cardFontsReady(fieldIds.filter(id=>card!.texts[id]?.trim()).map(id=>styleOf(card!,id).font)))throw Error('The card fonts did not load. Check your connection and try again.');
      // Every sticker must be in the saved card, so saving waits for them rather than leave one out.
      try{await loadStickers(card.stickers.map(item=>item.key));}catch{throw Error('The stickers did not load. Check your connection and try again.');}
      const blob=await exportCard($state.snapshot(card) as Card,image,size.width*exportScale);
      const message=await onSave(new File([blob],`${template.fileName} ${stamp()}.jpg`,{type:'image/jpeg'}));
      first=JSON.stringify(card);onSaved(message);
    }catch(reason){problem=reason instanceof Error?reason.message:'Could not save the card. Try again.';}
    finally{busy=false;}
  }
  const fonts=Object.entries(cardFonts) as [CardFont,typeof cardFonts[CardFont]][];
  const backings:{value:Backing;label:string}[]=[{value:'none',label:'Plain'},{value:'shadow',label:'Shadow'},{value:'band',label:'Box'}];
  const widths=[{label:'Thin',value:6},{label:'Medium',value:12},{label:'Thick',value:24}];
  const shape=(key:CardSize)=>`width:${Math.round(14*cardSizes[key].width/cardSizes[key].height)}px;height:14px`;

  // Template previews use the same renderer, with the person's own words and photo.
  function preview(node:HTMLCanvasElement,args:{id:TemplateId;card:Card|null;image:HTMLImageElement|null;ready:boolean;version:number}){
    const paint=(a:typeof args)=>{if(a.card&&a.image&&a.ready)drawCard(node,newCard(a.id,a.card.size,a.card.photo,a.card),a.image,Math.round((node.clientWidth||76)*(window.devicePixelRatio||1)));};
    paint(args);return {update:paint};
  }
</script>

<dialog bind:this={dialog} class="card-designer" aria-labelledby="card-designer-title" oncancel={(e)=>{e.preventDefault();if(discarding)discarding=false;else void close();}}>
  <div class="layout" inert={discarding}>
    <header class="topbar">
      <button class="round" type="button" aria-label="Close card" title="Close" disabled={busy} onclick={()=>void close()}><X size={21}/></button>
      <div class="heading"><h2 id="card-designer-title">Make a card</h2><small title={`${size.width*exportScale} × ${size.height*exportScale} px`}>{size.label} · saves to {destination}</small></div>
      <button class="primary save" type="button" disabled={!card||busy} onclick={save}><Save size={17}/><span>{busy?'Saving card…':'Save card'}</span></button>
    </header>

    <section class="stage-wrap" aria-label="Card preview">
      <div class="stage">
        {#if card}
          <div class="card-frame" class:drawing={tab==='draw'} bind:this={frame} style={'--ratio:'+size.width/size.height} role="group" aria-label="Card"
            onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}>
            <canvas bind:this={canvas} aria-label={'Card preview: '+fieldIds.map(id=>card?.texts[id]).filter(Boolean).join(', ')}></canvas>
            {#if tab!=='draw'}
              {#each fieldIds as id (id)}{@const block=blocks[id]}{#if block}
                <button type="button" class="text-box" class:chosen={selected===id&&tab==='text'} data-field={id} aria-label={'Move '+fieldLabels[id].toLowerCase()} aria-describedby="card-move-hint"
                  style={`left:${(block.x-16)/size.width*100}%;top:${(block.y-10)/size.height*100}%;width:${(block.width+32)/size.width*100}%;height:${(block.height+20)/size.height*100}%;transform:rotate(${block.style.rotate??0}deg)`}
                  onkeydown={(e)=>blockKey(e,id)}></button>
              {/if}{/each}
              {#each card.stickers as item,index (index)}
                <button type="button" class="sticker-box" class:chosen={chosenSticker===index&&tab==='stickers'} data-sticker={index} aria-label={'Move '+stickerLabels[item.key].toLowerCase()+' sticker'} aria-describedby="card-sticker-hint"
                  style={`left:${item.x/size.width*100}%;top:${item.y/size.height*100}%;width:max(44px,${item.size/size.width*100}%);transform:translate(-50%,-50%) rotate(${item.rotate}deg)`}
                  onkeydown={(e)=>stickerKey(e,index)}></button>
              {/each}
            {/if}
            {#if guideX}<i class="guide vertical" aria-hidden="true"></i>{/if}{#if guideY}<i class="guide horizontal" aria-hidden="true"></i>{/if}
          </div>
          <span class="sr" id="card-sticker-hint">Drag to move. Arrow keys move it, Shift for larger steps. Delete removes it. Enter chooses it to replace.</span>
          <span class="sr" id="card-move-hint">Drag to move. Arrow keys move it, Shift for larger steps. Enter edits the words.</span>
        {:else if error}<div class="status"><p role="alert">{error}</p><button class="secondary" type="button" onclick={open}>Try again</button></div>
        {:else}<div class="status"><span class="spinner" aria-hidden="true"></span><p role="status">Opening photo…</p></div>{/if}
      </div>
      {#if problem}<p class="note problem" role="alert">{problem}</p>{/if}
    </section>

    <aside aria-label="Card controls">
      {#if card&&style}
        {#if tab==='design'}
          <section class="panel" aria-label="Design">
            <div class="templates" role="group" aria-label="Template">
              {#each templates as t (t.id)}<button type="button" class="template" aria-pressed={card.template===t.id} onclick={()=>choose(t.id)}><canvas use:preview={{id:t.id,card,image,ready:fontsReady,version:stickerVersion}} aria-hidden="true"></canvas><span>{t.name}</span></button>{/each}
            </div>
            <div class="row">
              <div class="chips" role="group" aria-label="Size">{#each Object.entries(cardSizes) as [key,value] (key)}<button type="button" class="chip" aria-pressed={card.size===key} onclick={()=>resize(key as CardSize)}><i class="shape" style={shape(key as CardSize)} aria-hidden="true"></i>{value.label}</button>{/each}</div>
            </div>
            {#if template.backgrounds.length>1}<div class="swatches" role="group" aria-label="Background colour">
              {#each template.backgrounds as swatch (swatch.value)}<button type="button" class="swatch" aria-label={swatch.name} title={swatch.name} aria-pressed={card.background===swatch.value} style={'--swatch:'+swatch.value} onclick={()=>card!.background=swatch.value}></button>{/each}
            </div>{/if}
            <p class="label" id="card-frame-label">Frame</p>
            <div class="frames" role="group" aria-labelledby="card-frame-label">
              <button type="button" class="frame-choice" aria-pressed={!card.frame} onclick={()=>setFrame(null)}><span class="frame-none" aria-hidden="true"></span><span>None</span></button>
              {#each frames as frame (frame.id)}<button type="button" class="frame-choice" aria-pressed={card.frame?.id===frame.id} onclick={()=>setFrame(frame.id)}><canvas use:frameThumb={{id:frame.id,background:card.background,colour:card.frame?.id===frame.id?card.frame.colour:null}} aria-hidden="true"></canvas><span>{frame.name}</span></button>{/each}
            </div>
            {#if chosenFrame&&chosenFrame.colours.length>1}<div class="swatches" role="group" aria-label="Frame colour">
              {#each chosenFrame.colours as swatch (swatch.value)}<button type="button" class="swatch" aria-label={swatch.name} title={swatch.name} aria-pressed={frameColour(chosenFrame,card.frame?.colour??null,card.background)===swatch.value} style={'--swatch:'+(swatch.css??swatch.value)} onclick={()=>{if(card?.frame)card.frame={...card.frame,colour:swatch.value};}}></button>{/each}
            </div>{/if}
          </section>
        {:else if tab==='text'}
          <section class="panel" aria-label="Words">
            <div class="chips" role="group" aria-label="Choose the words to change">{#each fieldIds as id (id)}<button type="button" class="chip" aria-pressed={selected===id} onclick={()=>selected=id}>{fieldLabels[id]}</button>{/each}</div>
            <label class="field">{fieldLabels[selected]} text<textarea rows={selected==='details'?3:2} value={card.texts[selected]} oninput={(e)=>card!.texts[selected]=e.currentTarget.value} placeholder="Type here"></textarea></label>
            <div class="chips fonts" role="group" aria-label="Typeface">{#each fonts as [key,font] (key)}<button type="button" class="chip" aria-pressed={style.font===key} style={`font-family:"${font.family}";font-weight:${font.weight}`} onclick={()=>restyle({font:key})}>{font.label}</button>{/each}</div>
            <label class="slider">Text size <span class="value" aria-hidden="true">{style.size}</span><input type="range" min="24" max="220" value={style.size} oninput={(e)=>restyle({size:e.currentTarget.valueAsNumber})}/></label>
            <div class="swatches" role="group" aria-label="Text colour">{#each textColours as swatch (swatch.value)}<button type="button" class="swatch" aria-label={swatch.name} title={swatch.name} aria-pressed={style.color===swatch.value} style={'--swatch:'+swatch.value} onclick={()=>restyle({color:swatch.value})}></button>{/each}</div>
            <div class="tilt"><label class="slider">Tilt <span class="value" aria-hidden="true">{style.rotate??0}°</span><input type="range" min="-20" max="20" step="1" value={style.rotate??0} aria-valuetext={(style.rotate??0)+' degrees'} oninput={(e)=>restyle({rotate:e.currentTarget.valueAsNumber})}/></label>
              <button type="button" class="reset" aria-label="Straighten the words" title="Straighten the words" disabled={!style.rotate} onclick={()=>restyle({rotate:0})}><RotateCcw size={16}/></button></div>
            <div class="row">
              <div class="tools" role="group" aria-label="Alignment">
                <button type="button" aria-label="Align left" title="Align left" aria-pressed={style.align==='left'} onclick={()=>restyle({align:'left',x:blocks[selected]?.x??80})}><TextAlignStart size={18}/></button>
                <button type="button" aria-label="Centre" title="Centre" aria-pressed={style.align==='center'} onclick={()=>restyle({align:'center',x:size.width/2})}><TextAlignCenter size={18}/></button>
                <button type="button" aria-label="Align right" title="Align right" aria-pressed={style.align==='right'} onclick={()=>{const b=blocks[selected];restyle({align:'right',x:b?b.x+b.width:size.width-80});}}><TextAlignEnd size={18}/></button>
              </div>
              <div class="chips" role="group" aria-label="Behind the words">{#each backings as b (b.value)}<button type="button" class="chip" aria-pressed={style.backing===b.value} onclick={()=>restyle({backing:b.value})}>{b.label}</button>{/each}</div>
            </div>
            <div class="tools" role="group" aria-label={'Move '+fieldLabels[selected].toLowerCase()}>
              <button type="button" aria-label="Move left" title="Move left" onclick={()=>nudge(selected,-20,0)}><ArrowLeft size={17}/></button>
              <button type="button" aria-label="Move up" title="Move up" onclick={()=>nudge(selected,0,-20)}><ArrowUp size={17}/></button>
              <button type="button" aria-label="Move down" title="Move down" onclick={()=>nudge(selected,0,20)}><ArrowDown size={17}/></button>
              <button type="button" aria-label="Move right" title="Move right" onclick={()=>nudge(selected,20,0)}><ArrowRight size={17}/></button>
              <button type="button" class="chip" onclick={resetPosition}><RotateCcw size={16}/>Reset positions</button>
            </div>
          </section>
        {:else if tab==='stickers'}
          <section class="panel" aria-label="Stickers">
            {#if picked&&chosenSticker!==null}
              <div class="row sticker-head"><p class="hint"><strong>Replace {stickerLabels[picked.key].toLowerCase()}</strong>: tap another sticker below.</p>
                <button type="button" class="chip" onclick={()=>chosenSticker=null}><Plus size={16}/>Add new</button></div>
              <label class="slider">Size <span class="value" aria-hidden="true">{Math.round(picked.size/size.width*100)}%</span><input type="range" min="60" max="700" step="2" value={picked.size} aria-valuetext={Math.round(picked.size/size.width*100)+' percent of the card width'} oninput={(e)=>restick({size:e.currentTarget.valueAsNumber})}/></label>
              <div class="tilt"><label class="slider">Tilt <span class="value" aria-hidden="true">{picked.rotate}°</span><input type="range" min="-45" max="45" step="1" value={picked.rotate} aria-valuetext={picked.rotate+' degrees'} oninput={(e)=>restick({rotate:e.currentTarget.valueAsNumber})}/></label>
                <button type="button" class="reset" aria-label="Straighten the sticker" title="Straighten the sticker" disabled={!picked.rotate} onclick={()=>restick({rotate:0})}><RotateCcw size={16}/></button></div>
              <button type="button" class="chip remove" onclick={()=>removeSticker(chosenSticker!)}><Trash2 size={16}/>Remove sticker</button>
            {:else}<p class="hint">Tap a sticker to add it. Tap one on the card to move, resize or replace it.</p>{/if}
            <div class="chips groups" role="group" aria-label="Sticker groups">{#each stickerCategories as group (group.id)}<button type="button" class="chip" aria-pressed={stickerGroup===group.id} onclick={()=>stickerGroup=group.id}>{group.label}</button>{/each}</div>
            <div class="sticker-grid" role="group" aria-label={picked?'Replace with':'Add a sticker'}>
              {#each stickerCategories.find(group=>group.id===stickerGroup)?.keys??[] as key (key)}
                <button type="button" class="sticker-choice" aria-label={stickerLabels[key]} title={stickerLabels[key]} aria-pressed={picked?.key===key} onclick={()=>pickSticker(key)}><img src={'/stickers/'+key+'.svg'} alt="" width="44" height="44" loading="lazy" decoding="async"/></button>
              {/each}
            </div>
          </section>
        {:else if tab==='photo'}
          <section class="panel" aria-label="Photo">
            <p class="hint">Drag the photo on the card to frame it.</p>
            <label class="slider">Zoom <span class="value" aria-hidden="true">{Math.round(card.photo.zoom*100)}%</span><input type="range" min="1" max="3" step="0.01" value={card.photo.zoom} oninput={(e)=>card!.photo.zoom=e.currentTarget.valueAsNumber}/></label>
            <button type="button" class="chip" onclick={()=>{if(card&&image){const point=subject==='estimate'?estimate(image):subject;card.photo.x=point.x;card.photo.y=point.y;card.photo.zoom=1;}}}><LocateFixed size={16}/>Centre on the subject</button>
          </section>
        {:else}
          <section class="panel" aria-label="Draw">
            <p class="hint">Draw on the card with your finger, pen or mouse.</p>
            <div class="swatches" role="group" aria-label="Pen colour">{#each penColours as swatch (swatch.value)}<button type="button" class="swatch" aria-label={swatch.name} title={swatch.name} aria-pressed={penColour===swatch.value} style={'--swatch:'+swatch.value} onclick={()=>penColour=swatch.value}></button>{/each}</div>
            <div class="row">
              <div class="chips" role="group" aria-label="Pen width">{#each widths as w (w.value)}<button type="button" class="chip" aria-pressed={penWidth===w.value} onclick={()=>penWidth=w.value}><i class="dot" style={`width:${Math.max(4,w.value/2)}px;height:${Math.max(4,w.value/2)}px`} aria-hidden="true"></i>{w.label}</button>{/each}</div>
              <div class="tools">
                <button type="button" aria-label="Undo the last line" title="Undo the last line" disabled={!card.strokes.length} onclick={()=>card!.strokes.pop()}><Undo2 size={18}/></button>
                <button type="button" aria-label="Clear the drawing" title="Clear the drawing" disabled={!card.strokes.length} onclick={()=>card!.strokes=[]}><Eraser size={18}/></button>
              </div>
            </div>
          </section>
        {/if}
      {/if}
      <div class="tabs" role="group" aria-label="Card tools">
        <button type="button" aria-pressed={tab==='design'} disabled={!card} onclick={()=>tab='design'}><LayoutTemplate size={21}/>Design</button>
        <button type="button" aria-pressed={tab==='text'} disabled={!card} onclick={()=>tab='text'}><Type size={21}/>Words</button>
        <button type="button" aria-pressed={tab==='stickers'} disabled={!card} onclick={()=>tab='stickers'}><StickerIcon size={21}/>Stickers</button>
        <button type="button" aria-pressed={tab==='photo'} disabled={!card} onclick={()=>tab='photo'}><ImageIcon size={21}/>Photo</button>
        <button type="button" aria-pressed={tab==='draw'} disabled={!card} onclick={()=>tab='draw'}><PenLine size={21}/>Draw</button>
      </div>
    </aside>
  </div>
  {#if discarding}
    <div class="scrim"><div class="discard" role="alertdialog" aria-modal="true" aria-labelledby="card-discard-title">
      <h3 id="card-discard-title">Discard this card?</h3><p>Your photo is not changed.</p>
      <div class="discard-actions"><button class="secondary" type="button" bind:this={keep} onclick={()=>discarding=false}>Keep editing</button><button class="primary danger" type="button" onclick={onClose}>Discard</button></div>
    </div></div>
  {/if}
</dialog>

<style>
  dialog{position:fixed;inset:0;width:100%;max-width:none;height:100dvh;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:var(--bg);color:var(--ink);overflow:hidden;overscroll-behavior:contain}
  dialog::backdrop{background:var(--bg)}
  .layout{--c-wash:color-mix(in srgb,var(--ink) 7%,transparent);--c-rail:color-mix(in srgb,var(--ink) 16%,transparent);display:grid;grid-template:auto minmax(0,1fr) auto/minmax(0,1fr);height:100%}
  .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:var(--hit,44px);margin:0;padding:0 12px;border:1px solid transparent;border-radius:999px;background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer}
  button:disabled{opacity:.42;cursor:default}button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
  .topbar{display:flex;align-items:center;gap:10px;padding:calc(12px + var(--safe-top,0px)) max(12px,var(--safe-right,0px)) 8px max(12px,var(--safe-left,0px))}
  .round{flex:none;width:46px;height:46px;min-height:46px;padding:0;border-radius:16px;background:var(--surface);box-shadow:0 4px 14px color-mix(in srgb,var(--shade) 12%,transparent),0 0 0 1px var(--line);color:var(--ink)}
  .heading{flex:1;min-width:0;line-height:1.3}.heading h2{margin:0;font-size:1rem;font-weight:700;letter-spacing:-.01em}
  .heading small{display:block;overflow:hidden;color:var(--muted);font-size:.8125rem;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}
  .save{flex:none;padding:0 18px;white-space:nowrap}
  .stage-wrap{position:relative;display:grid;min-height:0}
  .stage{container-type:size;display:grid;place-items:center;min-height:0;padding:6px 16px 12px;overflow:hidden}
  .card-frame{position:relative;width:min(100cqw,calc(100cqh * var(--ratio)));aspect-ratio:var(--ratio);touch-action:none;user-select:none;-webkit-user-select:none;box-shadow:0 10px 30px color-mix(in srgb,var(--shade) 18%,transparent);border-radius:4px;overflow:hidden;cursor:grab}
  .card-frame.drawing{cursor:crosshair}.card-frame canvas{display:block;width:100%;height:100%}
  .text-box{position:absolute;min-height:0;padding:0;border:1.5px dashed transparent;border-radius:10px;cursor:move;touch-action:none}
  @media(hover:hover){.text-box:hover{border-color:rgb(255 255 255 / .8);box-shadow:0 0 0 1px rgb(0 0 0 / .25)}}
  .text-box.chosen,.text-box:focus-visible{border-color:#fff;box-shadow:0 0 0 1.5px var(--accent);outline:none}
  .status{display:grid;justify-items:center;gap:12px;text-align:center}.status p{margin:0;color:var(--muted)}.status [role=alert]{color:var(--danger)}
  .spinner{width:28px;height:28px;border:3px solid color-mix(in srgb,var(--accent) 22%,transparent);border-top-color:var(--accent);border-radius:50%;animation:spin .9s linear infinite}@keyframes spin{to{transform:rotate(1turn)}}
  .note{position:absolute;left:50%;bottom:16px;z-index:3;max-width:calc(100% - 32px);margin:0;padding:10px 16px;border-radius:22px;background:var(--danger);color:var(--on-accent);font-size:.875rem;font-weight:650;translate:-50% 0}
  aside{display:flex;flex-direction:column;width:min(calc(100% - 24px),560px);max-height:min(56dvh,470px);margin:0 auto calc(12px + var(--safe-bottom,0px));border-radius:28px;background:var(--surface);box-shadow:0 10px 28px color-mix(in srgb,var(--shade) 16%,transparent),0 0 0 1px var(--line);overflow:hidden}
  .panel{display:grid;grid-auto-rows:max-content;align-content:start;gap:12px;flex:1 1 auto;min-height:0;padding:14px;overflow:auto;overscroll-behavior:contain;animation:panel-in .2s cubic-bezier(.2,.8,.2,1)}
  @keyframes panel-in{from{opacity:0;transform:translateY(6px)}}
  .tabs{display:flex;gap:4px;padding:6px;border-top:1px solid var(--line)}
  .tabs button{flex:1;flex-direction:column;gap:3px;min-height:54px;padding:6px 2px;border-radius:22px;font-size:.75rem;font-weight:650;line-height:1.2}
  .tabs button[aria-pressed=true]{background:var(--tint);color:var(--accent)}
  .templates{display:flex;gap:10px;overflow-x:auto;scrollbar-width:none;padding:4px 2px;scroll-snap-type:x proximity;overscroll-behavior-x:contain;min-height:128px}
  /* Templates scroll sideways on phones at a fixed size, so every one stays legible however many there are. */
  .template{flex:0 0 84px;flex-direction:column;justify-content:flex-start;gap:6px;min-width:0;min-height:0;padding:0;border:0;border-radius:12px;color:var(--muted);font-size:.75rem;line-height:1.2;text-align:center;scroll-snap-align:start}
  .template canvas{width:100%;height:auto;border-radius:8px;box-shadow:0 0 0 1px var(--line)}
  .template[aria-pressed=true] canvas{box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--accent)}.template[aria-pressed=true] span{color:var(--accent);font-weight:700}
  .row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
  .chips{display:flex;flex-wrap:wrap;gap:6px}
  .chip{min-height:40px;padding:0 14px;background:var(--c-wash);color:var(--ink);font-size:.8125rem;font-weight:650;white-space:nowrap}
  .chip[aria-pressed=true]{border-color:var(--accent);background:var(--tint);color:var(--accent)}
  .fonts .chip{font-size:.95rem}
  .shape{display:inline-block;border:1.5px solid currentColor;border-radius:2px}.dot{display:inline-block;border-radius:50%;background:currentColor}
  .swatches{display:flex;flex-wrap:wrap;gap:6px}
  .swatch{width:34px;height:34px;min-height:34px;padding:0;border:0;border-radius:50%;background:var(--swatch);box-shadow:inset 0 0 0 1px rgb(0 0 0 / .18)}
  .swatch[aria-pressed=true]{box-shadow:inset 0 0 0 1px rgb(0 0 0 / .18),0 0 0 2px var(--surface),0 0 0 4px var(--accent)}
  .tools{display:flex;flex-wrap:wrap;align-items:center;gap:2px}.tools>button:not(.chip){width:var(--hit,44px);padding:0}
  .tools button[aria-pressed=true]{background:var(--tint);color:var(--accent)}
  .field{display:grid;gap:6px;font-size:.875rem;font-weight:650}
  .field textarea{width:100%;min-height:0;padding:10px 12px;border:1px solid var(--control);border-radius:var(--radius-field,14px);background:var(--surface);color:var(--ink);font:inherit;font-size:max(16px,1rem);font-weight:500;resize:vertical}
  .hint{margin:0;color:var(--muted);font-size:.8125rem}
  .sticker-box{position:absolute;aspect-ratio:1;min-height:0;padding:0;border:1.5px dashed transparent;border-radius:14px;background:none;cursor:move;touch-action:none}
  @media(hover:hover){.sticker-box:hover{border-color:rgb(255 255 255 / .8);box-shadow:0 0 0 1px color-mix(in srgb,var(--shade) 30%,transparent)}}
  .sticker-box.chosen,.sticker-box:focus-visible{border-color:#fff;box-shadow:0 0 0 1.5px var(--accent);outline:none}
  .sticker-head{flex-wrap:nowrap}.sticker-head .hint{flex:1;min-width:0}
  .groups{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:2px;min-height:46px}
  .groups .chip{flex:none}
  .sticker-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(56px,1fr));gap:6px}
  .sticker-choice{width:100%;aspect-ratio:1;min-height:52px;padding:6px;border-radius:16px;background:var(--c-wash)}
  .sticker-choice img{width:100%;height:100%;object-fit:contain;pointer-events:none}
  .sticker-choice[aria-pressed=true]{border-color:var(--accent);background:var(--tint)}
  .chip.remove{justify-self:start;color:var(--danger)}
  .label{margin:4px 0 -4px;font-size:.8125rem;font-weight:700;color:var(--ink)}
  .frames{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:4px 2px;min-height:96px;scroll-snap-type:x proximity}
  .frame-choice{flex:0 0 70px;flex-direction:column;justify-content:flex-start;gap:5px;min-height:0;padding:0;border:0;border-radius:12px;color:var(--muted);font-size:.6875rem;line-height:1.2;text-align:center;scroll-snap-align:start}
  .frame-choice canvas,.frame-none{width:64px;height:64px;border-radius:10px;box-shadow:0 0 0 1px var(--line)}
  .frame-none{display:block;background:repeating-linear-gradient(135deg,transparent 0 9px,color-mix(in srgb,var(--ink) 10%,transparent) 9px 10px)}
  .frame-choice[aria-pressed=true] canvas,.frame-choice[aria-pressed=true] .frame-none{box-shadow:0 0 0 2px var(--surface),0 0 0 4px var(--accent)}
  .frame-choice[aria-pressed=true] span:last-child{color:var(--accent);font-weight:700}
  .guide{position:absolute;z-index:2;pointer-events:none;background:#ffb164;box-shadow:0 0 0 1px color-mix(in srgb,var(--shade) 35%,transparent)}
  .guide.vertical{top:0;bottom:0;left:50%;width:2px;margin-left:-1px}.guide.horizontal{left:0;right:0;top:50%;height:2px;margin-top:-1px}
  .tilt{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:6px}
  .tilt .reset{width:var(--hit,44px);padding:0}
  .slider{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;font-size:.875rem;font-weight:650}.slider .value{color:var(--muted);font-variant-numeric:tabular-nums}
  .slider input{grid-column:1/-1;width:100%;min-height:0;height:34px;margin:0;padding:0;border:0!important;background:transparent!important;accent-color:var(--accent)}
  @media(hover:hover){.chip:hover:not([aria-pressed=true]),.tools button:hover:enabled:not([aria-pressed=true]),.tabs button:hover:enabled:not([aria-pressed=true]),.round:hover{background:color-mix(in srgb,var(--ink) 11%,transparent)}}
  .scrim{position:fixed;inset:0;z-index:10;display:grid;place-items:center;padding:16px;background:var(--overlay)}
  .discard{width:min(100%,360px);padding:22px;border-radius:var(--radius-dialog,28px);background:var(--surface);box-shadow:0 20px 70px color-mix(in srgb,var(--shade) 22%,transparent)}
  .discard h3{margin:0;font-size:1.125rem}.discard p{margin:6px 0 18px;color:var(--muted)}.discard-actions{display:flex;gap:10px}.discard-actions button{flex:1}
  @media(min-width:900px){
    .layout{grid-template:auto minmax(0,1fr)/minmax(0,1fr) 360px}
    .topbar{grid-column:1/-1;padding-inline:20px}
    .stage{padding:8px 32px 24px}
    aside{grid-column:2;grid-row:2;width:auto;max-height:none;margin:0 20px 20px 0;border-radius:var(--radius-card,24px)}
    .tabs{order:-1;border-top:0;border-bottom:1px solid var(--line)}
    .panel{padding:18px}.templates,.groups,.frames{flex-wrap:wrap;overflow:visible}.frame-choice{flex-basis:calc((100% - 32px)/5)}.frame-choice canvas,.frame-none{width:100%;height:auto;aspect-ratio:1}.template{flex:0 0 calc((100% - 20px)/3);max-width:none}.swatch{width:36px;height:36px;min-height:36px}
  }
  @media(max-width:360px){.save{padding:0 14px}.save :global(svg){display:none}}
  @media(prefers-reduced-motion:reduce){.panel{animation:none}.spinner{animation:none;border-right-color:var(--accent)}}
  @media(forced-colors:active){button{border-color:ButtonText}:is(.chip,.tabs button,.swatch,.template,.tools button)[aria-pressed=true]{outline:3px solid Highlight}}
</style>
