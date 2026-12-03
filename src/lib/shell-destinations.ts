// Every navigation destination and who may see it. The wide-screen sidebar and the
// You page both read this list, so their role, plan and runtime gating cannot drift.
export type DestinationContext={role:string;isSuperadmin:boolean;authProvider:'native'|'magic';nativePlatform:boolean;nativeSync:boolean};
export type DestinationId='library'|'files'|'albums'|'received'|'shares'|'inbox'|'device-backup'|'storage'|'free-up-space'|'trash'|'users'|'billing'|'activity'|'operations'|'config'|'account'|'devices';
export type Destination={id:DestinationId;label:string;view:string;detail?:string};

const gates:Partial<Record<DestinationId,(context:DestinationContext)=>boolean>>={
  'device-backup':context=>context.nativeSync,
  users:context=>context.role==='ADMIN',
  billing:context=>context.authProvider==='magic'&&!context.nativePlatform,
  operations:context=>context.role==='ADMIN',
  config:context=>context.isSuperadmin,
};
export const allowed=(id:DestinationId,context:DestinationContext)=>gates[id]?.(context)??true;

const all:Record<DestinationId,Destination>={
  library:{id:'library',label:'Library',view:'files'},
  files:{id:'files',label:'Files',view:'files'},
  albums:{id:'albums',label:'Albums',view:'albums'},
  received:{id:'received',label:'Shared with me',view:'received'},
  shares:{id:'shares',label:'Shared links',view:'shares'},
  inbox:{id:'inbox',label:'Inbox',view:'inbox',detail:'Notifications and requests'},
  'device-backup':{id:'device-backup',label:'Device backup',view:'device-backup',detail:'Back up this phone’s photos and videos'},
  storage:{id:'storage',label:'Storage',view:'storage',detail:'Usage and storage locations'},
  'free-up-space':{id:'free-up-space',label:'Free up space',view:'free-up-space',detail:'Duplicates and backed-up phone files'},
  trash:{id:'trash',label:'Trash',view:'trash',detail:'Recover deleted files'},
  users:{id:'users',label:'Household',view:'users',detail:'Private spaces for the people you invite'},
  billing:{id:'billing',label:'Plans & billing',view:'billing',detail:'Your plan and payments'},
  activity:{id:'activity',label:'Activity',view:'activity',detail:'Account, sharing and file changes'},
  operations:{id:'operations',label:'System status',view:'operations',detail:'Preview processing and storage cleanup'},
  config:{id:'config',label:'Admin',view:'config',detail:'Server settings'},
  account:{id:'account',label:'Profile and sign-in',view:'account',detail:'Your name, photo, privacy and passkeys'},
  devices:{id:'devices',label:'Devices',view:'account',detail:'Phones and browsers signed in to your space'},
};
const pick=(ids:DestinationId[],context:DestinationContext)=>ids.filter(id=>allowed(id,context)).map(id=>all[id]);

/** Today's navigation drawer, in order. The footer adds Storage usage, You and Sign out. */
export const drawerIds:DestinationId[]=['library','albums','received','shares','inbox','device-backup','storage','trash','users','billing','activity','operations','config'];
export const drawerDestinations=(context:DestinationContext)=>pick(drawerIds,context);

/** Drawer destinations that live in the phone's bottom bar instead of on You. */
export const barDestinationIds=new Set<DestinationId>(['library','albums','received','shares']);

/** The You page, in groups. Every drawer destination outside the bar appears here. */
export const youGroups:{label:string;ids:DestinationId[]}[]=[
  {label:'Your account',ids:['account','devices','inbox']},
  {label:'Storage',ids:['storage','free-up-space','trash','device-backup']},
  {label:'Space and household',ids:['users','billing','activity','operations','config']},
];
export const youDestinations=(context:DestinationContext)=>youGroups.map(group=>({label:group.label,items:pick(group.ids,context)})).filter(group=>group.items.length);

/** A sidebar row: a bottom-bar tab, or a destination from You. */
export type SidebarEntry={key:string;label:string;tab?:'photos'|'files'|'albums'|'shared';destination?:DestinationId;detail?:string};
/** The address a sidebar row opens, so it can be a real link (Ctrl or Cmd click opens a new tab). */
export function sidebarHref(entry:SidebarEntry):string{
  if(entry.tab)return entry.tab==='photos'?'/library':entry.tab==='files'?'/library?mode=files':'/'+entry.tab;
  switch(entry.destination){
    case 'library':return '/library';
    case 'received':return '/shared';
    case 'shares':return '/shared?show=links';
    case 'free-up-space':return '/storage/free-up-space';
    case undefined:return '/library';
    default:return '/'+all[entry.destination].view;
  }
}
/** A plain primary click stays in the app; modified clicks are left to the browser. */
export const opensInPlace=(event:Pick<MouseEvent,'button'|'metaKey'|'ctrlKey'|'shiftKey'|'altKey'>)=>event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;
/** You rows the sidebar leaves to its account button, which opens You. */
export const sidebarAccountIds=new Set<DestinationId>(['account','devices']);
/**
 * The tablet and desktop sidebar (Phase 9): Photos and Files under Library, then Albums,
 * Shared and Inbox, then the other You groups with You's gating. Profile and Devices are
 * one click away through the account button, so the list fits a 900px-high window. Backup
 * stays in You's Storage group, so a native tablet never lists it twice.
 */
export function sidebarSections(context:DestinationContext):{label:string;you:boolean;items:SidebarEntry[]}[]{
  const entry=(item:Destination):SidebarEntry=>({key:item.id,label:item.label,destination:item.id,detail:item.detail});
  const groups=youDestinations(context),inbox=groups.flatMap(group=>group.items).filter(item=>item.id==='inbox');
  return [
    {label:'Library',you:false,items:[{key:'photos',label:'Photos',tab:'photos'},{key:'files',label:'Files',tab:'files'}]},
    {label:'',you:false,items:[{key:'albums',label:'Albums',tab:'albums'},{key:'shared',label:'Shared',tab:'shared'},...inbox.map(entry)]},
    ...groups.map(group=>({label:group.label,you:true,items:group.items.filter(item=>item.id!=='inbox'&&!sidebarAccountIds.has(item.id)).map(entry)})).filter(group=>group.items.length),
  ];
}
