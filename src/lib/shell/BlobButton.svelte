<script lang="ts">
  // The main action: a 60px accent circle that squashes under a press and springs back round.
  // Its owner opens a Sheet with this button as the origin, so the sheet grows out of it.
  import {Plus} from '@lucide/svelte';
  import {ElementSpring} from '$lib/animation';

  let {label='Add',expanded=false,disabled=false,controls,onclick,element=$bindable(null)}:{
    label?:string;expanded?:boolean;disabled?:boolean;controls?:string;onclick:()=>void;element?:HTMLButtonElement|null;
  }=$props();
  let shape:HTMLSpanElement,spring:ElementSpring|undefined;
  const press=(down:boolean)=>{spring??=new ElementSpring(shape,{},'space-fast');void spring.to(down?{scaleX:1.07,scaleY:.92}:{scaleX:1,scaleY:1});};
</script>

<button bind:this={element} class="blob-button" type="button" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={expanded} aria-controls={controls} {disabled}
  onpointerdown={()=>{if(!disabled)press(true);}} onpointerup={()=>press(false)} onpointerleave={()=>press(false)} onpointercancel={()=>press(false)}
  onclick={()=>{press(false);onclick();}}>
  <span class="blob-shape" bind:this={shape} aria-hidden="true"><Plus size={26} strokeWidth={2.4}/></span>
</button>
