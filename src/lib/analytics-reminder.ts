// Calendar months, including month-end clamping; never changes consent.
export function nextAnalyticsReminder(last:number){
  const date=new Date(last),day=date.getUTCDate();
  date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+6);
  const end=new Date(date);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
  date.setUTCDate(Math.min(day,end.getUTCDate()));return date.getTime();
}
export function analyticsReminderDue(last:number|null,now=Date.now()){
  return last===null||Number.isFinite(last)&&last>0&&now>=nextAnalyticsReminder(last);
}
