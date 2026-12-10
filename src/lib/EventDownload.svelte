<script lang="ts">
  import {api} from './api';
  import {onDestroy} from 'svelte';
  import {FINGERPRINT_CHUNK,contentFingerprint} from './content-fingerprint';
  import {sha256Hex} from './sha256';
  import {eventFilename,eventGallery,type EventAlbum,type EventItem} from './event-album';
  export let album:EventAlbum,base:string;
  const edition='?edition='+encodeURIComponent(album.edition);
  const controller=new AbortController();
  let folder:FileSystemDirectoryHandle|null=null,picker:HTMLInputElement,busy=false,checked=false,received=false,galleryOK=false;
  let failed:EventItem[]=[],verified=0,status='',error='';
  const filePath=(item:EventItem)=>base+'/files/'+item.id;
  const choose=(window as Window & {showDirectoryPicker?:(options:{mode:string})=>Promise<FileSystemDirectoryHandle>}).showDirectoryPicker;
  async function verify(item:EventItem,file:File){
    if(file.size!==item.size)return false;
    const source=await api(filePath(item)+'/hashes'+edition),expected=contentFingerprint(item.size,source.digests);
    if(!expected)throw Error('Could not check '+item.name+'.');
    for(let i=0;i<expected.digests.length;i++){controller.signal.throwIfAborted();
      if(await sha256Hex(file.slice(i*FINGERPRINT_CHUNK,(i+1)*FINGERPRINT_CHUNK))!==expected.digests[i])return false;}
    return true;
  }
  async function put(dir:FileSystemDirectoryHandle,name:string,value:string|ReadableStream<Uint8Array>){
    const handle=await dir.getFileHandle(name,{create:true}),out=await handle.createWritable();
    if(typeof value==='string'){try{await out.write(value);await out.close();}catch(e){await out.abort().catch(()=>{});throw e;}}else await value.pipeTo(out,{signal:controller.signal});return handle;
  }
  async function saveFolder(){
    if(!choose||busy)return;busy=true;error='';let retry=!!folder&&checked;
    try{if(!folder){const root=await choose.call(window,{mode:'readwrite'});folder=await root.getDirectoryHandle('Event album '+album.edition,{create:true});}
      const originals=await folder.getDirectoryHandle('Originals',{create:true}),todo=retry?[...failed]:album.items;
      if(!retry)verified=0;checked=false;galleryOK=false;failed=[];
      for(const item of todo){controller.signal.throwIfAborted();status='Saving '+item.name;
        try{const res=await fetch('/api'+filePath(item)+edition,{signal:controller.signal});if(!res.ok||!res.body)throw Error('Original unavailable.');
          const handle=await put(originals,eventFilename(item),res.body);
          if(!await verify(item,await handle.getFile()))throw Error('The saved bytes differ.');verified++;
        }catch(e){if(controller.signal.aborted)throw e;failed=[...failed,item];}}
      const index=await put(folder,'Album.html',eventGallery(album));galleryOK=await (await index.getFile()).text()===eventGallery(album);checked=true;status='';
    }catch(e){if((e as Error).name!=='AbortError')error=(e as Error).message;status='';}finally{busy=false;}
  }
  async function verifyFolder(){
    const files=Array.from(picker.files||[]);picker.value='';if(!files.length)return;
    const selected=new Map(files.map(file=>[file.webkitRelativePath.split('/').slice(1).join('/'),file]));
    busy=true;folder=null;error='';checked=false;failed=[];verified=0;galleryOK=false;
    try{const index=selected.get('Album.html');galleryOK=!!index&&index.size===new Blob([eventGallery(album)]).size&&await index.text()===eventGallery(album);
      for(const item of album.items){controller.signal.throwIfAborted();status='Checking '+item.name;
        const file=selected.get('Originals/'+eventFilename(item));
        if(file&&await verify(item,file))verified++;else failed=[...failed,item];}checked=true;
    }catch(e){error=(e as Error).message;}finally{status='';busy=false;}
  }
  async function confirm(){busy=true;error='';try{await api(base+'/receipt','POST',{edition:album.edition,count:verified});received=true;}catch(e){error=(e as Error).message;}finally{busy=false;}}
  onDestroy(()=>controller.abort());
</script>
<p>{album.items.length} originals. Your saved gallery opens offline in <strong>Album.html</strong>.</p>
<div class="actions">
  {#if choose}<button class="primary" disabled={busy||!!folder&&checked&&!failed.length&&galleryOK} onclick={saveFolder}>{folder&&checked&&!failed.length&&galleryOK?'Copy saved':folder&&checked?'Retry '+failed.length+' remaining files':'Save and verify in a folder'}</button>{/if}
  <a class="secondary" href={'/api'+base+'/archive'+edition} download>Download album ZIP</a>
</div>
<details open={!choose}><summary>Verify an extracted ZIP</summary><p>Extract the ZIP, then choose the folder containing Album.html and Originals.</p><input class="picker" aria-label="Extracted album folder" type="file" webkitdirectory bind:this={picker} onchange={verifyFolder}/><button class="secondary" disabled={busy} onclick={()=>picker.click()}>Check saved folder</button></details>
{#if status}<p role="status">{status}</p>{/if}
{#if checked}<p role="status"><strong>{verified} of {album.items.length} originals verified.</strong> {galleryOK?'Offline gallery checked.':'Download the ZIP again to restore Album.html.'}</p>
  {#if failed.length&&!folder}<p>Save each replacement in Originals, then check the folder again.</p><ul>{#each failed as item}<li><a href={'/api'+filePath(item)+edition} download={eventFilename(item)}>Retry {item.name}</a></li>{/each}</ul>{/if}
  {#if verified===album.items.length&&galleryOK&&!received}<button class="primary" disabled={busy} onclick={confirm}>Confirm receipt</button>{/if}
{/if}
{#if received}<p role="status">Receipt confirmed.</p>{/if}{#if error}<p class="error" role="alert">{error}</p>{/if}
<style>.actions{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center}.picker{display:none}details{margin-block:1.5rem}summary{cursor:pointer}li{overflow-wrap:anywhere}</style>
