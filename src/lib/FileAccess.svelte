<script lang="ts">
 // Sharing one file on the shared share sheet. File shares are view only. Email guests
 // (hosted) use the folder invitation system, view only. Access inherited from shared
 // folders above is shown and changed on the folder. Calls and rules are unchanged from the tabbed dialog.
 import {UserPlus} from '@lucide/svelte';
 import {allPages,api} from './api';
 import {onMount} from 'svelte';
 import SelectMenu from './SelectMenu.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import LinkPanel from './LinkPanel.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,guestRows,inheritedRows,linkRows,recipientRows,untilRevoked,type AccessRow,type RowAction} from './access-rows';
 export let file:{id:string;name:string};
 export let notify:(message:string)=>void=()=>{};
 export let way:'household'|'external'|'link'='household';
 let recipients:any[]=[],guests:any[]=[],guestSupported=false,inherited:any[]=[],links:any[]=[],householdMembers:any[]=[],selectedMembers:string[]=[],candidates:any[]=[],pickerRevision=0,choice='',hours='168',allowDownload=true,busy=false,error='',newLink='',linkId='',shared='';
 $: rows=[...recipientRows(recipients,{viewOnly:true}),...guestRows(guests).map(row=>({...row,roles:[]})),...inheritedRows(inherited),...linkRows(links,{shownId:way==='link'?linkId:''})];
 $: chosenGuest=way==='external'&&candidates.find(item=>item.id===choice)?.kind==='guest';
 $: if(chosenGuest&&hours==='0')hours='168';
 $: availableMembers=householdMembers.filter(member=>!recipients.some(item=>item.recipient===member.id)&&!inherited.some(item=>item.recipient===member.id));
 async function load(){busy=true;error='';try{const [sent,publicLinks,members,access,direct,saved]=await Promise.all([allPages('/recipient-shares?direction=sent','shares'),allPages('/shares','shares'),api('/recipients?scope=household'),api('/files/'+file.id+'/inherited-access'),api('/files/'+file.id+'/access'),api('/recipients?scope=contacts')]);guests=direct.guests||[];guestSupported=!!saved.guestSupported;recipients=sent.filter((item:any)=>item.entry_id===file.id).map((item:any)=>({...item,...item.person,id:item.id,household:!!(item.person?.household??item.household)}));inherited=access.shares;selectedMembers=selectedMembers.filter(id=>!inherited.some((share:any)=>share.recipient===id));if(inherited.some((share:any)=>share.recipient===choice))choice='';householdMembers=members.recipients;links=publicLinks.filter((item:any)=>item.entry_id===file.id);}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function share(){const targets=way==='household'?availableMembers.filter(item=>selectedMembers.includes(item.id)):candidates.filter(item=>item.id===choice);if(!targets.length)return;busy=true;error='';shared='';try{for(const recipient of targets){if(recipient.kind==='guest'){await api('/files/'+file.id+'/guests','POST',{email:recipient.email,permission:'VIEW',allowDownload,hours:Number(hours)});continue;}await api('/recipient-shares','POST',{entryId:file.id,recipientId:recipient.id,permission:'VIEW',allowDownload,hours:way==='household'?0:Number(hours)});selectedMembers=selectedMembers.filter(id=>id!==recipient.id);}pickerRevision++;choice='';candidates=[];hours='168';allowDownload=true;await load();shared='Shared';notify(targets.length===1&&targets[0].kind==='guest'?'Invitation sent.':targets.length===1?'File shared with their openBacky account.':'File shared with '+targets.length+' household members.');}catch(reason){const message=(reason as Error).message;await load();error=message;}finally{busy=false;}}
 // Downloads and copies change without sending hours, so the expiry never renews by accident.
 async function updateRecipient(item:any,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:'VIEW',allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/recipient-shares/'+item.id,'PATCH',changes);await load();notify('File access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeRecipient(id:string){busy=true;error='';try{await api('/recipient-shares/'+id,'DELETE');await load();notify('File access revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function revokeLink(id:string){busy=true;error='';try{await api('/shares/'+id,'DELETE');if(id===linkId){newLink='';linkId='';}await load();notify('File link revoked.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function updateGuest(item:any,nextDownload=!!item.allow_download,nextHours?:string){busy=true;error='';try{const changes:any={permission:'VIEW',allowDownload:nextDownload};if(nextHours!==undefined)changes.hours=Number(nextHours);await api('/files/'+file.id+'/guests/'+item.id,'PATCH',changes);await load();notify('Guest access updated.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 async function guestAction(item:any,action:'resend'|'renew'|'remove'){busy=true;error='';try{if(action==='remove')await api('/files/'+file.id+'/guests/'+item.id,'DELETE');else await api('/files/'+file.id+'/guests/'+item.id+'/'+action,'POST',{});await load();notify(action==='remove'?'Guest access revoked.':action==='renew'?'Guest invitation renewed.':'Invitation email sent.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 function action(row:AccessRow,kind:RowAction){return guestAction(row.source,kind==='renew'?'renew':'resend');}
 async function revoke(row:AccessRow){if(row.kind==='link')await revokeLink(row.source.id);else if(row.kind==='guest')await guestAction(row.source,'remove');else await revokeRecipient(row.source.id);}
 onMount(()=>{void load();});
</script>

{#snippet composer()}<div class="access-compose">{#if way!=='household'}<SelectMenu label="Access duration" bind:value={hours} options={[...durations,...(chosenGuest?[]:[untilRevoked])]}/>{/if}<label class="export-choice"><input type="checkbox" bind:checked={allowDownload}/> {chosenGuest?'Allow downloads':'Allow downloads and copies'}</label><button type="button" class="primary" disabled={busy||(way==='household'?!selectedMembers.length:!choice)} onclick={share}><UserPlus size={17}/>{chosenGuest?'Invite email guest':way==='household'&&selectedMembers.length>1?'Share with '+selectedMembers.length+' members':'Share file'}</button></div>{/snippet}

<AccessSheet {rows} {busy} {error} bind:way empty="Only you can open this file so far." onWay={()=>{pickerRevision++;candidates=[];choice='';error='';shared='';}} onHours={(row,value)=>row.kind==='guest'?updateGuest(row.source,!!row.source.allow_download,value):updateRecipient(row.source,!!row.source.allow_download,value)} onDownloads={(row,on)=>row.kind==='guest'?updateGuest(row.source,on):updateRecipient(row.source,on)} onAction={action} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body"><p>Pick people in your household. They view the file, signed in, until you remove their access, as with albums.</p>{#if availableMembers.length}<HouseholdChips members={availableMembers} selected={selectedMembers} disabled={busy} onChange={ids=>{selectedMembers=ids;shared='';}}/>{:else if !busy}<p>Everyone in your household can already open this file, or there is no one else yet.</p>{/if}{#if selectedMembers.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet email()}<div class="access-panel-body"><p>{guestSupported?'Share with another openBacky account by @username or email, or invite an email guest. Everyone views it.':'Share with another openBacky account by @username or email. They view it signed in.'}</p>{#key pickerRevision}<RecipientPicker allowGuests={guestSupported} disabled={busy} unavailable={person=>person.kind==='guest'?(guests.some(guest=>guest.email===person.email)?'Already has access. Edit it in the list above.':''):inherited.some(share=>share.recipient===person.id)?'Already has access through a shared folder.':recipients.some(share=>share.recipient===person.id)?'Already has access. Edit it in the list above.':''} onSelection={person=>{candidates=person?[person]:[];choice=person?.id||'';shared='';}}/>{/key}{#if candidates.length}{@render composer()}{/if}{#if shared}<ShareCheck label={shared}/>{/if}</div>{/snippet}
 {#snippet link()}<LinkPanel noun="file" title={file.name} disabled={busy} bind:address={newLink} bind:shownId={linkId} {notify} create={async options=>{const result=await api('/shares','POST',{entryId:file.id,...options});await load();return result;}}/>{/snippet}
</AccessSheet>

<style>
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
</style>
