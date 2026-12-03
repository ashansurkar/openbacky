// App keyboard shortcuts (Phase 9). Single keys and "g" sequences that never take a
// key from a field, a held modifier, an IME composition or an open dialog. The viewer
// and the video player keep their own keys; `shortcutGroups` lists all of them for the
// shortcut sheet so the documentation and the handlers stay side by side.
export type ShortcutAction=
  |{kind:'search'}|{kind:'help'}|{kind:'add'}
  |{kind:'tab';tab:'photos'|'files'|'albums'|'shared'}
  |{kind:'you'}|{kind:'inbox'};

type KeyLike={key:string;ctrlKey?:boolean;metaKey?:boolean;altKey?:boolean;isComposing?:boolean;repeat?:boolean;defaultPrevented?:boolean;target?:EventTarget|null};

const fields='input,textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=combobox],[role=slider],[role=spinbutton],[role=searchbox]';

/** True when the key belongs to whatever has focus, not to the app. */
export function ignoreShortcut(event:KeyLike,dialogOpen=false){
  if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.isComposing||event.repeat||dialogOpen)return true;
  const target=event.target as Element|null;
  return !!target&&typeof target.closest==='function'&&!!target.closest(fields);
}

const single:Record<string,ShortcutAction>={'/':{kind:'search'},'?':{kind:'help'},u:{kind:'add'}};
const after:Record<string,ShortcutAction>={p:{kind:'tab',tab:'photos'},f:{kind:'tab',tab:'files'},a:{kind:'tab',tab:'albums'},s:{kind:'tab',tab:'shared'},i:{kind:'inbox'},y:{kind:'you'}};
export const sequenceTimeout=1500;

/**
 * Reads keys into actions. "g" waits up to 1.5 seconds for its second key; any other
 * key ends the wait. Shift is allowed, because "/" and "?" need it on many layouts.
 */
export function shortcutReader(now:()=>number=()=>Date.now()){
  let pending:number|null=null;
  return(event:KeyLike,dialogOpen=false):ShortcutAction|null=>{
    if(ignoreShortcut(event,dialogOpen)){pending=null;return null;}
    const key=event.key.length===1?event.key.toLowerCase():event.key;
    if(pending!==null&&now()-pending<=sequenceTimeout){pending=null;return after[key]??null;}
    pending=null;
    if(key==='g'){pending=now();return null;}
    return single[event.key]??single[key]??null;
  };
}

export type ShortcutRow={keys:string[];label:string};
/** Everything the shortcut sheet lists, grouped by where it works. */
export const shortcutGroups:{label:string;rows:ShortcutRow[]}[]=[
  {label:'Anywhere',rows:[
    {keys:['/'],label:'Search'},
    {keys:['g','p'],label:'Go to Photos'},
    {keys:['g','f'],label:'Go to Files'},
    {keys:['g','a'],label:'Go to Albums'},
    {keys:['g','s'],label:'Go to Shared'},
    {keys:['g','i'],label:'Go to Inbox'},
    {keys:['g','y'],label:'Go to You'},
    {keys:['u'],label:'Add photos or files (Photos and Files)'},
    {keys:['?'],label:'Show keyboard shortcuts'},
  ]},
  {label:'Photos and Files',rows:[
    {keys:['Esc'],label:'Clear the selection'},
    {keys:['Tab'],label:'Reach each tile’s favourite and More actions'},
  ]},
  {label:'Viewer',rows:[
    {keys:['←','→'],label:'Previous or next item'},
    {keys:['F'],label:'Add to or remove from favourites'},
    {keys:['I'],label:'Show or hide details'},
    {keys:['Delete'],label:'Move to Trash (asks first)'},
    {keys:['+','−'],label:'Zoom in or out'},
    {keys:['Space'],label:'Show the photo alone'},
    {keys:['Esc'],label:'Close details, then the viewer'},
  ]},
  {label:'Video player (when it has focus)',rows:[
    {keys:['Space'],label:'Play or pause (also K)'},
    {keys:['J','L'],label:'Back or forward 10 seconds'},
    {keys:['←','→'],label:'Back or forward 5 seconds'},
    {keys:['↑','↓'],label:'Volume'},
    {keys:['M'],label:'Mute'},
    {keys:['F'],label:'Fullscreen'},
    {keys:['Home','End'],label:'Start or end'},
  ]},
];
