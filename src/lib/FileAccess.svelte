<script lang="ts">
 // Sharing one file on the shared share sheet. File shares are view only, have no
 // email guests, and show access inherited from shared folders above, which is
 // changed on the folder. Calls and rules are unchanged from the tabbed dialog.
 import {Check,Copy,UserPlus} from '@lucide/svelte';
 import {allPages,api} from './api';
 import {onMount} from 'svelte';
 import SelectMenu from './SelectMenu.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,inheritedRows,linkRows,recipientRows,untilRevoked,type AccessRow} from './access-rows';
 export let file:{id:string;name:string};
 export let notify:(message:string)=>void=()=>{};
 export let way:'household'|'external'|'link'='household';
 let recipients:any[]=[],inherited:any[]=[],links:any[]=[],householdMembers:any[]=[],selectedMembers:string[]=[],candidates:any[]=[],pickerRevision=0,choice='',hours='168',allowDownload=true,busy=false,error='',linkHours='168',linkAllowDownload=true,password='',newLink='',linkId='',copied=false,shared='';
 $: rows=[...recipientRows(recipients,{viewOnly:true}),...inheritedRows(inherited),...linkRows(links)];
 $: availableMembers=householdMembers.filter(member=>!recipients.some(item=>item.recipient===member.id)&&!inherited.some(item=>item.recipient===member.id));
 async function load(){busy=true;error='';try{const [sent,publicLinks,members,access]=await Promise.all([allPages('/recipient-shares?direction=sent','shares'),allPages('/shares','shares'),api('/recipients?scope=household'),api('/files/'+file.id+'/inherited-access')]);recipients=sent.filter((item:any)=>item.entry_id===file.id).map((item:any)=>({...item,...item.person,id:item.id,household:!!(item.person?.household??item.household)}));inherited=access.shares;selectedMembers=selectedMembers.filter(id=>!inherited.some((share:any)=>share.recipient===id));if(inherited.some((share:any)=>share.recipient===choice))choice='';householdMembers=members.recipients;links=publicLinks.filter((item:any)=>item.entry_id===file.id);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function share(){const targets=way==='household'?availableMembers.filter(item=>selectedMembers.includes(item.id)):candidates.filter(item=>item.id===choice);if(!targets.length)return;busy=true;error='';shared='';try{for(const recipient of targets){await api('/recipient-shares','POST',{entryId:file.id,recipientId:recipient.id,permission:'VIEW',allowDownload,hours:Number(hours)});selectedMembers=selectedMembers.filter(id=>id!==recipient.id);}pickerRevision++;choice='';candidates=[];hours='168';allowDownload=true;await load();shared='Shared';notify(targets.length===1?'File shared with their openBacky account.':'File shared with '+targets.length+' household members.');}catch(reason){const message=(reason as Error).message;await load();error=message;}finally{busy=false;}}
 // Downloads and copies change without sending hours, so the expiry never renews by accident.
 async function updateRecipient(item:any,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:'VIEW',allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/recipient-shares/'+item.id,'PATCH',changes);await load();notify('File access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeRecipient(id:string){busy=true;error='';try{await api('/recipient-shares/'+id,'DELETE');await load();notify('File access revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function createLink(){busy=true;error='';try{const result=await api('/shares','POST',{entryId:file.id,hours:Number(linkHours),password,allowDownload:linkAllowDownload});newLink=location.origin+result.path;linkId=result.id;copied=false;password='';await load();notify('File link created.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function copyLink(){try{await navigator.clipboard.writeText(newLink);copied=true;notify('Link copied.');}catch{error='Select and copy the link manually.';}}
 async function revokeLink(id:string){busy=true;error='';try{await api('/shares/'+id,'DELETE');if(id===linkId){newLink='';linkId='';copied=false;}await load();notify('File link revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revoke(row:AccessRow){if(row.kind==='link')await revokeLink(row.source.id);else await revokeRecipient(row.source.id);}
 onMount(()=>{void load();});
</script>

{#snippet composer()}<div class="access-compose"><SelectMenu label="Access duration" bind:value={hours} options={[...durations,untilRevoked]}/><label class="export-choice"><input type="checkbox" bind:checked={allowDownload}/> Allow downloads and copies</label><button type="button" class="primary" disabled={busy||(way==='household'?!selectedMembers.length:!choice)} onclick={share}><UserPlus size={17}/>{way==='household'&&selectedMembers.length>1?'Share with '+selectedMembers.length+' members':'Share file'}</button></div>{/snippet}

<AccessSheet {rows} {busy} {error} bind:way empty="Only you can open this file so far." onWay={()=>{pickerRevision++;candidates=[];choice='';error='';shared='';}} onHours={(row,value)=>updateRecipient(row.source,!!row.source.allow_download,value)} onDownloads={(row,on)=>updateRecipient(row.source,on)} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body"><p>Pick people in your household. Only they can open the file, signed in, and only to view it.</p>{#if availableMembers.length}<HouseholdChips members={availableMembers} selected={selectedMembers} disabled={busy} onChange={ids=>{selectedMembers=ids;shared='';}}/>{:else if !busy}<p>Everyone in your household can already open this file, or there is no one else yet.</p>{/if}{#if selectedMembers.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet email()}<div class="access-panel-body"><p>Share with another openBacky account by @username or email. They view it signed in.</p>{#key pickerRevision}<RecipientPicker allowGuests={false} disabled={busy} unavailable={person=>inherited.some(share=>share.recipient===person.id)?'Already has access through a shared folder.':recipients.some(share=>share.recipient===person.id)?'Already has access. Edit it in the list above.':''} onSelection={person=>{candidates=person?[person]:[];choice=person?.id||'';shared='';}}/>{/key}{#if candidates.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet link()}<div class="access-panel-body"><p>Anyone with the link can view this file until it expires. Use a short expiry or a password when it is for one person.</p>
  <div class="access-compose"><SelectMenu label="Link expires in" bind:value={linkHours} options={[...durations,untilRevoked]}/><label>Password (optional)<input type="password" bind:value={password} maxlength="1024" autocomplete="new-password"/></label><label class="export-choice"><input type="checkbox" bind:checked={linkAllowDownload}/> Allow downloads</label><button type="button" class="primary" disabled={busy} onclick={createLink}>Create link</button></div>
  {#if newLink}<div class="new-link"><label>Your new share link<input value={newLink} readonly onclick={event=>event.currentTarget.select()}/></label><p>Save this address now. For privacy, it can’t be shown again.</p>{#if copied}<ShareCheck label="Link copied"/>{/if}<button type="button" class="secondary" onclick={copyLink}>{#if copied}<Check size={16}/>Copied{:else}<Copy size={16}/>Copy link{/if}</button></div>{/if}
 </div>{/snippet}
</AccessSheet>

<style>
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
 .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link p{margin:0;color:var(--muted);font-size:.8125rem}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}.new-link button{justify-self:start}
</style>
