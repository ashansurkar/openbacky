<script lang="ts">
 // Sharing a folder on the shared share sheet. Household accounts may manage;
 // people outside the household view or contribute, and hosted servers can invite
 // email guests. Calls and rules are unchanged; props stay {folder, notify}.
 import {Check,Copy,UserPlus} from '@lucide/svelte';
 import {allPages,api} from './api';
 import {onMount} from 'svelte';
 import AccessRoleSelect from './AccessRoleSelect.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import SelectMenu from './SelectMenu.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,guestRows,linkRows,recipientRows,untilRevoked,type AccessRow,type RowAction} from './access-rows';
 export let folder:{id:string;name:string};
 export let notify:(message:string)=>void=()=>{};
 export let way:'household'|'external'|'link'='household';
 let recipients:any[]=[],guests:any[]=[],links:any[]=[],householdMembers:any[]=[],selectedMembers:string[]=[],candidates:any[]=[],pickerRevision=0,choice='',permission='VIEW',hours='168',allowDownload=true,busy=false,error='',linkHours='168',linkAllowDownload=true,password='',newLink='',linkId='',copied=false,guestSupported=false,shared='';
 $: rows=[...recipientRows(recipients),...guestRows(guests),...linkRows(links)];
 $: chosenGuest=way==='external'&&candidates.find(item=>item.id===choice)?.kind==='guest';
 $: if(chosenGuest&&hours==='0')hours='168';
 $: availableMembers=householdMembers.filter(member=>!recipients.some(item=>item.recipient===member.id));
 async function load(){busy=true;error='';try{const [access,publicLinks,members,saved]=await Promise.all([api('/folders/'+folder.id+'/access'),allPages('/shares','shares'),api('/recipients?scope=household'),api('/recipients?scope=contacts')]);recipients=access.recipients;guests=access.guests;householdMembers=members.recipients;guestSupported=!!saved.guestSupported;links=publicLinks.filter((item:any)=>item.entry_id===folder.id);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Manage is household only, so moving to People or Link drops it back to View.
 function changeWay(next:typeof way){candidates=[];pickerRevision++;choice='';error='';shared='';if(next!=='household'&&permission==='MANAGE')permission='VIEW';}
 async function share(){const targets=way==='household'?availableMembers.filter(item=>selectedMembers.includes(item.id)):candidates.filter(item=>item.id===choice);if(!targets.length)return;if(!['VIEW','CONTRIBUTE',...(way==='household'?['MANAGE']:[])].includes(permission)){error='Choose an access level for this sharing method.';return;}busy=true;error='';shared='';try{let invitedGuest=false;for(const item of targets){if(item.kind==='guest'){const result=await api('/folders/'+folder.id+'/guests','POST',{email:item.email,permission,allowDownload,hours:Number(hours)});invitedGuest=result.kind==='guest';}else await api('/recipient-shares','POST',{entryId:folder.id,recipientId:item.id,permission,allowDownload,hours:Number(hours)});selectedMembers=selectedMembers.filter(id=>id!==item.id);}choice='';pickerRevision++;permission='VIEW';candidates=[];hours='168';allowDownload=true;await load();shared=invitedGuest?'Invitation sent':'Shared';notify(invitedGuest?'Guest invitation sent.':targets.length===1?'Folder shared with their openBacky account.':'Folder shared with '+targets.length+' household members.');}catch(reason){const message=(reason as Error).message;await load();error=message;}finally{busy=false;}}
 async function updateRecipient(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/recipient-shares/'+item.id,'PATCH',changes);await load();notify('Folder access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeRecipient(id:string){busy=true;error='';try{await api('/recipient-shares/'+id,'DELETE');await load();notify('Folder access revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function updateGuest(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/folders/'+folder.id+'/guests/'+item.id,'PATCH',changes);await load();notify('Guest access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function guestAction(item:any,action:'resend'|'renew'|'remove'){busy=true;error='';try{if(action==='remove')await api('/folders/'+folder.id+'/guests/'+item.id,'DELETE');else await api('/folders/'+folder.id+'/guests/'+item.id+'/'+action,'POST',{});await load();notify(action==='remove'?'Guest access revoked.':action==='renew'?'Guest invitation renewed.':'Invitation email sent.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function createLink(){busy=true;error='';try{const result=await api('/shares','POST',{entryId:folder.id,hours:Number(linkHours),password,allowDownload:linkAllowDownload});newLink=location.origin+result.path;linkId=result.id;copied=false;password='';await load();notify('Folder link created.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function copyLink(){try{await navigator.clipboard.writeText(newLink);copied=true;notify('Link copied.');}catch{error='Select and copy the link manually.';}}
 async function revokeLink(id:string){busy=true;error='';try{await api('/shares/'+id,'DELETE');if(id===linkId){newLink='';linkId='';copied=false;}await load();notify('Folder link revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Role and downloads keep the expiry: only a duration change sends hours.
 function update(row:AccessRow,changes:{permission?:string;allowDownload?:boolean;hours?:string}){const item=row.source,next=changes.permission??item.permission,download=changes.allowDownload??!!item.allow_download;return row.kind==='guest'?updateGuest(item,next,download,changes.hours):updateRecipient(item,next,download,changes.hours);}
 function action(row:AccessRow,kind:RowAction){return guestAction(row.source,kind==='renew'?'renew':'resend');}
 function revoke(row:AccessRow){return row.kind==='link'?revokeLink(row.source.id):row.kind==='guest'?guestAction(row.source,'remove'):revokeRecipient(row.source.id);}
 onMount(()=>{void load();});
</script>

{#snippet composer()}<div class="access-compose"><AccessRoleSelect bind:value={permission} disabled={busy} allowManage={way==='household'} onChange={value=>permission=value}/><SelectMenu label="Access duration" bind:value={hours} disabled={busy} options={[...durations,...(chosenGuest?[]:[untilRevoked])]}/><label class="export-choice"><input type="checkbox" bind:checked={allowDownload} disabled={busy}/> {chosenGuest?'Allow downloads':'Allow downloads and copies'}</label><button type="button" class="primary" disabled={busy||(way==='household'?!selectedMembers.length:!choice)} onclick={share}><UserPlus size={17}/>{chosenGuest?'Invite email guest':way==='household'&&selectedMembers.length>1?'Share with '+selectedMembers.length+' members':'Share folder'}</button></div>{/snippet}

<AccessSheet {rows} {busy} {error} bind:way empty="Only you can open this folder so far." onWay={changeWay} onRole={(row,role)=>update(row,{permission:role})} onHours={(row,value)=>update(row,{hours:value})} onDownloads={(row,on)=>update(row,{allowDownload:on})} onAction={action} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body"><p>Pick people in your household, then choose their access and how long it lasts. Downloads and copies are a separate setting.</p>{#if availableMembers.length}<HouseholdChips members={availableMembers} selected={selectedMembers} disabled={busy} onChange={ids=>{selectedMembers=ids;shared='';}}/>{:else if !busy}<p>Everyone else in your household already has access, or there are no other members yet.</p>{/if}{#if selectedMembers.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet email()}<div class="access-panel-body"><p>{guestSupported?'Add an openBacky account by @username or email, or invite an email guest.':'Add an openBacky account by @username or email.'} People outside your household can view or contribute.</p>{#key pickerRevision}<RecipientPicker disabled={busy} unavailable={person=>(person.kind==='guest'?guests.some(guest=>guest.email===person.email):recipients.some(account=>account.recipient===person.id))?'Already has access. Edit it in the list above.':''} onSelection={person=>{candidates=person?[person]:[];choice=person?.id||'';shared='';}}/>{/key}{#if candidates.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet link()}<div class="access-panel-body"><p>Anyone with the link can view the folder until it expires. Each link has its own expiry, password and download setting.</p>
  <div class="access-compose"><SelectMenu label="Link expires in" bind:value={linkHours} options={[...durations,untilRevoked]}/><label>Password (optional)<input type="password" bind:value={password} maxlength="1024" autocomplete="new-password"/></label><label class="export-choice"><input type="checkbox" bind:checked={linkAllowDownload}/> Allow downloads</label><button type="button" class="primary" disabled={busy} onclick={createLink}>Create link</button></div>
  {#if newLink}<div class="new-link"><label>Your new share link<input value={newLink} readonly onclick={event=>event.currentTarget.select()}/></label><p>Save this address now. For privacy, it can’t be shown again.</p>{#if copied}<ShareCheck label="Link copied"/>{/if}<button type="button" class="secondary" onclick={copyLink}>{#if copied}<Check size={16}/>Copied{:else}<Copy size={16}/>Copy link{/if}</button></div>{/if}
 </div>{/snippet}
 {#snippet guide()}<div class="role-guide"><strong>Access levels</strong><span><b>View</b> opens the folder. <b>Contribute</b> can add photos and remove their own uploads. {#if way==='household'}<b>Manage</b> can also invite viewers and contributors; only you appoint managers.{/if} Downloads and copies are separate.</span></div>{/snippet}
</AccessSheet>

<style>
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
 .new-link{display:grid;gap:10px;padding:14px;border-radius:20px;background:var(--bg)}.new-link label{margin:0}.new-link p{margin:0;color:var(--muted);font-size:.8125rem}.new-link input{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}.new-link button{justify-self:start}
</style>
