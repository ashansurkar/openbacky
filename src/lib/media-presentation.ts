import type {Entry} from './api';
import {cameraInstant} from './photo-calendar';

export type MediaSort='updated'|'uploaded'|'created'|'name'|'type'|'size';
export const isDateSort=(sort:MediaSort)=>sort==='created'||sort==='uploaded'||sort==='updated';
export type SortDirection='asc'|'desc';
export type DateGrouping='none'|'day'|'week'|'month'|'year';
export type DateGroup<T>={key:string;label:string;stamp:number;entries:T[]};

export function relativeTime(value:number,now=Date.now()){
  if(!value)return'Upload time unavailable';
  const absolute=Math.abs(value-now);
  if(absolute<60_000)return'now';
  const units:[string,number][]=[['year',365*86400000],['month',30*86400000],['week',7*86400000],['day',86400000],['hour',3600000],['minute',60000]];
  const future=value>now;
  for(const [unit,size] of units)if(absolute>=size||unit==='minute'){const count=Math.max(1,Math.round(absolute/size)),label=count===1?unit:unit+'s';return future?`in ${count} ${label}`:`${count} ${label} ago`;}
  return'now';
}

/** The first few items of a list, and how many more there are; never hides just one. */
export function cappedList<T>(items:T[],cap:number,expanded=false){const shown=expanded||items.length<=cap+1?items:items.slice(0,cap);return{shown,more:items.length-shown.length};}

export function mediaDate(entry:Pick<Entry,'capture_time'|'created'>){return entry.capture_time??entry.created??0;}

type CalendarEntry=Pick<Entry,'created'|'capture_time'|'preview_kind'>;
/** Convert stored camera wall time to the local calendar once. Videos and upload times already represent instants. */
export function photoCalendarTime(entry:CalendarEntry){
  if(entry.capture_time==null||entry.preview_kind!=='image')return mediaDate(entry);
  return cameraInstant(entry.capture_time,instant=>{
    const local=new Date(instant),wall=new Date(instant);
    wall.setUTCFullYear(local.getFullYear(),local.getMonth(),local.getDate());
    wall.setUTCHours(local.getHours(),local.getMinutes(),local.getSeconds(),local.getMilliseconds());
    return wall.getTime()-instant;
  });
}

/** Image EXIF dates have no timezone; the decoder stores their wall-clock fields in UTC slots. */
export function formatCaptureTime(value:number,image:boolean,options:Intl.DateTimeFormatOptions){return new Date(value).toLocaleString(undefined,{...options,...(image?{timeZone:'UTC'}:{})});}

function typeValue(entry:Entry){return(entry.mime||entry.kind||'').toLowerCase();}
export function compareEntries(field:MediaSort='uploaded',direction:SortDirection='desc',foldersFirst=false){
  const factor=direction==='asc'?1:-1,value=(entry:Entry):number|string=>field==='uploaded'?entry.created:field==='created'?mediaDate(entry):field==='name'?entry.name.toLocaleLowerCase():field==='size'?(entry.size??0):typeValue(entry);
  return(first:Entry,second:Entry)=>{if(foldersFirst&&first.kind!==second.kind)return first.kind==='folder'?-1:1;const a=value(first),b=value(second),comp=typeof a==='number'&&typeof b==='number'?a-b:(String(a)<String(b)?-1:String(a)>String(b)?1:0);return(comp||(field==='created'?first.created-second.created:0)||first.id.localeCompare(second.id))*factor;};
}
export function sortEntries<T extends Entry>(items:T[],field:MediaSort='uploaded',direction:SortDirection='desc',foldersFirst=false){
  return [...items].sort(compareEntries(field,direction,foldersFirst));
}

function startOfDay(value:Date){return new Date(value.getFullYear(),value.getMonth(),value.getDate());}
function startOfWeek(value:Date){const date=startOfDay(value),day=(date.getDay()+6)%7;date.setDate(date.getDate()-day);return date;}
function groupStart(value:Date,grouping:DateGrouping){
  if(grouping==='week')return startOfWeek(value);
  if(grouping==='month')return new Date(value.getFullYear(),value.getMonth(),1);
  if(grouping==='year')return new Date(value.getFullYear(),0,1);
  return startOfDay(value);
}
function groupLabel(stamp:number,grouping:DateGrouping,now=new Date()){
  const value=new Date(stamp),today=startOfDay(now),yesterday=new Date(today);yesterday.setDate(today.getDate()-1);
  if(grouping==='day'){
    if(value.getTime()===today.getTime())return'Today';
    if(value.getTime()===yesterday.getTime())return'Yesterday';
    return value.toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:value.getFullYear()===now.getFullYear()?undefined:'numeric'});
  }
  if(grouping==='week'){
    const current=startOfWeek(now),last=new Date(current);last.setDate(last.getDate()-7);
    if(value.getTime()===current.getTime())return'This week';
    if(value.getTime()===last.getTime())return'Last week';
    const end=new Date(value);end.setDate(end.getDate()+6);
    return`${value.toLocaleDateString(undefined,{month:'short',day:'numeric'})} – ${end.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}`;
  }
  if(grouping==='month')return value.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  return String(value.getFullYear());
}
export function groupEntries<T extends Pick<Entry,'created'|'capture_time'>>(items:T[],grouping:DateGrouping='day',direction:SortDirection='desc',sort:MediaSort='uploaded',contentTime:(entry:T)=>number=mediaDate){
  if(grouping==='none'||!isDateSort(sort))return[{key:'all',label:'All items',stamp:0,entries:items}];
  const groups=new Map<number,T[]>();
  for(const entry of items){const stamp=groupStart(new Date(sort==='uploaded'?entry.created:contentTime(entry)),grouping).getTime();const group=groups.get(stamp);if(group)group.push(entry);else groups.set(stamp,[entry]);}
  return[...groups].sort(([first],[second])=>(first-second)*(direction==='asc'?1:-1)).map(([stamp,entries])=>({key:String(stamp),label:groupLabel(stamp,grouping),stamp,entries}));
}

export function closestDateGroup<T>(groups:DateGroup<T>[],value:string,grouping:DateGrouping){if(grouping==='none')return undefined;const date=new Date(value+'T12:00:00');if(!Number.isFinite(date.getTime()))return undefined;const stamp=groupStart(date,grouping).getTime();return groups.reduce<DateGroup<T>|undefined>((closest,current)=>!closest||Math.abs(current.stamp-stamp)<Math.abs(closest.stamp-stamp)?current:closest,undefined);}

export function openDatePicker(event:MouseEvent){
  const trigger=event.currentTarget as HTMLElement,input=trigger.parentElement?.querySelector<HTMLInputElement>('input[type=date]');if(!input)return;
  input.value='';input.tabIndex=-1;
  try{if(input.showPicker){input.showPicker();return;}}catch{/* Temporarily show a native field when the picker API is unavailable. */}
  const style=input.style.cssText;
  function close(){input!.style.cssText=style;input!.removeEventListener('change',close);input!.removeEventListener('blur',close);input!.removeEventListener('keydown',escape);if(document.activeElement===input)trigger.focus({preventScroll:true});}
  function escape(event:KeyboardEvent){if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();}}
  input.addEventListener('change',close);input.addEventListener('blur',close);input.addEventListener('keydown',escape);
  Object.assign(input.style,{position:'static',opacity:'1',width:'auto',height:'auto',pointerEvents:'auto'});input.focus();
}

export function dateInputValue(value:number){const date=new Date(value),offset=date.getTimezoneOffset()*60000;return new Date(date.getTime()-offset).toISOString().slice(0,10);}
