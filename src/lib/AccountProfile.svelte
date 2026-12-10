<script lang="ts">
  import {tick} from 'svelte';
  import {Camera,Check,Pencil,X} from '@lucide/svelte';
  import {api,hasAvatar,type User} from './api';
  import AvatarEditor from './AvatarEditor.svelte';

  export let user:User;
  export let onChanged:(user:User)=>void;

  const usernamePattern='[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]';
  let editing:'name'|'username'|null=null,draft='',busy=false,error='',avatarOpen=false;
  let editInput:HTMLInputElement,avatarButton:HTMLButtonElement;
  function start(field:'name'|'username'){editing=field;draft=field==='name'?user.displayName||user.email.split('@')[0]:user.username||'';error='';void tick().then(()=>editInput?.focus());}
  function cancel(){editing=null;error='';}
  function hideBrokenAvatar(event:Event){(event.currentTarget as HTMLImageElement).style.display='none';}
  async function save(event:SubmitEvent){event.preventDefault();if(!editing||busy)return;const displayName=editing==='name'?draft.trim():user.displayName||user.email.split('@')[0],username=editing==='username'?draft.trim().toLowerCase():user.username||'';if(!username){error='Add a username before saving your name.';return;}if(displayName===user.displayName&&username===user.username){cancel();return;}busy=true;error='';try{const result=await api('/profile','PATCH',{displayName,username});onChanged(result.user);editing=null;}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
  function closeAvatar(){avatarOpen=false;void tick().then(()=>avatarButton?.focus());}
</script>

<section class="profile-summary" aria-label="Your profile">
  <div class="profile-photo-control"><span class="profile-avatar">{(user.displayName||user.email).slice(0,1).toUpperCase()}{#if hasAvatar(user)}{#key user.avatarVersion}<img src={'/api/avatars/'+user.id+'?v='+user.avatarVersion} alt="" onerror={hideBrokenAvatar}/>{/key}{/if}</span><button bind:this={avatarButton} type="button" class="avatar-camera" title="Edit profile photo" aria-label="Edit profile photo" onclick={()=>avatarOpen=true}><Camera size={16}/></button></div>
  <div class="profile-copy">
    {#if editing==='name'}<form class="profile-edit-form" onsubmit={save}><label class="visually-hidden" for="account-display-name">Display name</label><input bind:this={editInput} id="account-display-name" bind:value={draft} maxlength="80" autocomplete="name" required/><button type="submit" aria-label="Save display name" title="Save display name" disabled={busy}><Check size={17}/></button><button type="button" aria-label="Cancel editing display name" title="Cancel" disabled={busy} onclick={cancel}><X size={17}/></button></form>
    {:else}<div class="editable-line name-line"><h2>{user.displayName||user.email}</h2><button type="button" aria-label="Edit display name" title="Edit display name" onclick={()=>start('name')}><Pencil size={16}/></button></div>{/if}
    {#if editing==='username'}<form class="profile-edit-form username-edit" onsubmit={save}><span aria-hidden="true">@</span><label class="visually-hidden" for="account-username">Username</label><input bind:this={editInput} id="account-username" bind:value={draft} minlength="3" maxlength="30" pattern={usernamePattern} autocomplete="username" autocapitalize="none" spellcheck="false" required/><button type="submit" aria-label="Save username" title="Save username" disabled={busy}><Check size={17}/></button><button type="button" aria-label="Cancel editing username" title="Cancel" disabled={busy} onclick={cancel}><X size={17}/></button></form>
    {:else}<div class="editable-line username-line"><span>{user.username?'@'+user.username:'Add a username'}</span><button type="button" aria-label="Edit username" title="Edit username" onclick={()=>start('username')}><Pencil size={15}/></button></div>{/if}
    <p>{user.role==='ADMIN'?'Administrator':'Member'}</p>
    {#if error}<p class="profile-error" role="alert">{error}</p>{/if}
  </div>
</section>
{#if avatarOpen}<AvatarEditor {user} {onChanged} onClose={closeAvatar}/>{/if}

<style>
  .profile-summary{display:flex;align-items:center;gap:18px;min-width:0}.profile-photo-control{position:relative;flex:0 0 84px;width:84px;height:84px}.profile-avatar{position:relative;display:grid;place-items:center;width:84px;height:84px;overflow:hidden;border-radius:50%;background:var(--tint)!important;color:var(--accent)!important;font-size:2rem;font-weight:650}.profile-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.avatar-camera{position:absolute;right:-8px;bottom:-8px;display:grid;place-items:center;width:44px;height:44px;min-height:44px;padding:0;border:3px solid var(--surface);border-radius:50%;background:var(--accent);color:var(--on-accent);transition:transform var(--spring-space-fast-duration) var(--spring-space-fast)}.avatar-camera:hover{background:var(--accent-hover)}.avatar-camera:active{transform:scale(.94)}
  .profile-copy{min-width:0;flex:1}.editable-line{display:flex;align-items:center;gap:2px;min-width:0}.editable-line h2,.editable-line span{min-width:0;overflow-wrap:anywhere}.editable-line h2{margin:0;font-size:1.375rem;font-weight:650;letter-spacing:-.015em;line-height:1.25}.editable-line button,.profile-edit-form button{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;min-height:44px;padding:0;border-radius:50%;color:var(--muted)}.editable-line button:hover,.profile-edit-form button:hover:not(:disabled){background:var(--tint);color:var(--accent)}.editable-line button:focus-visible,.profile-edit-form button:focus-visible,.avatar-camera:focus-visible{outline:3px solid var(--accent);outline-offset:2px}.username-line{color:var(--muted);font-size:.9375rem}.profile-copy p{display:inline-flex;margin:6px 0 0;padding:2px 10px;border-radius:var(--radius-pill);background:var(--tint);color:var(--accent);font-size:.75rem;font-weight:650}.profile-copy .profile-error{display:block;padding:0;background:none;color:var(--danger);font-size:.875rem;font-weight:500}
  .profile-edit-form{display:flex;align-items:center;gap:4px;min-width:0}.profile-edit-form input{flex:1;min-width:0;width:100%;min-height:44px;padding:6px 12px;border-radius:var(--radius-field);font-size:max(16px,1rem)}.profile-edit-form button[type=submit]{background:var(--accent);color:var(--on-accent)}.profile-edit-form button[type=submit]:hover:not(:disabled){background:var(--accent-hover);color:var(--on-accent)}.username-edit{margin-top:4px}.username-edit>span{color:var(--muted)}
  @media(max-width:400px){.profile-summary{gap:16px}.profile-photo-control,.profile-avatar{width:72px;height:72px}.profile-photo-control{flex-basis:72px}.editable-line h2{font-size:1.1875rem}}
  @media(prefers-reduced-motion:reduce){.avatar-camera{transition:none}.avatar-camera:active{transform:none}}
</style>
