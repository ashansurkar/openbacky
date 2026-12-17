<script lang="ts">
 // Sharing a folder on the shared share sheet. Household accounts may manage;
 // people outside the household view or contribute, and hosted servers can invite
 // email guests. The footer submits the current selection or closes the sheet.
 import type {RecipientCandidate} from './recipient-picker';
 import {allPages,api} from './api';
 import {onMount,type Snippet} from 'svelte';
 import AccessRoleSelect from './AccessRoleSelect.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import SelectMenu from './SelectMenu.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import LinkPanel from './LinkPanel.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,guestRows,linkRows,recipientRows,untilRevoked,type AccessRow,type RowAction} from './access-rows';
 export let footer:Snippet<[action?:Snippet]>;
 export let folder:{id:string;name:string};
 export let notify:(message:string)=>void=()=>{};
 export let way:'household'|'external'|'link'='household';
 let recipients:any[]=[],guests:any[]=[],links:any[]=[],householdMembers:any[]=[],selectedMembers:string[]=[],person:RecipientCandidate|null=null,pickerRevision=0,permission='VIEW',hours='168',allowDownload=true,busy=false,error='',newLink='',linkId='',guestSupported=false,shared='',sharing=false;
 let loadingMembers=true,memberError='',loadingLinks=true,linkError='',loadingAccess=true,accessUnavailable=false;
 $: rows=[...recipientRows(recipients),...guestRows(guests),...linkRows(links,{shownId:way==='link'?linkId:''})];
 $: chosenGuest=way==='external'&&person?.kind==='guest';
 $: if(chosenGuest&&hours==='0')hours='168';
 $: availableMembers=householdMembers.filter(member=>!recipients.some(item=>item.recipient===member.id));
 $: targets=way==='household'?availableMembers.filter(item=>selectedMembers.includes(item.id)):way==='external'&&person?[person]:[];

 function listed(candidate:RecipientCandidate){
  if(candidate.kind==='account')return recipients.some(account=>account.recipient===candidate.id);
  // An email invitation may have resolved to an existing account on the server.
  const email=candidate.email?.toLowerCase();
  return !!email&&[...guests,...recipients].some(row=>row.email?.toLowerCase()===email);
 }
 function resetComposer(){person=null;pickerRevision++;permission='VIEW';hours='168';allowDownload=true;}
 async function load(){
  busy=loadingAccess=true;error='';
  try{
   const access=await api('/folders/'+folder.id+'/access');
   recipients=access.recipients;guests=access.guests;accessUnavailable=false;
   // A lost reply can leave an already-saved recipient selected, even on manual retry.
   const hadMembers=selectedMembers.length>0;
   selectedMembers=selectedMembers.filter(id=>!recipients.some(account=>account.recipient===id));
   if((person&&listed(person))||(way==='household'&&hadMembers&&!selectedMembers.length))resetComposer();
  }catch{
   accessUnavailable=true;recipients=[];guests=[];
  }finally{busy=loadingAccess=false;}
 }
 // Listing every public link can take several pages. It mustn't block private shares.
 async function loadLinks(){
  loadingLinks=true;linkError='';
  try{links=(await allPages('/shares','shares')).filter(item=>item.entry_id===folder.id);}
  catch{linkError='Couldn’t load folder links. Reopen sharing to try again.';}
  finally{loadingLinks=false;}
 }
 // Manage is household only, so moving to People or Link drops it back to View.
 function changeWay(next:typeof way){person=null;pickerRevision++;error='';shared='';if(next!=='household'&&permission==='MANAGE')permission='VIEW';}
 async function share(){
  if(busy||accessUnavailable||!targets.length)return;
  if(!['VIEW','CONTRIBUTE',...(way==='household'?['MANAGE']:[])].includes(permission)){error='Choose an access level for this sharing method.';return;}
  const selected=targets;
  busy=sharing=true;error='';shared='';
  try{
   let invitedGuest=false;
   for(const item of selected){
    if(item.kind==='guest'){
     const result=await api('/folders/'+folder.id+'/guests','POST',{email:item.email,permission,allowDownload,hours:Number(hours)});
     invitedGuest=result.kind==='guest';
    }else await api('/recipient-shares','POST',{entryId:folder.id,recipientId:item.id,permission,allowDownload,hours:way==='household'?0:Number(hours)});
    selectedMembers=selectedMembers.filter(id=>id!==item.id);
   }
   resetComposer();
   shared=invitedGuest?'Invitation sent':'Shared';
   notify(invitedGuest?'Guest invitation sent.':selected.length===1?'Folder shared with their openBacky account.':'Folder shared with '+selected.length+' household members.');
   await load();
  }catch(reason){
   // The server may have committed the grant before the response failed.
   await load();
   if(!accessUnavailable)error=(way==='household'?selectedMembers.length:person)
    ?(reason as Error).message:'This recipient is already listed. Check their permissions under People with access.';
  }finally{busy=sharing=false;}
 }
 async function updateRecipient(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/recipient-shares/'+item.id,'PATCH',changes);await load();notify('Folder access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeRecipient(id:string){busy=true;error='';try{await api('/recipient-shares/'+id,'DELETE');await load();notify('Folder access revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function updateGuest(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/folders/'+folder.id+'/guests/'+item.id,'PATCH',changes);await load();notify('Guest access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function guestAction(item:any,action:'resend'|'renew'|'remove'){busy=true;error='';try{if(action==='remove')await api('/folders/'+folder.id+'/guests/'+item.id,'DELETE');else await api('/folders/'+folder.id+'/guests/'+item.id+'/'+action,'POST',{});await load();notify(action==='remove'?'Guest access revoked.':action==='renew'?'Guest invitation renewed.':'Invitation email sent.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeLink(id:string){busy=true;error='';try{await api('/shares/'+id,'DELETE');if(id===linkId){newLink='';linkId='';}await loadLinks();notify('Folder link revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Role and downloads keep the expiry: only a duration change sends hours.
 function update(row:AccessRow,changes:{permission?:string;allowDownload?:boolean;hours?:string}){const item=row.source,next=changes.permission??item.permission,download=changes.allowDownload??!!item.allow_download;return row.kind==='guest'?updateGuest(item,next,download,changes.hours):updateRecipient(item,next,download,changes.hours);}
 function action(row:AccessRow,kind:RowAction){return guestAction(row.source,kind==='renew'?'renew':'resend');}
 function revoke(row:AccessRow){return row.kind==='link'?revokeLink(row.source.id):row.kind==='guest'?guestAction(row.source,'remove'):revokeRecipient(row.source.id);}
 onMount(()=>{
  void load();void loadLinks();
  void api('/recipients?scope=household').then(result=>{householdMembers=result.recipients;guestSupported=!!result.guestSupported;})
   .catch(reason=>memberError=reason.message).finally(()=>loadingMembers=false);
 });
</script>

{#snippet composer()}<div class="access-compose"><AccessRoleSelect bind:value={permission} disabled={busy} allowManage={way==='household'} onChange={value=>permission=value}/>{#if way!=='household'}<SelectMenu label="Access duration" bind:value={hours} disabled={busy} options={[...durations,...(chosenGuest?[]:[untilRevoked])]}/>{/if}<label class="export-choice"><input type="checkbox" bind:checked={allowDownload} disabled={busy}/> {chosenGuest?'Allow downloads':'Allow downloads and copies'}</label></div>{/snippet}

{#snippet notice()}
 {#if accessUnavailable}
  <p class="error" role="alert">Access list unavailable. People you’ve shared with may still have access.</p>
  <button type="button" class="secondary" disabled={busy} onclick={load}>Retry access lookup</button>
 {/if}
 {#if linkError}<p role="alert" class="error">{linkError}</p>{/if}
 {#if !accessUnavailable&&!linkError}<p role="status">Checking access…</p>{/if}
{/snippet}
<AccessSheet {rows} {busy} {error} bind:way empty="Only you can open this folder so far."
 listNotice={accessUnavailable||linkError||loadingLinks||loadingAccess?notice:undefined}
 onWay={changeWay} onRole={(row,role)=>update(row,{permission:role})} onHours={(row,value)=>update(row,{hours:value})} onDownloads={(row,on)=>update(row,{allowDownload:on})} onAction={action} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body"><p>Pick people in your household and choose their access. Household access lasts until you remove it, as it does for albums. Downloads and copies are a separate setting.</p>{#if memberError}<p class="error" role="alert">{memberError}</p>{:else if loadingMembers}<p role="status">Loading household…</p>{:else if availableMembers.length}<HouseholdChips members={availableMembers} selected={selectedMembers} disabled={busy} onChange={ids=>{selectedMembers=ids;shared='';error='';}}/>{:else if !busy}<p>Everyone else in your household already has access, or there are no other members yet.</p>{/if}{#if targets.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet email()}<div class="access-panel-body"><p>{guestSupported?'Add an openBacky account by @username or email, or invite an email guest.':'Add an openBacky account by @username or email.'} People outside your household can view or contribute.</p>{#key pickerRevision}<RecipientPicker disabled={busy} unavailable={person=>(person.kind==='guest'?guests.some(guest=>guest.email===person.email):recipients.some(account=>account.recipient===person.id))?'Already has access. Edit it in the list above.':''} onSelection={next=>{person=next;shared='';error='';}}/>{/key}{#if targets.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet link()}<LinkPanel noun="folder" title={folder.name} disabled={busy||loadingLinks} bind:address={newLink} bind:shownId={linkId} {notify} create={async options=>{const result=await api('/shares','POST',{entryId:folder.id,...options});await loadLinks();return result;}}/>{/snippet}
 {#snippet guide()}<div class="role-guide"><strong>Access levels</strong><span><b>View</b> opens the folder. <b>Contribute</b> can add photos and remove their own uploads. {#if way==='household'}<b>Manage</b> can also invite viewers and contributors; only you appoint managers.{/if} Downloads and copies are separate.</span></div>{/snippet}
</AccessSheet>

{#snippet submit()}
 <button type="button" class="primary" disabled={busy||accessUnavailable} onclick={share}>{sharing?'Sharing…':chosenGuest?'Invite email guest':targets.length>1?'Share with '+targets.length+' members':'Share folder'}</button>
{/snippet}
{@render footer(targets.length?submit:undefined)}

<style>
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
</style>
