<script lang="ts">
  import {onMount} from 'svelte';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import PhotoEditor from './lib/PhotoEditor.svelte';
  import {draw,type PhotoRecipe} from './lib/recipe';
  import {photoType} from './lib/photo-header';
  import beach from '../marketing-site/assets/family-beach.jpg';
  import mark from '../static/icons/brand/whale-64.png';
  let photo:HTMLImageElement|null=null, filename='',mime='image/jpeg',error='',loading=false;
  let input:HTMLInputElement,objectURL='',request=0;
  async function open(url:string,name:string,type:string,local=false){
    const id=++request;
    loading=true;error='';
    try{
      const img=new Image();img.src=url;await img.decode();
      if(id!==request)return;
      if(objectURL)URL.revokeObjectURL(objectURL);
      objectURL=local?url:'';photo=img;filename=name;mime=type;
    }catch(e){if(id===request)error=e instanceof Error&&e.message.startsWith('Choose')?e.message:'Could not open this photo. Choose a valid JPEG or PNG.';}
    finally{if(local&&objectURL!==url)URL.revokeObjectURL(url);if(id===request)loading=false;}
  }
  async function pick(event:Event){
    const field=event.currentTarget as HTMLInputElement,file=field.files?.[0];field.value='';
    if(!file)return;
    const id=++request;
    loading=true;error='';
    try{
      const type=await photoType(file);
      if(id!==request)return;
      await open(URL.createObjectURL(file),file.name,type,true);
    }catch(e){if(id===request){loading=false;error=e instanceof Error?e.message:'Could not read this file.';}}
  }
  async function download(recipe:PhotoRecipe){
    if(!photo)throw Error('Open a photo first.');
    const type=mime,name=filename.replace(/\.[^.]+$/,'');
    const canvas=document.createElement('canvas');
    try{
      draw(canvas,photo,recipe);
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(Error('Could not export this size. Try a smaller crop.')),type,.93));
      const url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=name+'-edited.'+(type==='image/png'?'png':'jpg');document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
      return 'Edited copy downloaded.';
    }finally{canvas.width=canvas.height=1;}
  }
  onMount(()=>{
    void open(beach,'Beach afternoon.jpg','image/jpeg');
    return ()=>{request++;if(objectURL)URL.revokeObjectURL(objectURL);};
  });
</script>
<main>
  <header class="mast"><div class="brand"><img src={mark} alt=""/>openBacky</div><span>Local editor</span></header>
  <div class="heading"><h1>Photo editor</h1><button class="open" onclick={()=>input.click()}><FolderOpen size={18}/>Open photo</button>
    <input type="file" accept="image/jpeg,image/png" aria-label="Choose a JPEG or PNG" bind:this={input} onchange={pick} hidden/>
  </div>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if loading}<p role="status">Opening photo…</p>{/if}
  {#if photo}<div class="editor-frame">{#key photo}<PhotoEditor image={photo} {filename} saveLabel="Download edited copy" onSave={download}/>{/key}</div>{/if}
</main>
<style>
  @font-face{font-family:Archivo;src:url('../static/fonts/archivo-latin-standard-normal.woff2') format('woff2');font-weight:100 900;font-display:swap}
  :global(body){background:#f3f8f7;color:#182f31;font-family:Archivo,system-ui,sans-serif}
  main{max-width:1230px;margin:0 auto;padding:0 clamp(14px,4vw,54px) 40px}
  .mast,.heading,.brand,.open{display:flex;align-items:center}.mast{justify-content:space-between;height:62px;border-bottom:1px solid #c5d6d3}.mast>span{font-size:.86rem;color:#486460}.brand{font-size:1.08rem;font-weight:700;gap:8px}.brand img{width:32px;height:32px}
  .heading{gap:12px;justify-content:space-between;margin:26px 0 18px}h1{font-size:clamp(1.75rem,4vw,2.5rem);letter-spacing:-.04em;margin:0;line-height:1.12;font-weight:650}
  .open{background:#ffddc4;color:#3f3129;border:1px solid #d9b59a;border-radius:999px;padding:10px 18px;min-height:44px;gap:8px;font:600 .94rem Archivo,system-ui;cursor:pointer}.open:hover{background:#ffd1af}.open:focus-visible{outline:3px solid #007970;outline-offset:3px}
  p[role=alert]{color:#92282b} @media(max-width:760px){.mast{height:50px}.heading{margin:19px 0 13px}}
  /* The editor fills a fixed-height frame, as it fills the app's full-screen dialog. */
  .editor-frame{height:max(560px,calc(100dvh - 150px));border-radius:24px;overflow:hidden;box-shadow:0 0 0 1px #dce5e3}
</style>
