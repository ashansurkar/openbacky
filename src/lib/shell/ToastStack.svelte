<script lang="ts">
  // Toasts stack at the bottom above the bar. The page still sets one `message`; each new
  // message joins the stack and pushes older ones back. Swipe sideways or tap X to dismiss.
  import {untrack} from 'svelte';
  import {Check,Info,X} from '@lucide/svelte';
  import {drag,presence,present,ElementSpring} from '$lib/animation';

  type Toast={id:number;text:string;warning:boolean;leaving?:boolean};
  let {message,serial=0,warning=false,onDismiss}:{message:string;serial?:number;warning?:boolean;onDismiss:()=>void}=$props();
  let toasts=$state<Toast[]>([]),next=0,current=-1;
  const timers=new Map<number,ReturnType<typeof setTimeout>>();

  $effect(()=>{
    const text=message,alert=warning;void serial;
    untrack(()=>show(text,alert));
  });
  function show(text:string,alert:boolean){
    if(!text){if(current>=0)remove(current,false);current=-1;return;}
    const id=next++;current=id;
    // At most three stay; the oldest leaves with its exit move rather than vanishing.
    // A warning describes live state (such as the selection limit), so a new one replaces any older warning.
    const kept=new Set(toasts.filter(toast=>!toast.leaving&&!(alert&&toast.warning)).slice(-2).map(toast=>toast.id));
    toasts=[...toasts.map(toast=>kept.has(toast.id)?toast:{...toast,leaving:true}),{id,text,warning:alert}];
    // The page clears its own message after a while; older ones leave on their own timer.
    for(const toast of toasts)if(toast.id!==id&&!timers.has(toast.id))timers.set(toast.id,setTimeout(()=>remove(toast.id),4500));
  }

  function remove(id:number,notify=true){
    clearTimeout(timers.get(id));timers.delete(id);
    if(id===current&&notify){current=-1;onDismiss();}
    toasts=toasts.map(toast=>toast.id===id?{...toast,leaving:true}:toast);
  }
  function mount(node:HTMLElement,id:number){
    presence(node,'toast');void present(node,true);
    const spring=new ElementSpring(node.parentElement!,{x:0},'space');
    const stop=drag(node,{axis:'x',origin:()=>({x:spring.value.x??0,y:0}),
      move:({x})=>spring.jump({x,opacity:1-Math.min(.7,Math.abs(x)/node.offsetWidth)}),
      end:({x,vx,cancelled})=>{
        if(!cancelled&&(Math.abs(x)>node.offsetWidth*.35||Math.abs(vx)>700)){const away=Math.sign(x||vx)*node.offsetWidth*1.2;void spring.to({x:away,opacity:0},{velocity:{x:vx}});remove(id);}
        else void spring.to({x:0,opacity:1}).then(settled=>{if(settled)spring.clear();});
      }});
    return {destroy(){stop();spring.clear();}};
  }
  function leave(node:HTMLElement,leaving:boolean){
    const update=(value:boolean)=>{if(value)void present(node,false).then(done=>{if(done)toasts=toasts.filter(toast=>!(toast.leaving&&node.dataset.toast===String(toast.id)));});};
    update(leaving);return {update};
  }
</script>

<ol class="toast-stack" aria-label="Notifications">
  {#each toasts as toast,index (toast.id)}
    <li class="toast-slot" class:behind={index<toasts.length-1} style:--depth={toasts.length-1-index}>
      <div class="toast" class:selection-warning={toast.warning} data-toast={toast.id} role={toast.warning?'alert':'status'} aria-hidden={toast.leaving?'true':undefined} inert={toast.leaving} use:mount={toast.id} use:leave={!!toast.leaving}>
        {#if toast.warning}<Info size={18}/>{:else}<Check size={18}/>{/if}<span class="toast-text">{toast.text}</span>
        <button class="icon-button" aria-label="Dismiss notification" onclick={()=>remove(toast.id)}><X size={16}/></button>
      </div>
    </li>
  {/each}
</ol>
