import {tick} from 'svelte';
import {mediaDate,type MediaSort,type SortDirection} from './media-presentation';
import {SpringValue,prefersReducedMotion} from './animation';
import type {Entry} from './api';

let scrolling:SpringValue<{y:number}>|undefined;
/** A quick spring scroll that any touch, wheel or key stops; reduced motion jumps. A long way
 *  first jumps to a screen short of the target, so the tiles in between never start loading. */
export function springScroll(top:number){
  scrolling?.stop();
  const target=Math.max(0,Math.min(top,document.documentElement.scrollHeight-innerHeight));
  if(prefersReducedMotion()||Math.abs(target-scrollY)<2){scrollTo({top:target,behavior:'instant'});return Promise.resolve(true);}
  if(Math.abs(target-scrollY)>innerHeight*2)scrollTo({top:target-Math.sign(target-scrollY)*innerHeight,behavior:'instant'});
  const spring=new SpringValue({y:scrollY},value=>scrollTo({top:value.y,behavior:'instant'}),'space');scrolling=spring;
  const stop=()=>spring.stop(),events=['pointerdown','wheel','touchstart','keydown'] as const;
  for(const name of events)addEventListener(name,stop,{once:true,passive:true});
  return spring.to({y:target}).finally(()=>{for(const name of events)removeEventListener(name,stop);if(scrolling===spring)scrolling=undefined;});
}

/** Prefer the first tile in list order on the chosen day or in the chosen month.
 * Day jumps can fall back to the closest date when the day is empty. */
export function dateTarget<T>(items:T[],date:(item:T)=>number,stamp:number,matches:(time:number)=>boolean,month:boolean){
  let closest:T|undefined,distance=Infinity;
  for(const item of items){
    const time=date(item);
    if(matches(time))return item;
    const diff=Math.abs(time-stamp);
    if(!month&&diff<distance){closest=item;distance=diff;}
  }
  return closest;
}

export async function seekMediaDate({value,items,cursor,loadMore,sort,direction,target,scrollTarget,current=()=>true,signal,month=false,date=sort==='created'?mediaDate:entry=>entry.created}:{value:string;date?:(entry:Entry)=>number;items:()=>Entry[];cursor:()=>string|null;loadMore:()=>Promise<void>;sort:MediaSort;direction:SortDirection;target:string;scrollTarget?:(id:string)=>number|undefined;current?:()=>boolean;signal?:AbortSignal;month?:boolean}){
  const day=new Date(value+'T12:00:00'),stamp=day.getTime();
  if(!Number.isFinite(stamp)||!['uploaded','created'].includes(sort))return false;
  const year=day.getFullYear(),m=day.getMonth(),d=day.getDate();
  const matches=(time:number)=>{const local=new Date(time);return local.getFullYear()===year&&local.getMonth()===m&&(month||local.getDate()===d);};
  // Across a midnight clock change the same date can recur. Beyond these UTC
  // limits every time zone has passed the whole period, even when it is empty.
  const midnight=new Date(0),edge=direction==='desc'?midnight.setUTCFullYear(year,m,month?0:d-1):midnight.setUTCFullYear(year,month?m+1:m,month?2:d+2);
  const valid=()=>!signal?.aborted&&current();
  while(cursor()&&valid()){
    if(items().some(item=>{const time=date(item);return matches(time)||(direction==='desc'?time<edge:time>=edge);}))break;
    const previous=cursor();await loadMore();await tick();
    if(!valid()||previous===cursor())return false;
  }
  if(!valid())return false;
  await tick();if(!valid())return false;
  const entry=dateTarget(items(),date,stamp,matches,month);
  if(!entry)return false;
  const offset=scrollTarget?.(entry.id);
  if(offset!==undefined){void springScroll(offset);return true;}
  const root=document.querySelector(target),node=Array.from(root?.querySelectorAll<HTMLElement>('[data-entry-id]')||[]).find(node=>node.dataset.entryId===entry.id);
  if(!node)return false;
  const margin=Number.parseFloat(getComputedStyle(node).scrollMarginTop)||0;
  void springScroll(node.getBoundingClientRect().top+scrollY-margin);return true;
}
