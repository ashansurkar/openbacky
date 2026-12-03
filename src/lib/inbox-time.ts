export function inboxDay(value:number,now:number){
  const day=new Date(value),today=new Date(now),yesterday=new Date(now);yesterday.setDate(yesterday.getDate()-1);
  if(day.toDateString()===today.toDateString())return 'Today';
  if(day.toDateString()===yesterday.toDateString())return 'Yesterday';
  return day.toLocaleDateString(undefined,{day:'numeric',month:'short',...(day.getFullYear()!==today.getFullYear()?{year:'numeric'}:{})});
}
export function inboxRelative(value:number,now:number){
  const minutes=Math.max(0,Math.floor((now-value)/60000));
  if(minutes<1)return 'Just now';if(minutes<60)return minutes+' min ago';
  if(minutes<1440)return Math.floor(minutes/60)+' hr ago';
  return inboxDay(value,now);
}
export const inboxExact=(value:number)=>new Date(value).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
export const inboxClock=(value:number)=>new Date(value).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
