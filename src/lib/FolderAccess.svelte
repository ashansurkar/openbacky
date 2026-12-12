<script lang="ts">
 // Sharing a folder on the shared share sheet. Household accounts may manage;
 // people outside the household view or contribute, and hosted servers can invite
 // email guests. Calls and rules are unchanged; props stay {folder, notify}.
 import {UserPlus} from '@lucide/svelte';
 import {allPages,api} from './api';
 import {onMount} from 'svelte';
 import AccessRoleSelect from './AccessRoleSelect.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import SelectMenu from './SelectMenu.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import LinkPanel from './LinkPanel.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,guestRows,linkRows,recipientRows,untilRevoked,type AccessRow,type RowAction} from './access-rows';
 export let folder:{id:string;name:string};
 export let notify:(message:string)=>void=()=>{};
 export let way:'household'|'external'|'link'='household';
 let recipients:any[]=[],guests:any[]=[],links:any[]=[],householdMembers:any[]=[],selectedMembers:string[]=[],candidates:any[]=[],pickerRevision=0,choice='',permission='VIEW',hours='168',allowDownload=true,busy=false,error='',newLink='',linkId='',guestSupported=false,shared='';
 $: rows=[...recipientRows(recipients),...guestRows(guests),...linkRows(links,{shownId:way==='link'?linkId:''})];
 $: chosenGuest=way==='external'&&candidates.find(item=>item.id===choice)?.kind==='guest';
 $: if(chosenGuest&&hours==='0')hours='168';
 $: availableMembers=householdMembers.filter(member=>!recipients.some(item=>item.recipient===member.id));
 async function load(){busy=true;error='';try{const [access,publicLinks,members,saved]=await Promise.all([api('/folders/'+folder.id+'/access'),allPages('/shares','shares'),api('/recipients?scope=household'),api('/recipients?scope=contacts')]);recipients=access.recipients;guests=access.guests;householdMembers=members.recipients;guestSupported=!!saved.guestSupported;links=publicLinks.filter((item:any)=>item.entry_id===folder.id);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Manage is household only, so moving to People or Link drops it back to View.
 function changeWay(next:typeof way){candidates=[];pickerRevision++;choice='';error='';shared='';if(next!=='household'&&permission==='MANAGE')permission='VIEW';}
 async function share(){const targets=way==='household'?availableMembers.filter(item=>selectedMembers.includes(item.id)):candidates.filter(item=>item.id===choice);if(!targets.length)return;if(!['VIEW','CONTRIBUTE',...(way==='household'?['MANAGE']:[])].includes(permission)){error='Choose an access level for this sharing method.';return;}busy=true;error='';shared='';try{let invitedGuest=false;for(const item of targets){if(item.kind==='guest'){const result=await api('/folders/'+folder.id+'/guests','POST',{email:item.email,permission,allowDownload,hours:Number(hours)});invitedGuest=result.kind==='guest';}else await api('/recipient-shares','POST',{entryId:folder.id,recipientId:item.id,permission,allowDownload,hours:way==='household'?0:Number(hours)});selectedMembers=selectedMembers.filter(id=>id!==item.id);}choice='';pickerRevision++;permission='VIEW';candidates=[];hours='168';allowDownload=true;await load();shared=invitedGuest?'Invitation sent':'Shared';notify(invitedGuest?'Guest invitation sent.':targets.length===1?'Folder shared with their openBacky account.':'Folder shared with '+targets.length+' household members.');}catch(reason){const message=(reason as Error).message;await load();error=message;}finally{busy=false;}}
 async function updateRecipient(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/recipient-shares/'+item.id,'PATCH',changes);await load();notify('Folder access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeRecipient(id:string){busy=true;error='';try{await api('/recipient-shares/'+id,'DELETE');await load();notify('Folder access revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function updateGuest(item:any,nextPermission=item.permission,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:nextPermission,allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/folders/'+folder.id+'/guests/'+item.id,'PATCH',changes);await load();notify('Guest access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function guestAction(item:any,action:'resend'|'renew'|'remove'){busy=true;error='';try{if(action==='remove')await api('/folders/'+folder.id+'/guests/'+item.id,'DELETE');else await api('/folders/'+folder.id+'/guests/'+item.id+'/'+action,'POST',{});await load();notify(action==='remove'?'Guest access revoked.':action==='renew'?'Guest invitation renewed.':'Invitation email sent.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeLink(id:string){busy=true;error='';try{await api('/shares/'+id,'DELETE');if(id===linkId){newLink='';linkId='';}await load();notify('Folder link revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Role and downloads keep the expiry: only a duration change sends hours.
 function update(row:AccessRow,changes:{permission?:string;allowDownload?:boolean;hours?:string}){const item=row.source,next=changes.permission??item.permission,download=changes.allowDownload??!!item.allow_download;return row.kind==='guest'?updateGuest(item,next,download,changes.hours):updateRecipient(item,next,download,changes.hours);}
 function action(row:AccessRow,kind:RowAction){return guestAction(row.source,kind==='renew'?'renew':'resend');}
 function revoke(row:AccessRow){return row.kind==='link'?revokeLink(row.source.id):row.kind==='guest'?guestAction(row.source,'remove'):revokeRecipient(row.source.id);}
 onMount(()=>{void load();});
</script>

{#snippet composer()}<div class="access-compose"><AccessRoleSelect bind:value={permission} disabled={busy} allowManage={way==='household'} onChange={value=>permission=value}/>{#if way!=='household'}<SelectMenu label="Access duration" bind:value={hours} disabled={busy} options={[...durations,...(chosenGuest?[]:[untilRevoked])]}/>{/if}<label class="export-choice"><input type="checkbox" bind:checked={allowDownload} disabled={busy}/> {chosenGuest?'Allow downloads':'Allow downloads and copies'}</label><button type="button" class="primary" disabled={busy||(way==='household'?!selectedMembers.length:!choice)} onclick={share}><UserPlus size={17}/>{chosenGuest?'Invite email guest':way==='household'&&selectedMembers.length>1?'Share with '+selectedMembers.length+' members':'Share folder'}</button></div>{/snippet}

<AccessSheet {rows} {busy} {error} bind:way empty="Only you can open this folder so far." onWay={changeWay} onRole={(row,role)=>update(row,{permission:role})} onHours={(row,value)=>update(row,{hours:value})} onDownloads={(row,on)=>update(row,{allowDownload:on})} onAction={action} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body"><p>Pick people in your household and choose their access. Household access lasts until you remove it, as it does for albums. Downloads and copies are a separate setting.</p>{#if availableMembers.length}<HouseholdChips members={availableMembers} selected={selectedMembers} disabled={busy} onChange={ids=>{selectedMembers=ids;shared='';}}/>{:else if !busy}<p>Everyone else in your household already has access, or there are no other members yet.</p>{/if}{#if selectedMembers.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet email()}<div class="access-panel-body"><p>{guestSupported?'Add an openBacky account by @username or email, or invite an email guest.':'Add an openBacky account by @username or email.'} People outside your household can view or contribute.</p>{#key pickerRevision}<RecipientPicker disabled={busy} unavailable={person=>(person.kind==='guest'?guests.some(guest=>guest.email===person.email):recipients.some(account=>account.recipient===person.id))?'Already has access. Edit it in the list above.':''} onSelection={person=>{candidates=person?[person]:[];choice=person?.id||'';shared='';}}/>{/key}{#if candidates.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet link()}<LinkPanel noun="folder" title={folder.name} disabled={busy} bind:address={newLink} bind:shownId={linkId} {notify} create={async options=>{const result=await api('/shares','POST',{entryId:folder.id,...options});await load();return result;}}/>{/snippet}
 {#snippet guide()}<div class="role-guide"><strong>Access levels</strong><span><b>View</b> opens the folder. <b>Contribute</b> can add photos and remove their own uploads. {#if way==='household'}<b>Manage</b> can also invite viewers and contributors; only you appoint managers.{/if} Downloads and copies are separate.</span></div>{/snippet}
</AccessSheet>

<style>
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
</style>
