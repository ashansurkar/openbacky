<script lang="ts">
  // Photos on the Android app, step 2: the actions on phone tiles (rules in phone-actions.ts).
  // Back up uses Backup's upload path. Every phone delete runs through trashPhone below, which opens
  // Android's own confirmation; nothing here deletes in openBacky. "From openBacky" and the openBacky
  // half of "Everywhere" go back to the page's Photos delete (permissions, impact, Trash).
  import {ChevronDown,CloudUpload,FolderOpen,Smartphone,Trash2,TriangleAlert} from '@lucide/svelte';
  import Sheet from './shell/Sheet.svelte';
  import AppDialog from './AppDialog.svelte';
  import DestinationTree,{type DestinationFolder,type DestinationLocation} from './DestinationTree.svelte';
  import {NativeSync,nativeCaughtMessage} from './native-sync';
  import {ownApi,ownsDevice,selectionOf,verifyDeviceMedia} from './device-library';
  import {destinationValue} from './device-backup-setup';
  import {backUpPhoneItems,confirmPhoneCopies,copyEntry,deleteHeading,onlyCopyWarning,openBackyId,phoneItem,planPhoneActions,slotKind,trashPhoneItems,type DeleteChoice,type EverywhereTarget} from './phone-actions';
  import type {Entry} from './api';
  import type {TimelineSlot} from './phone-timeline';
  import type {DeviceMedia,SyncDestination} from './native-sync-contract';

  export type OpenBackyDelete={scope:'openbacky'|'everywhere';entries:Entry[];phone:DeviceMedia[];targets:EverywhereTarget[]};
  let {userId,deviceTrash,retentionDays=null,busy=$bindable(false),toast,onChanged,onOpenBackyDelete}:{
    userId:string;deviceTrash:boolean;retentionDays?:number|null;busy?:boolean;toast:(text:string)=>void;
    /** After an action: the page re-reads the feed and the phone, forgetting these openBacky ids. */
    onChanged:(forget:string[])=>void|Promise<void>;
    onOpenBackyDelete:(request:OpenBackyDelete)=>void;
  }=$props();

  const deps={
    list:(query:Parameters<typeof NativeSync.listDeviceMedia>[0])=>NativeSync.listDeviceMedia({...query,cacheAccountId:userId}),
    owns:(page:Parameters<typeof ownsDevice>[0])=>ownsDevice(page),
    verify:(items:DeviceMedia[],owned:boolean)=>verifyDeviceMedia(items,owned),
    trash:(input:{items:{id:string;revision:string}[]})=>NativeSync.trashDeviceMedia(input),
  };
  const count=(n:number,noun='photo')=>n.toLocaleString()+' '+noun+(n===1?'':'s');

  // ---- Delete… sheet ----
  let sheet=$state<{slots:TimelineSlot[];plan:ReturnType<typeof planPhoneActions>;heading:ReturnType<typeof deleteHeading>}|null>(null),sheetOpen=$state(false);
  export function openDelete(slots:TimelineSlot[]){
    if(busy||!slots.length)return;
    sheet={slots,plan:planPhoneActions(slots,{deviceTrash}),heading:deleteHeading(slots)};sheetOpen=true;
  }
  const choiceText=$derived.by(()=>{
    if(!sheet)return {} as Record<DeleteChoice,string>;
    const both=sheet.plan.counts.both,days=retentionDays&&Number.isFinite(retentionDays)?`${retentionDays} days`:'',unbacked=sheet.plan.delete.find(choice=>choice.choice==='phone')?.unbacked||0;
    return {
      phone:unbacked?`${count(unbacked,sheet.heading.noun)} ${unbacked===1?'isn’t':'aren’t'} backed up; you’ll be asked first.`:'Frees space. They stay safe in openBacky.',
      openbacky:both?'Keeps them on this phone. Auto Backup won’t upload them again unless they’re edited.':'They move to openBacky Trash.',
      everywhere:`Phone trash and openBacky Trash. Recoverable for about 30 days on the phone${days?` and ${days} in openBacky`:''}.`,
    };
  });
  function choose(choice:DeleteChoice){
    const current=sheet;if(!current)return;sheetOpen=false;
    const plan=current.plan.delete.find(value=>value.choice===choice);if(!plan)return;
    if(choice==='phone'){void deleteFromPhone(current.slots);return;}
    const inOpenBacky=current.slots.filter(slot=>openBackyId(slot));
    const request:OpenBackyDelete={scope:choice,entries:inOpenBacky.map(slot=>slot.phone?copyEntry(slot):slot),phone:choice==='everywhere'?plan.phone:[],
      targets:inOpenBacky.map(slot=>({id:openBackyId(slot)!,phoneId:choice==='everywhere'?phoneItem(slot)?.id:undefined}))};
    if(choice==='everywhere'&&plan.unbacked)warn(current.slots.filter(slot=>phoneItem(slot)&&slotKind(slot)!=='both'),'Delete everywhere',()=>onOpenBackyDelete(request));
    else onOpenBackyDelete(request);
  }

  // ---- Only-copy warning ----
  let warning=$state<{text:string;action:string;run:()=>void}|null>(null);
  function warn(unbacked:TimelineSlot[],action:string,run:()=>void,lead=''){
    const items=unbacked.map(slot=>phoneItem(slot)!);
    warning={text:lead+onlyCopyWarning(items,unbacked.filter(slot=>slotKind(slot)==='checking').length),action,run};
  }

  // ---- Phone trash: the only path to trashDeviceMedia on this page ----
  /** One trash request at a time (native allows one); the system dialog is the confirmation. */
  export async function trashPhone(items:DeviceMedia[]){
    if(!deviceTrash)return {trashed:[],kept:items,cancelled:false,error:'Deleting from this phone needs Android 11 or later.',unsure:false};
    if(busy)return {trashed:[],kept:items,cancelled:false,error:'Finish the current phone action first.',unsure:false};
    busy=true;
    try{return await trashPhoneItems(items,deps);}finally{busy=false;}
  }
  function phoneOutcome(result:Awaited<ReturnType<typeof trashPhone>>,stayed:string[]=[]){
    if(result.error)return [nativeCaughtMessage(new Error(result.error)),...stayed].join(' ');
    if(result.cancelled)return ['Nothing was deleted. Android’s confirmation was cancelled.',...stayed].join(' ');
    if(result.unsure)return ['Android finished, but openBacky couldn’t re-read this phone. Refresh to see what moved to the phone’s trash.',...stayed].join(' ');
    return [result.trashed.length?`${count(result.trashed.length)} moved to this phone’s trash.`:'',result.kept.length?`${count(result.kept.length)} stayed on this phone.`:'',...stayed].filter(Boolean).join(' ');
  }
  const stayedLine=(n:number)=>n?`${n.toLocaleString()} couldn’t be confirmed in openBacky, so ${n===1?'it stays':'they stay'} on this phone.`:'';

  /** Free up (and Remove from this phone in the viewer): `both` items only, verified now. */
  export async function freeUp(items:DeviceMedia[]){
    if(busy||!items.length||!deviceTrash)return false;
    busy=true;let checked;
    try{checked=await confirmPhoneCopies(items,deps);}catch(error){busy=false;toast(nativeCaughtMessage(error));return false;}
    busy=false;
    const stayed=[stayedLine(checked.unconfirmed.length),checked.changed.length?`${count(checked.changed.length)} changed on this phone and ${checked.changed.length===1?'was':'were'} left alone.`:''].filter(Boolean);
    if(!checked.confirmed.length){toast(stayed.join(' ')||'Nothing to free up.');return false;}
    const result=await trashPhone(checked.confirmed);
    toast(phoneOutcome(result,stayed));
    if(result.trashed.length)await onChanged([]);
    return result.trashed.length>0;
  }

  /** Delete from this phone: warns first for items not confirmed in openBacky, and verifies `both` items now. */
  export async function deleteFromPhone(slots:TimelineSlot[]):Promise<boolean>{
    if(busy||!deviceTrash)return false;
    const onPhone=slots.filter(slot=>phoneItem(slot)),unbacked=onPhone.filter(slot=>slotKind(slot)!=='both'),backed=onPhone.filter(slot=>slotKind(slot)==='both');
    return new Promise(resolve=>{
      const verifyThenTrash=async()=>{
        busy=true;let checked;
        try{checked=backed.length?await confirmPhoneCopies(backed.map(slot=>phoneItem(slot)!),deps):{confirmed:[],unconfirmed:[],changed:[]};}
        catch(error){busy=false;toast(nativeCaughtMessage(error));resolve(false);return;}
        busy=false;
        const changed=checked.changed.length?[`${count(checked.changed.length)} changed on this phone and ${checked.changed.length===1?'was':'were'} left alone.`]:[];
        const run=async()=>{
          const result=await trashPhone([...unbacked.map(slot=>phoneItem(slot)!),...checked.confirmed,...checked.unconfirmed]);
          toast(phoneOutcome(result,changed));
          if(result.trashed.length)await onChanged([]);
          resolve(result.trashed.length>0);
        };
        // A copy that no longer answers turns this into an only-copy delete: ask again, as Backup does.
        if(checked.unconfirmed.length){
          const lost=backed.filter(slot=>checked.unconfirmed.some(item=>item.id===phoneItem(slot)!.id));
          warn([...unbacked,...lost],'Delete from this phone',()=>void run(),'Backup status changed. ');return;
        }
        await run();
      };
      if(unbacked.length)warn(unbacked,'Delete from this phone',()=>void verifyThenTrash());
      else void verifyThenTrash();
      // A dismissed warning resolves as nothing deleted.
      pendingResolve=resolve;
    });
  }
  let pendingResolve:((value:boolean)=>void)|null=null;
  function closeWarning(confirmed:boolean){
    const current=warning;warning=null;
    if(confirmed)current?.run();else{pendingResolve?.(false);toast('Nothing was deleted.');}
    pendingResolve=null;
  }

  // ---- Back up ----
  let backup=$state<{items:DeviceMedia[];session:string;locations:DestinationLocation[];folders:DestinationFolder[];preserveFolders:boolean;createAlbums:boolean;auto:boolean}|null>(null);
  let backupOpen=$state(false),choice=$state(''),choicePath=$state(''),changing=$state(false);
  export async function backUp(items:DeviceMedia[]){
    if(busy||!items.length)return;
    busy=true;
    try{
      const status=await NativeSync.getStatus();
      if(!status.enrolled||!status.deviceSessionId)throw new Error('Connect this phone in Backup first.');
      const chosen=items.slice(0,100),page=await deps.list({ids:chosen.map(item=>item.id),limit:100});
      if(!await ownsDevice(page))throw new Error('This phone is connected to a different account. Reconnect it from Device backup before uploading.');
      const data=await ownApi('/device-sync/destinations');
      const locations=data.destinations.filter((item:{writable:boolean})=>item.writable).map((item:{kind:string;connectorId:string|null;id:string;name:string})=>({id:item.kind==='managed'?'managed':item.connectorId||item.id,name:item.name}));
      const folders:DestinationFolder[]=data.folders.map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId}));
      let next=data.nextCursor;while(next){const more=await ownApi('/device-sync/destinations?cursor='+encodeURIComponent(next));folders.push(...more.folders.map((item:{id:string;name:string;parentId:string|null;connectorId:string|null})=>({id:item.id,name:item.name,parent:item.parentId,connector_id:item.connectorId})));next=more.nextCursor;}
      // The Auto Backup destination when one is set, as Backup's own upload does.
      const auto=destinationValue(status.settings.destination);
      choice=auto||(locations[0]?'root:'+locations[0].id:'');choicePath='';changing=!auto;
      backup={items:chosen,session:status.deviceSessionId,locations,folders,preserveFolders:status.settings.preserveFolders,createAlbums:status.settings.createAlbums,auto:!!auto};backupOpen=true;
    }catch(error){toast(nativeCaughtMessage(error));}finally{busy=false;}
  }
  function destination():SyncDestination|null{
    if(!backup)return null;
    if(choice.startsWith('root:'))return {connectorId:choice.slice(5)==='managed'?null:choice.slice(5),parentId:null};
    const folder=backup.folders.find(item=>item.id===choice);return folder?{connectorId:folder.connector_id,parentId:folder.id}:null;
  }
  async function confirmBackUp(){
    const current=backup,target=destination();if(!current||!target||busy)return;
    busy=true;
    try{
      const result=await backUpPhoneItems(current.items,{destination:target,preserveFolders:current.preserveFolders,createAlbums:current.createAlbums,deviceSessionId:current.session},{...deps,upload:input=>NativeSync.uploadDeviceMedia(input),
        copies:async(item,candidate,digests)=>(await NativeSync.verifyDeviceCopy({items:[selectionOf(item)],entryId:candidate.id,destination:{connectorId:candidate.connector_id,parentId:candidate.parent},deviceSessionId:current.session,digests})).verified});
      backupOpen=false;busy=false;
      toast(result.queued?`${count(result.queued)} queued. Uploads continue in the background.`:result.uploading?'These are already uploading.':'These already have confirmed backups.');
    }catch(error){busy=false;toast(nativeCaughtMessage(error));return;}
    // The page re-reads the feed and the phone, which restarts the timeline; nothing here waits on it.
    await onChanged([]);
  }
