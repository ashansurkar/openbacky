export const hostedPlans = [
  {id:'free',name:'Free',annualUSD:0,storageGB:10,members:1,description:'10 GB to try openBacky. No card needed.'},
  {id:'byo',name:'My storage',annualUSD:30,storageGB:10,members:4,description:'Your Backblaze B2 storage, plus 10 GB managed. Provider charges are separate.'},
  {id:'plus',name:'Plus',annualUSD:48,storageGB:100,members:3,description:'100 GB managed storage for everyday memories.'},
  {id:'family',name:'Family',annualUSD:99,storageGB:1024,members:8,description:'1 TB managed storage for your household.'},
] as const;
export type PaidPlan = 'byo'|'plus'|'family';
export function paidPlan(value:unknown){return hostedPlans.find(plan=>plan.id!=='free'&&plan.id===value);}

/** Show whole plan and gift amounts exactly, including totals just above a TB. */
export function allowanceLabel(bytes:number){
  const gb=bytes/1024**3;
  return Number.isInteger(gb)?gb.toLocaleString()+' GB':bytes.toLocaleString()+' bytes';
}
