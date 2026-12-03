<script lang="ts">
  import {onMount} from 'svelte';
  import {Image as ImageIcon} from '@lucide/svelte';
  import {NativeSync} from './native-sync';
  import type {DeviceMedia,DeviceMediaSelection} from './native-sync-contract';
  import {phonePhotoOrigin} from './viewer-original';

  export let item:DeviceMedia;
  export let loadPreview:(item:DeviceMediaSelection,size:number)=>Promise<string|null>;
  export let onDisplay:(item:DeviceMedia,original:boolean,width:number,height:number)=>void;
  export let onFailure:()=>void;
  let preview='',source='',original=false,previewFailed=false,sourceFailed=false,active=false,request=0;
  function unavailable(){source='';sourceFailed=true;if(previewFailed)onFailure();}
  function noPreview(){preview='';previewFailed=true;if(sourceFailed)onFailure();}

  onMount(()=>{
    active=true;
    const selection={id:item.id,revision:item.revision};
    void loadPreview(selection,1024).then(data=>{if(active){if(data)preview=data;else noPreview();}}).catch(()=>{if(active)noPreview();});
    async function open(){
      if(document.hidden){if(!original){request++;source='';}return;}
      if(original||source)return;sourceFailed=false;
      const generation=++request;
      try{
        const {ticket}=await NativeSync.prepareDevicePhoto({items:[selection]});
        if(!active||generation!==request)return;
        if(ticket&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(ticket))source=phonePhotoOrigin+'/'+ticket;
        else unavailable();
      }catch{if(active&&generation===request)unavailable();}
    }
    void open();document.addEventListener('visibilitychange',open);
    return()=>{active=false;document.removeEventListener('visibilitychange',open);};
  });
  async function loaded(image:HTMLImageElement){
    try{await image.decode();}catch{if(active&&image.src===source)unavailable();return;}
    if(!active||image.src!==source||!image.naturalWidth)return;
    original=true;onDisplay(item,true,image.naturalWidth,image.naturalHeight);
  }
</script>

{#if !original}
  <span class="thumbnail large">
    {#if preview}<img class="ready" src={preview} alt={item.name} draggable="false" onerror={noPreview} onload={event=>{const image=event.currentTarget as HTMLImageElement;if(active&&!original)onDisplay(item,false,image.naturalWidth,image.naturalHeight);}}/>
    {:else if previewFailed&&sourceFailed}<span role="status">Photo preview unavailable</span>{:else}<ImageIcon aria-hidden="true"/>{/if}
  </span>
{/if}
{#if source}<span class="original-image" class:decoding={!original}><img src={source} alt={item.name} draggable="false" referrerpolicy="no-referrer" onload={event=>void loaded(event.currentTarget as HTMLImageElement)} onerror={unavailable}/></span>{/if}
