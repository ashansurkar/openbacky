// Labels for the superadmin Analytics report. With few accounts a percentage misleads (1 → 2 reads as
// +100%), so counts change by an absolute amount until the prior value is large enough for a percentage.

export const percentFrom=20;
export type Change={label:string;tone:'good'|'bad'|'flat';direction:'up'|'down'|null};
const signed=(n:number,suffix='')=>(n>0?'+':'−')+Math.abs(n).toLocaleString()+suffix;

/** Change against the prior period. rate: both values are percentages and change in points.
 *  settling: the current value can still grow (e.g. first backups within a week of signing up), so it is shown without a good/bad tone. */
export function change(current:number|null|undefined,previous:number|null|undefined,{rate=false,lowerIsBetter=false,settling=false}:{rate?:boolean;lowerIsBetter?:boolean;settling?:boolean}={}):Change{
  if(current===null||current===undefined||previous===null||previous===undefined)return {label:'No prior data',tone:'flat',direction:null};
  const diff=rate?Math.round(current-previous):current-previous;
  if(diff===0)return {label:'No change',tone:'flat',direction:null};
  let label:string;
  if(rate)label=signed(diff,' pts');
  else if(previous>=percentFrom){const pct=Math.abs(diff)/previous*100;label=pct<1?(diff>0?'+':'−')+'<1%':signed(Math.sign(diff)*Math.round(pct),'%');}
  else label=signed(diff);
  return {label,tone:settling?'flat':(diff>0)!==lowerIsBetter?'good':'bad',direction:diff>0?'up':'down'};
}
/** n as a percentage of d, or null without a denominator. */
export const rate=(n:number,d:number)=>d?n/d*100:null;
/** A step-to-step conversion: one decimal below 10%, whole numbers above. */
export function conversion(n:number,d:number){
  const value=rate(n,d);
  if(value===null)return '—';
  return (value<10?Math.round(value*10)/10:Math.round(value)).toLocaleString()+'%';
}
