// One rule set for "anyone with the link" links to albums, folders and files, in both runtimes.
// A link lasts one of these durations or until revoked (expires 0), may have a password, and allows
// downloads unless turned off.

/** Supported lifetimes in minutes; 0 means until revoked. */
export const LINK_MINUTES=[5,10,15,30,60,1440,10080,43200,0] as const;
// Older clients send hours for file and folder links.
const HOURS:Record<number,number>={0:0,1:60,24:1440,168:10080,720:43200};
const fail=(message:string)=>Object.assign(Error(message),{status:400});

/** Minutes the link lasts (0 = until revoked), from `minutes` or the older `hours`. */
export function linkMinutes(input:Record<string,unknown>){
  const whole=(value:unknown)=>typeof value==='number'?value:typeof value==='string'&&/^\d+$/.test(value)?Number(value):NaN;
  const minutes=input.minutes!==undefined?whole(input.minutes):HOURS[whole(input.hours)];
  if(minutes===undefined||!(LINK_MINUTES as readonly number[]).includes(minutes))throw fail('Choose a link duration from 5 minutes to 30 days, or until revoked.');
  return minutes;
}
export const linkExpires=(minutes:number,now:number)=>minutes?now+minutes*60_000:0;

/** An optional password; an empty string means none. */
export function linkPassword(input:Record<string,unknown>){
  if(input.password===undefined||input.password===null||input.password==='')return null;
  if(typeof input.password!=='string'||input.password.length>1024)throw fail('Use a link password of up to 1,024 characters.');
  return input.password;
}

/** Downloads are on unless turned off. */
export function linkDownloads(input:Record<string,unknown>){
  if(input.allowDownload!==undefined&&typeof input.allowDownload!=='boolean')throw fail('Choose whether downloads are allowed.');
  return input.allowDownload!==false;
}

export const linkActive=(expires:number,now:number)=>expires===0||expires>now;
/** SQL for a live link row; bind the current time once. */
export const activeLinkSQL=(alias='')=>`(${alias}expires=0 OR ${alias}expires>?)`;
