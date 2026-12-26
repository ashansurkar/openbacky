<script lang="ts">
 // Sharing an album (or hidden collection) on the shared share sheet. Household
 // grants last until removed and only the owner appoints managers; accounts outside
 // the household, email guests and links need the owner or an administrator
 // with album access. Calls and rules are unchanged from the old access dialog.
 import {onDestroy,onMount} from 'svelte';
 import {UserPlus} from '@lucide/svelte';
 import LinkPanel from './LinkPanel.svelte';
 import AlbumLinkPanel from './AlbumLinkPanel.svelte';
 import AddPhotosPanel from './AddPhotosPanel.svelte';
 import {api,date} from './api';
 import AccessRoleSelect from './AccessRoleSelect.svelte';
 import HouseholdChips from './HouseholdChips.svelte';
 import RecipientPicker from './RecipientPicker.svelte';
 import SelectMenu from './SelectMenu.svelte';
 import AccessSheet from './AccessSheet.svelte';
 import ShareCheck from './ShareCheck.svelte';
 import {durations,guestRows,householdGrantRows,inheritedRows,linkRows,recipientRows,untilRevoked,type AccessRow,type AccessSummary,type Role,type RowAction} from './access-rows';
 import type {RecipientCandidate} from './recipient-picker';

 type AlbumRole='VIEW'|'CONTRIBUTE'|'MANAGE';
 export let album:{id:string;title:string;hidden?:number|boolean;archived?:number|boolean};
 export let canManage=false;
 export let canDelete=false;
 export let hosted=false;
 export let way:'household'|'external'|'link'='household';
 export let notify:(message:string)=>void=()=>{};
 export let onChanged:(summary:AccessSummary)=>void=()=>{};

 let seriesPeople:any[]=[],grants:any[]=[],members:any[]=[],guests:any[]=[],recipients:any[]=[],links:any[]=[],canManageExternal=false,busy=false,error='',loaded=false;
 let invitees:string[]=[],inviteRole:AlbumRole='VIEW',inviteAllowDownload=true;
 let externalCandidates:RecipientCandidate[]=[],externalChoice='',externalHours='168',externalRole:AlbumRole='VIEW',externalAllowDownload=false,pickerRevision=0;
 let linkAddress='',linkShownId='',shared='';
 // Who can use a link: people with access (the album link), anyone to view, or anyone to add photos.
 let linkKind:'members'|'view'|'add'='members';
 $: addPhotos=canDelete&&!album.hidden&&(hosted||!album.archived);
 let guestExpiryTimer:ReturnType<typeof setTimeout>|undefined,quickLinkTimer:ReturnType<typeof setInterval>|undefined,quickLinkNow=Date.now(),disposed=false;
 $: selectedExternal=externalCandidates.find(candidate=>candidate.key===externalChoice);
 $: if(selectedExternal?.kind==='guest'&&externalHours==='0')externalHours='168';
 $: availableMembers=members.filter(member=>!grants.some(grant=>grant.user_id===member.id));
 $: activeLinks=links.filter(link=>link.status==='active'&&(!link.expires||link.expires>quickLinkNow));
 $: rows=[
  ...householdGrantRows(grants,{canManage,canDelete}),
  ...recipientRows(recipients,{editable:canManageExternal}),
    ...inheritedRows(seriesPeople).map(row=>({...row,detail:'Via album series',note:'The series owner controls this access.'})),
  ...guestRows(guests,{copyInvitation:true,editable:canManageExternal}),
  ...linkRows(links,{replaceable:true,copyEndpoint:link=>'/albums/'+album.id+'/links/'+link.id+'/copy',shownId:way==='link'?linkShownId:'',now:quickLinkNow}).map(row=>({...row,expiry:row.source.status==='active'?(row.source.expires?quickLinkExpiry(row.source,quickLinkNow):'Until revoked'):'Expired '+date(row.source.expires),...(canManageExternal?{}:{actions:[],revoke:'',copyLink:false})})),
 ] as AccessRow[];
 $: noun=album.hidden?'collection':'album';

 function quickLinkExpiry(link:any,now:number){const remaining=Math.max(0,link.expires-now),seconds=Math.ceil(remaining/1000),days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60);if(!remaining)return'Expired';if(days)return`Expires in ${days}d ${hours}h`;if(hours)return`Expires in ${hours}h ${minutes}m`;if(minutes)return`Expires in ${minutes}m ${seconds%60}s`;return`Expires in ${seconds}s`;}
 function scheduleExpiry(){clearTimeout(guestExpiryTimer);clearInterval(quickLinkTimer);quickLinkNow=Date.now();if(links.some(link=>link.status==='active'&&link.expires>quickLinkNow))quickLinkTimer=setInterval(()=>quickLinkNow=Date.now(),1000);const next=Math.min(...guests.filter(guest=>guest.status==='active'&&guest.access_expires>Date.now()).map(guest=>guest.access_expires),...links.filter(link=>link.status==='active'&&link.expires>Date.now()).map(link=>link.expires));if(Number.isFinite(next))guestExpiryTimer=setTimeout(()=>{next>Date.now()?scheduleExpiry():void loadAccess();},Math.min(Math.max(0,next-Date.now()+1),2_147_000_000));}
 async function loadAccess(){const id=album.id,result=await api('/albums/'+id+'/grants');if(disposed||id!==album.id)return;seriesPeople=result.seriesPeople||[];grants=result.grants;members=result.members;guests=result.guests||[];recipients=result.recipients||[];links=result.links||[];canManageExternal=!!result.canManageExternal;loaded=true;scheduleExpiry();
  onChanged({household:grants.map(grant=>({id:grant.user_id,display_name:grant.display_name,username:grant.username,avatar_version:grant.avatar_version||0})),accounts:recipients.filter(recipient=>recipient.status==='active').map(recipient=>({id:recipient.recipient,display_name:recipient.display_name,username:recipient.username,avatar_version:recipient.avatar_version||0})),householdCount:grants.length,accountCount:recipients.filter(recipient=>recipient.status==='active').length,emailCount:guests.filter(guest=>guest.status!=='expired').length,linkCount:links.filter(link=>link.status==='active').length});}
 async function run(task:()=>Promise<void>){busy=true;error='';try{await task();}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 const saveAccess=(userId:string,permission:AlbumRole|null,allowDownload?:boolean)=>run(async()=>{await api('/albums/'+album.id+'/grants','PUT',{userId,permission,...(allowDownload===undefined?{}:{allowDownload})});await loadAccess();notify(permission?'Album access updated.':'Album access removed.');invitees=invitees.filter(id=>id!==userId);});
 async function invite(){if(!invitees.length)return;const targets=members.filter(member=>invitees.includes(member.id));busy=true;error='';shared='';try{for(const member of targets){await api('/albums/'+album.id+'/grants','PUT',{userId:member.id,permission:inviteRole,allowDownload:inviteAllowDownload});invitees=invitees.filter(id=>id!==member.id);}await loadAccess();shared='Shared';notify(targets.length===1?'Album access updated.':'Album shared with '+targets.length+' household members.');}catch(reason){const message=(reason as Error).message;await loadAccess().catch(()=>{});error=message;}finally{busy=false;}}
 function externalHasAccess(candidate:RecipientCandidate){return candidate.kind==='account'?recipients.some(person=>person.recipient===candidate.id):guests.some(guest=>guest.email===candidate.email);}
 const shareExternal=()=>run(async()=>{const choice=selectedExternal;if(!choice||externalHasAccess(choice))return;shared='';if(choice.kind==='account')await api('/recipient-shares','POST',{albumId:album.id,recipientId:choice.id,permission:externalRole,allowDownload:externalAllowDownload,hours:Number(externalHours)});else await api('/albums/'+album.id+'/guests','POST',{email:choice.email,permission:externalRole,allowDownload:externalAllowDownload,hours:Number(externalHours)});externalCandidates=[];externalChoice='';await loadAccess();pickerRevision++;shared=choice.kind==='account'?'Shared':'Invitation sent';notify(choice.kind==='account'?'Album shared with their openBacky account.':'Guest invitation sent.');});
 // Role and downloads keep the expiry: only a duration change sends hours.
 const updateRecipient=(recipient:any,allowDownload=!!recipient.allow_download,hours?:string,permission=recipient.permission)=>run(async()=>{await api('/recipient-shares/'+recipient.id,'PATCH',{permission,allowDownload,...(hours===undefined?{}:{hours:Number(hours)})});await loadAccess();notify('External access updated.');});
 const removeRecipient=(id:string)=>run(async()=>{await api('/recipient-shares/'+id,'DELETE');await loadAccess();notify('External access revoked.');});
 const updateGuest=(guest:any,allowDownload=!!guest.allow_download,hours?:string,permission=guest.permission)=>run(async()=>{await api('/albums/'+album.id+'/guests/'+guest.id,'PATCH',{permission,allowDownload,...(hours===undefined?{}:{hours:Number(hours)})});await loadAccess();notify('Guest access updated.');});
 const resendGuest=(id:string)=>run(async()=>{await api('/albums/'+album.id+'/guests/'+id+'/resend','POST',{});await loadAccess();notify('A fresh guest invitation was sent.');});
 const renewGuest=(id:string)=>run(async()=>{const result=await api('/albums/'+album.id+'/guests/'+id+'/renew','POST',{});await copyPath(result.path);await loadAccess();notify('Guest access renewed and invitation link copied.');});
 const removeGuest=(id:string)=>run(async()=>{await api('/albums/'+album.id+'/guests/'+id,'DELETE');await loadAccess();notify('Guest access revoked.');});
 async function copyPath(path:string){await navigator.clipboard.writeText(location.origin+path);}
 async function copyGuest(guest:any){try{await copyPath('/guest/'+guest.id);notify('Invitation link copied.');}catch{error='The invitation link could not be copied.';}}
 // A clipboard failure keeps the created address on screen to copy by hand; it never creates or rotates another.
 // Replace issues a new address for the link; the previous address stops working.
 async function replaceLink(link:any){busy=true;error='';try{const result=await api('/albums/'+album.id+'/links/'+link.id+'/replace','POST',{});linkAddress=location.origin+result.path;linkShownId=link.id;way='link';linkKind='view';await loadAccess();let copied=false;try{await navigator.clipboard.writeText(linkAddress);copied=true;}catch{}notify(copied?'Replacement link copied. The previous address no longer works.':'Link replaced. Copy the new address in this dialog; the previous address no longer works.');}catch(reason){error=(reason as Error).message;}finally{busy=false;}}
 // Opens the phone's share sheet (WhatsApp and the rest) with the ready link; never creates or rotates another.
 const removeQuickLink=(id:string)=>run(async()=>{await api('/albums/'+album.id+'/links/'+id,'DELETE');if(id===linkShownId){linkAddress='';linkShownId='';}await loadAccess();notify('Link revoked.');});

 async function role(row:AccessRow,value:Role){if(row.kind==='household'&&row.key.startsWith('grant:'))return saveAccess(row.source.user_id,value);if(row.kind==='guest')return updateGuest(row.source,!!row.source.allow_download,undefined,value as 'VIEW'|'CONTRIBUTE');return updateRecipient(row.source,!!row.source.allow_download,undefined,value);}
 async function hours(row:AccessRow,value:string){return row.kind==='guest'?updateGuest(row.source,!!row.source.allow_download,value):updateRecipient(row.source,!!row.source.allow_download,value);}
 async function downloads(row:AccessRow,on:boolean){if(row.key.startsWith('grant:'))return saveAccess(row.source.user_id,row.source.permission,on);return row.kind==='guest'?updateGuest(row.source,on):updateRecipient(row.source,on);}
 async function action(row:AccessRow,kind:RowAction){if(kind==='replace')return replaceLink(row.source);if(kind==='copy')return copyGuest(row.source);if(kind==='renew')return renewGuest(row.source.id);return resendGuest(row.source.id);}
 async function revoke(row:AccessRow){if(row.key.startsWith('grant:'))return saveAccess(row.source.user_id,null);if(row.kind==='link')return removeQuickLink(row.source.id);if(row.kind==='guest')return removeGuest(row.source.id);return removeRecipient(row.source.id);}
 onMount(()=>{void run(loadAccess);});
 onDestroy(()=>{disposed=true;clearTimeout(guestExpiryTimer);clearInterval(quickLinkTimer);});
</script>

<AccessSheet {rows} {busy} {error} bind:way empty={loaded?'Only you can see this '+noun+' so far.':'Loading who has access…'} onWay={()=>{error='';shared='';}} onRole={role} onHours={hours} onDownloads={downloads} onAction={action} onRevoke={revoke}>
 {#snippet household()}<div class="access-panel-body">
  {#if canManage}<p>Pick people in your household. Household access lasts until you remove it. Downloads and copies are a separate setting.</p>
   {#if availableMembers.length}<HouseholdChips members={availableMembers} selected={invitees} disabled={busy} onChange={ids=>{invitees=ids;shared='';}}/>{:else if loaded&&!busy}<p>Everyone in your household already has access, or there is no one else yet.</p>{/if}
   {#if invitees.length}<div class="access-compose"><AccessRoleSelect label="Access" value={inviteRole} allowManage={canDelete} onChange={value=>inviteRole=value as AlbumRole}/><label class="export-choice"><input type="checkbox" bind:checked={inviteAllowDownload}/> Allow downloads and copies</label><button type="button" class="primary" disabled={busy||!invitees.length} onclick={invite}><UserPlus size={17}/>{invitees.length>1?'Share with '+invitees.length+' members':album.hidden?'Share':'Share album'}</button></div>{/if}
  {:else}<p>Your account administrator role lets you manage external sharing. The {noun} owner controls household access.</p>{/if}
  {#if shared&&way==='household'}<ShareCheck label={shared}/>{/if}
 </div>{/snippet}
 {#snippet email()}<div class="access-panel-body">
  {#if canManageExternal}<p>{hosted?'Add an openBacky account by @username or email, or invite an email guest.':'Add an openBacky account by @username or email.'} Contributors upload using your storage allowance.</p>
   {#key pickerRevision}<RecipientPicker bind:value={externalChoice} disabled={busy} unavailable={person=>externalHasAccess(person)?'Already has access. Edit it in the list above.':''} onSelection={person=>{externalCandidates=person?[person]:[];shared='';}}/>{/key}
   {#if selectedExternal}<div class="access-compose"><AccessRoleSelect label="Access" value={externalRole} onChange={value=>externalRole=value as AlbumRole}/><SelectMenu label="Access duration" bind:value={externalHours} options={[...durations,...(selectedExternal?.kind==='account'?[untilRevoked]:[])]}/><label class="export-choice"><input type="checkbox" bind:checked={externalAllowDownload}/> {selectedExternal?.kind==='guest'?'Allow downloads':'Allow downloads and copies'}</label><button type="button" class="primary" disabled={busy||!externalChoice} onclick={shareExternal}><UserPlus size={17}/>{selectedExternal?.kind==='guest'?'Invite email guest':album.hidden?'Share':'Share album'}</button></div>{/if}
   {#if shared&&way==='external'}<ShareCheck label={shared}/>{/if}
  {:else}<p>The {noun} owner or an account administrator with {noun} access can share with people outside your household.</p>{/if}
 </div>{/snippet}
 {#snippet link()}{#if canManageExternal}
  <fieldset class="link-kinds"><legend>Who can use the link</legend><div class="link-kind-options">
   <label class:chosen={linkKind==='members'}><input type="radio" name="link-kind" value="members" bind:group={linkKind}/><span><strong>People with access</strong><small>One link for a group chat. Others can ask.</small></span></label>
   <label class:chosen={linkKind==='view'}><input type="radio" name="link-kind" value="view" bind:group={linkKind}/><span><strong>Anyone can view</strong><small>No account needed.</small></span></label>
   {#if addPhotos}<label class:chosen={linkKind==='add'}><input type="radio" name="link-kind" value="add" bind:group={linkKind}/><span><strong>Anyone can add photos</strong><small>Guests upload without an account.</small></span></label>{/if}
  </div></fieldset>
  {#if linkKind==='members'}<AlbumLinkPanel album={{id:album.id,title:album.title}} {noun} {notify} onChanged={loadAccess}/>
  {:else if linkKind==='add'&&addPhotos}<AddPhotosPanel {hosted} album={{id:album.id,title:album.title}} {notify}/>
  {:else}<LinkPanel {noun} title={album.title} disabled={busy} active={activeLinks}
    update={async (id,settings)=>{await api('/albums/'+album.id+'/links/'+id,'PATCH',settings);await loadAccess();}}
    resolve={async id=>(await api('/albums/'+album.id+'/links/'+id+'/copy','POST',{})).path}
    bind:address={linkAddress} bind:shownId={linkShownId} {notify} create={async options=>{const result=await api('/albums/'+album.id+'/links','POST',options);await loadAccess();return result;}}/>{/if}
  {:else}<div class="access-panel-body"><p>The {noun} owner or an account administrator with {noun} access can create or revoke links.</p></div>{/if}{/snippet}
 {#snippet guide()}<div class="role-guide"><strong>Access levels</strong><span><b>View</b> opens the {noun}. <b>Contribute</b> can add photos and remove their own. {#if way==='household'}<b>Manage</b> organises it and household access.{/if} Downloads and copies are separate.</span></div>{/snippet}
</AccessSheet>

<style>
 .link-kinds{border:0;padding:0;margin:0 0 4px;min-width:0}.link-kinds legend{font-weight:650;margin-bottom:8px;padding:0}
 .link-kind-options{display:grid;gap:6px}.link-kind-options label{display:flex;gap:12px;align-items:center;padding:10px 12px;min-height:56px;border:1px solid var(--line);border-radius:16px;cursor:pointer}.link-kind-options label.chosen{border-color:var(--accent);background:var(--tint)}
 .link-kind-options input{width:20px;height:20px;min-height:20px;margin:0;flex:none;accent-color:var(--accent)}.link-kind-options span{display:grid;gap:2px;min-width:0}.link-kind-options small{color:var(--muted);font-size:.8125rem}
 .export-choice{display:flex!important;align-items:center;gap:10px;min-height:44px;margin:0!important;font-size:.875rem}.export-choice input{width:20px;height:20px;min-height:20px;margin:0;accent-color:var(--accent)}
</style>
