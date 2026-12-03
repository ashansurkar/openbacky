export const b2Pricing = {
  usdPerTBMonth:6.95,
  freeGB:10,
  checked:'2026-12-02',
  url:'https://www.backblaze.com/cloud-storage/pricing',
};

const usd=new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'});
export const formatB2USD=(amount:number)=>amount>0&&amount<0.005?'<' + usd.format(0.01):usd.format(amount);
const monthlyPrice=(bytes:number)=>bytes/1e12*b2Pricing.usdPerTBMonth;

export function estimateB2Storage(bytes:number) {
  if(!Number.isSafeInteger(bytes) || bytes<0)return null;
  // Only a whole B2 account gets the allowance. Individual connections use the list price.
  return {gb:bytes/1e9,monthlyUSD:monthlyPrice(bytes),
    monthlyUSDAfterAccountAllowance:monthlyPrice(Math.max(0,bytes-b2Pricing.freeGB*1e9))};
}
