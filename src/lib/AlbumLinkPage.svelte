<script lang="ts">
  // An album link (/a/<token>): opens the album for anyone who already has access, at their own level, and
  // lets signed-in people without access ask the owner. It names the album only when the owner chose to.
  import {onMount} from 'svelte';
  import {Clock,Images,Link2Off,LogIn,UserPlus} from '@lucide/svelte';
  import PublicPage from './PublicPage.svelte';
  import {rememberSignInReturn} from './sign-in-return';
  let {token}:{token:string}=$props();
  type View={signedIn:boolean;access?:'owner'|'member'|'recipient'|'none';albumId?:string;receivedId?:string;title?:string|null;canRequest?:boolean;request?:'pending'|'approved'|'declined'|null};
  let view=$state<View|null>(null),error=$state(''),gone=$state(false),busy=$state(false),asked=$state(false);
  let title=$derived(view?.title||(gone?'Album link unavailable':'An openBacky album'));

  async function load(){
    busy=true;error='';
    try{
      const response=await fetch('/api/album-links/'+token,{credentials:'same-origin'}),value=await response.json();
      if(response.status===404){gone=true;return;}
      if(!response.ok)throw Error(value.error||'This album link could not be opened.');
      view=value;
      // People with access go straight to the album, as themselves.
      if(value.access==='owner'||value.access==='member')location.replace('/albums/'+value.albumId);
      else if(value.access==='recipient')location.replace('/received/'+value.receivedId);
    }catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  function signIn(){rememberSignInReturn('/a/'+token);location.assign('/login');}
  async function ask(){
    busy=true;error='';
    try{
      const response=await fetch('/api/album-links/'+token+'/requests',{method:'POST',credentials:'same-origin',headers:{'X-Openbacky':'1','Content-Type':'application/json'},body:'{}'});
      const value=await response.json();if(!response.ok)throw Error(value.error||'The request could not be sent.');
      view={...view!,request:'pending'};asked=true;
    }catch(reason){error=(reason as Error).message;}finally{busy=false;}
  }
  onMount(()=>{void load();});
</script>

<PublicPage {title} detail={view?.title||gone?'':'Shared on openBacky'}>
  <section class="public-view album-link">
    {#if gone}
      <span class="public-view-icon"><Link2Off size={26} aria-hidden="true"/></span>
      <p>This album link was turned off or replaced. Ask the person who sent it for a new one.</p>
    {:else if !view&&busy}<p role="status">Opening the album…</p>
    {:else if view&&!view.signedIn}
      <span class="public-view-icon"><Images size={26} aria-hidden="true"/></span>
      <p>Sign in to open this album. If it has been shared with you, it opens straight away{view.canRequest?'; if not, you can ask the owner for access':''}.</p>
      <button type="button" class="primary wide" onclick={signIn}><LogIn size={18} aria-hidden="true"/>Sign in</button>
    {:else if view?.access==='none'}
      {#if view.request==='pending'}
        <span class="public-view-icon"><Clock size={26} aria-hidden="true"/></span>
        <p role="status">{asked?'Request sent.':'Your request is waiting for the owner.'} You’ll get a notification when they answer.</p>
      {:else if view.canRequest}
        <span class="public-view-icon"><UserPlus size={26} aria-hidden="true"/></span>
        <p>{view.request==='declined'?'The owner declined your last request.':'This album hasn’t been shared with you yet.'} Ask the owner, and they can choose what you can do.</p>
        <button type="button" class="primary wide" disabled={busy} onclick={ask}><UserPlus size={18} aria-hidden="true"/>Ask for access</button>
      {:else}
        <span class="public-view-icon"><Images size={26} aria-hidden="true"/></span>
        <p>This album hasn’t been shared with you. Ask the person who sent the link.</p>
      {/if}
    {:else if view}<p role="status">Opening the album…</p>{/if}
    {#if error}<div class="error" role="alert">{error}</div>{/if}
  </section>
</PublicPage>

<style>
  .album-link p{max-width:34rem}
</style>
