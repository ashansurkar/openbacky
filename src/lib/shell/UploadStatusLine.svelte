<script lang="ts">
  // The header's upload status: words first ("Uploading 3 of 12", "2 failed"), a progress line
  // that springs forward and an apricot sheen only while uploading. When everything has finished
  // it rests as the Transfers icon. Transfers wraps it in its dialog trigger.
  import {CloudUpload,TriangleAlert,Pause,ArrowDownUp} from '@lucide/svelte';
  import {ElementSpring} from '$lib/animation';
  import type {StatusLineTone} from '$lib/transfer-state';

  let {tone,text,progress,motionAllowed=true}:{tone:StatusLineTone;text:string;progress:number|null;motionAllowed?:boolean}=$props();
  let fill=$state<HTMLElement|null>(null),fillSpring:ElementSpring|undefined;

  $effect(()=>{
    if(!fill||progress===null)return;
    const value=Math.max(.02,Math.min(1,progress));
    if(fillSpring?.element!==fill){fillSpring=new ElementSpring(fill,{scaleX:value},'space');fillSpring.jump({scaleX:value});return;}
    // Progress only springs forward; a new batch starts from its own value.
    if(value<(fillSpring.value.scaleX??0))fillSpring.jump({scaleX:value});else void fillSpring.to({scaleX:value});
  });
</script>

<span class="status-line" data-tone={tone} data-sheen={tone==='active'&&motionAllowed?'':undefined}>
  <span class="status-line-mark" aria-hidden="true">{#if tone==='attention'}<TriangleAlert size={16}/>{:else if tone==='waiting'}<Pause size={15}/>{:else if tone==='active'}<CloudUpload size={16}/>{:else}<ArrowDownUp size={16}/>{/if}</span>
  <span class="status-line-text">{text}</span>
  {#if progress!==null}<span class="status-line-track" aria-hidden="true"><i bind:this={fill}></i></span>{/if}
</span>
