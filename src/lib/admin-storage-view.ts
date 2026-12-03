// Client-side view of the superadmin storage report: account filters, sorting, CSV export and the
// growth trend. Pure functions so the Admin page and tests share one definition.
import type {StorageSnapshot,StorageUser} from './admin-reports';
import {hostedPlans} from './hosted-plans';

export type AccountLocation='managed'|'own'|'both'|'none';
export type AccountFilter='all'|AccountLocation|'disabled';
export type AccountSort='total'|'managed'|'own'|'album'|'files'|'trash'|'lastUpload'|'name';

const DAY=86_400_000;
export const accountTotal=(u:StorageUser)=>u.managedBytes+u.ownBytes;
export const accountLabel=(u:StorageUser)=>u.displayName||u.email;
export const planName=(id:string)=>hostedPlans.find(plan=>plan.id===id)?.name??id;

/** Where an account's files are. File counts decide it, as in the summary; older reports only carry bytes. */
export function accountLocation(u:StorageUser):AccountLocation{
  const managed=u.managedFiles??u.managedBytes,own=u.ownFiles??u.ownBytes;
  return managed>0&&own>0?'both':managed>0?'managed':own>0?'own':'none';
}

const byName=(a:StorageUser,b:StorageUser)=>accountLabel(a).localeCompare(accountLabel(b))||a.email.localeCompare(b.email)||a.id.localeCompare(b.id);
const sortValue:Record<Exclude<AccountSort,'name'>,(u:StorageUser)=>number>={
  total:accountTotal,managed:u=>u.managedBytes,own:u=>u.ownBytes,album:u=>u.albumContributionBytes,files:u=>u.files,
  trash:u=>u.trashBytes??-1,lastUpload:u=>u.lastUpload??-1,
};
export function compareAccounts(sort:AccountSort){
  if(sort==='name')return byName;
  const value=sortValue[sort];
  return (a:StorageUser,b:StorageUser)=>value(b)-value(a)||accountTotal(b)-accountTotal(a)||byName(a,b);
}

/** Accounts per filter chip, from the listed rows (used when the report holds only the largest accounts). */
export function filterCounts(users:StorageUser[]){
  const counts:Record<AccountFilter,number>={all:users.length,managed:0,own:0,both:0,none:0,disabled:0};
  for(const u of users){counts[accountLocation(u)]++;if(u.disabled)counts.disabled++;}
  return counts;
}

export function visibleAccounts(users:StorageUser[],{filter='all',query='',sort='total'}:{filter?:AccountFilter;query?:string;sort?:AccountSort}={}){
  const q=query.trim().toLocaleLowerCase();
  return users.filter(u=>(filter==='all'||(filter==='disabled'?u.disabled:accountLocation(u)===filter))
    &&(!q||u.email.toLocaleLowerCase().includes(q)||(u.displayName??'').toLocaleLowerCase().includes(q))).sort(compareAccounts(sort));
}

const relative=new Intl.RelativeTimeFormat(undefined,{numeric:'auto'});
const midnight=(stamp:number)=>{const d=new Date(stamp);return new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();};
/** "today", "yesterday", "3 days ago", "2 months ago" in the viewer's locale and time zone. */
export function relativeDay(stamp:number,now=Date.now()){
  const days=Math.max(0,Math.round((midnight(now)-midnight(stamp))/DAY));
  if(days<45)return relative.format(-days,'day');
  if(days<365)return relative.format(-Math.round(days/30.44),'month');
  return relative.format(-Math.round(days/365.25),'year');
}

// Spreadsheet apps run a cell that starts with one of these as a formula. Names and emails come from users.
const formulaStart=/^[=+\-@\t\r]/;
export function csvCell(value:string|number|boolean|null|undefined){
  if(value===null||value===undefined)return '';
  if(typeof value==='number')return Number.isFinite(value)?String(value):'';
  if(typeof value==='boolean')return value?'yes':'no';
  return '"'+(formulaStart.test(value)?"'"+value:value).replaceAll('"','""')+'"';
}
export function storageCsv(rows:StorageUser[]){
  const head=['Name','Email','Disabled','Total bytes','openBacky bytes','BYO bytes','Album uploads by others bytes','Files','Trash bytes','Last upload (UTC)','Plan','Household managed bytes','Household limit bytes'];
  const lines=rows.map(u=>[u.displayName??'',u.email,u.disabled,accountTotal(u),u.managedBytes,u.ownBytes,u.albumContributionBytes,u.files,
    u.trashBytes,u.lastUpload?new Date(u.lastUpload).toISOString():null,u.household?planName(u.household.plan):null,u.household?.managedBytes,u.household?.limitBytes]);
  return [head,...lines].map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}

export const trendMinimumDays=7,projectionMinimumDays=14,projectionHorizonDays=90;
const dayStamp=(day:string)=>Date.parse(day+'T00:00:00Z');
export type StorageTrend={points:StorageSnapshot[];since:string;change:number;
  /** Calendar days from the first to the last recorded day, inclusive; days the cron missed still count. */
  days:number;
  /** Managed bytes expected after the horizon on the least-squares line, or null until enough days exist. */
  projected:{day:string;managedBytes:number}|null;growing:boolean};
/** Managed storage over the last windowDays calendar days that have recordings. */
export function storageTrend(snapshots:StorageSnapshot[],windowDays=90):StorageTrend|null{
  const sorted=[...snapshots].sort((a,b)=>a.day.localeCompare(b.day));
  if(!sorted.length)return null;
  const oldest=dayStamp(sorted.at(-1)!.day)-(windowDays-1)*DAY,points=sorted.filter(p=>dayStamp(p.day)>=oldest);
  const first=points[0],last=points.at(-1)!,xs=points.map(p=>(dayStamp(p.day)-dayStamp(first.day))/DAY),ys=points.map(p=>p.managedBytes);
  const mx=xs.reduce((s,x)=>s+x,0)/xs.length,my=ys.reduce((s,y)=>s+y,0)/ys.length;
  const sxx=xs.reduce((s,x)=>s+(x-mx)**2,0),slope=sxx?xs.reduce((s,x,i)=>s+(x-mx)*(ys[i]-my),0)/sxx:0;
  const growing=slope>0,lastX=xs.at(-1)!;
  const projected=points.length>=projectionMinimumDays&&growing?{
    day:new Date(dayStamp(last.day)+projectionHorizonDays*DAY).toISOString().slice(0,10),
    managedBytes:Math.max(0,Math.round(my+slope*(lastX+projectionHorizonDays-mx))),
  }:null;
  return {points,since:first.day,days:lastX+1,change:last.managedBytes-first.managedBytes,projected,growing};
}