</script>

{#if sheet}
<Sheet bind:open={sheetOpen} title={sheet.heading.title} description={sheet.heading.where} className="phone-delete-sheet" closeLabel="Close delete choices">
  <div class="phone-choices" role="group" aria-label="Where to delete from">
    {#each sheet.plan.delete as option (option.choice)}
      <button type="button" class="phone-choice" class:everywhere={option.choice==='everywhere'} disabled={busy} onclick={()=>choose(option.choice)}>
        <span class="choice-icon" aria-hidden="true">{#if option.choice==='phone'}<Smartphone size={18}/>{:else if option.choice==='openbacky'}<CloudUpload size={18}/>{:else}<Trash2 size={18}/>{/if}</span>
        <span class="choice-text"><strong>{option.choice==='phone'?'Delete from this phone only':option.choice==='openbacky'?'Delete from openBacky only':'Delete everywhere'}{sheet.plan.counts.selected>1&&(option.choice==='phone'?option.phone.length:option.openBacky.length)!==sheet.plan.counts.selected&&option.choice!=='everywhere'?` (${(option.choice==='phone'?option.phone.length:option.openBacky.length).toLocaleString()})`:''}</strong><small>{choiceText[option.choice]}</small></span>
      </button>
    {/each}
  </div>
  {#each sheet.plan.notes as note}<p class="phone-choice-note" role="note">{note}</p>{/each}
</Sheet>
{/if}

<AppDialog open={!!warning} role="alertdialog" label="Delete from this phone?" dismissable={!busy} onOpenChange={open=>{if(!open&&warning)closeWarning(false);}} className="phone-warning-dialog">
  {#if warning}
    <div class="warning-head"><span class="warning-icon" aria-hidden="true"><TriangleAlert size={22}/></span><h2>Delete the only copy?</h2></div>
    <p>{warning.text}</p>
    <p class="field-help">Android asks you to confirm next.</p>
    <div class="modal-actions"><button type="button" class="secondary" onclick={()=>closeWarning(false)}>Keep on this phone</button><button type="button" class="primary danger" onclick={()=>closeWarning(true)}>{warning.action}</button></div>
  {/if}
</AppDialog>

{#if backup}
<Sheet bind:open={backupOpen} title={'Back up '+count(backup.items.length)} description="Confirmed backups are reused; only what’s missing uploads." className="phone-backup-sheet" closeLabel="Close back up">
  <div class="phone-backup">
    <div class="saving-to">
      <span class="saving-icon" aria-hidden="true"><FolderOpen size={22}/></span>
      <span class="saving-text"><small>Backing up to</small><strong>{choicePath||(backup.auto?'Auto Backup folder':'Choose a storage or folder')}</strong>{#if backup.auto}<small class="saving-note">Your Auto Backup destination.</small>{/if}</span>
      <button type="button" class="saving-change" aria-expanded={changing} onclick={()=>changing=!changing}>Change<ChevronDown size={16} aria-hidden="true"/></button>
    </div>
    <div class="phone-backup-tree" hidden={!changing}><DestinationTree bind:value={choice} bind:path={choicePath} locations={backup.locations} folders={backup.folders}/></div>
    <button type="button" class="primary wide" disabled={busy||!destination()} onclick={confirmBackUp}><CloudUpload size={20}/>{busy?'Checking backups…':'Back up '+count(backup.items.length)}</button>
  </div>
</Sheet>
{/if}

<style>
  .phone-choices{display:grid;padding:2px 14px;border-radius:20px;background:var(--bg)}
  .phone-choice{display:flex;align-items:center;gap:14px;min-height:64px;padding:10px 0;color:var(--ink);text-align:left}
  .phone-choice+.phone-choice{border-top:1px solid var(--line)}
  .phone-choice:disabled{opacity:.42}
  .choice-icon{display:grid;place-items:center;flex:none;width:36px;height:36px;border-radius:50%;background:var(--tint);color:var(--accent)}
  .phone-choice.everywhere .choice-icon{background:color-mix(in srgb,var(--danger) 12%,transparent);color:var(--danger)}
  .phone-choice.everywhere strong{color:var(--danger)}
  .choice-text{display:grid;gap:2px;min-width:0}
  .choice-text strong{font-size:1rem;font-weight:650}
  .choice-text small{color:var(--muted);font-size:.875rem;line-height:1.4}
  .phone-choice-note{margin:12px 4px 0;color:var(--muted);font-size:.875rem;line-height:1.45}
  .warning-head{display:flex;align-items:center;gap:12px}
  .warning-head h2{margin:0}
  .warning-icon{display:grid;place-items:center;flex:none;width:40px;height:40px;border-radius:50%;background:color-mix(in srgb,var(--signal,var(--danger)) 16%,transparent);color:var(--signal-ink,var(--danger))}
  .phone-backup{display:grid;gap:14px}
  .saving-to{display:flex;align-items:center;gap:12px;padding:12px 12px 12px 14px;border-radius:20px;background:var(--bg)}
  .saving-icon{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:14px;background:var(--tint);color:var(--accent)}
  .saving-text{display:grid;gap:2px;flex:1;min-width:0}
  .saving-text small{color:var(--muted);font-size:.8125rem;font-weight:600}
  .saving-text strong{overflow-wrap:anywhere;font-size:1rem;font-weight:650}
  .saving-text .saving-note{font-weight:500}
  .saving-change{flex:none;min-height:44px;padding:0 12px 0 14px;border-radius:var(--radius-pill);background:var(--surface);box-shadow:0 0 0 1px var(--line);color:var(--accent);font-weight:650}
  .saving-change[aria-expanded=true] :global(svg){transform:rotate(180deg)}
  .phone-backup-tree :global(.location-picker){margin-top:0;max-height:min(50dvh,420px)}
</style>
