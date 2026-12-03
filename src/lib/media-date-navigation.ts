import {tick} from 'svelte';
import {mediaDate,type MediaSort,type SortDirection} from './media-presentation';
import {SpringValue,prefersReducedMotion} from './animation';
import type {Entry} from './api';

/** The loaded item nearest a time, preferring items inside `within` (a month jump stays in its month). */
export function nearestEntry<T>(items:T[],date:(item:T)=>number,stamp:number,within?:{from:number;to:number}){
  const inside=within?items.filter(item=>{const value=date(item);return value>=within.from&&value<within.to;}):[];
  return (inside.length?inside:items).reduce<T|undefined>((best,item)=>best===undefined||Math.abs(date(item)-stamp)<Math.abs(date(best)-stamp)?item:best,undefined);
}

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

export async function seekMediaDate({value,items,cursor,loadMore,sort,direction,target,current=()=>true,signal,month=false}:{value:string;items:()=>Entry[];cursor:()=>string|null;loadMore:()=>Promise<void>;sort:MediaSort;direction:SortDirection;target:string;current?:()=>boolean;signal?:AbortSignal;month?:boolean}){
  const stamp=new Date(value+'T12:00:00').getTime(),date=(entry:Entry)=>sort==='created'?mediaDate(entry):entry.created;
  if(!Number.isFinite(stamp)||!['uploaded','created'].includes(sort))return false;
  const day=new Date(stamp),within=month?{from:new Date(day.getFullYear(),day.getMonth(),1).getTime(),to:new Date(day.getFullYear(),day.getMonth()+1,1).getTime()}:undefined;
  const valid=()=>!signal?.aborted&&current();
  while(cursor()&&valid()){
    const values=items().map(date),boundary=values.reduce((edge,value)=>direction==='desc'?Math.min(edge,value):Math.max(edge,value),direction==='desc'?Infinity:-Infinity);
    // A month jump loads until it has passed the month's first item in sort order.
    const edge=within?(direction==='desc'?within.to-1:within.from):stamp;
    if(values.length&&(direction==='desc'?boundary<=edge:boundary>=edge))break;
    const previous=cursor();await loadMore();await tick();
    if(!valid()||previous===cursor())return false;
  }
  if(!valid())return false;
  await tick();if(!valid())return false;
  const nearest=nearestEntry(items(),date,stamp,within);
  if(!nearest)return false;
  const root=document.querySelector(target),node=Array.from(root?.querySelectorAll<HTMLElement>('[data-entry-id]')||[]).find(node=>node.dataset.entryId===nearest.id);
  if(!node)return false;
  const margin=Number.parseFloat(getComputedStyle(node).scrollMarginTop)||0;
  void springScroll(node.getBoundingClientRect().top+scrollY-margin);return true;
}
