// Hidden Cloudflare Turnstile check for hosted email-code requests.
// It never blocks sign-in: if the script is blocked, errors or is slow, this resolves to ''
// and the server serves the request under a smaller shared limit instead.
type TurnstileApi={render(holder:HTMLElement,options:Record<string,unknown>):string;execute(id:string):void;reset(id:string):void;remove(id:string):void};
const source='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let script:Promise<TurnstileApi>|null=null,widget:{siteKey:string;id:string}|null=null,settle:((token:string)=>void)|null=null;

function load(){
  const ready=(window as any).turnstile as TurnstileApi|undefined;
  if(ready)return Promise.resolve(ready);
  return script??=new Promise<TurnstileApi>((resolve,reject)=>{
    const tag=document.createElement('script');tag.src=source;tag.async=true;
    tag.onload=()=>{const api=(window as any).turnstile;if(api)resolve(api);else{script=null;reject(Error('Turnstile unavailable'));}};
    tag.onerror=()=>{script=null;tag.remove();reject(Error('Turnstile unavailable'));};
    document.head.append(tag);
  });
}
const finish=(token:string)=>{const done=settle;settle=null;done?.(token);};

/** A fresh single-use token for one code request, or '' when none arrives within the timeout. */
export async function turnstileToken(siteKey:string,timeoutMs=8_000):Promise<string>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  const timeout=new Promise<string>(resolve=>{timer=setTimeout(()=>{settle=null;resolve('');},timeoutMs);});
  const token=(async()=>{
    const api=await load();
    if(widget?.siteKey!==siteKey){
      if(widget)api.remove(widget.id);
      const holder=document.createElement('div');holder.className='turnstile-holder';document.body.append(holder);
      widget={siteKey,id:api.render(holder,{sitekey:siteKey,action:'email-code',execution:'execute',appearance:'interaction-only',
        callback:(value:string)=>finish(value),'error-callback':()=>{finish('');return true;},'timeout-callback':()=>finish(''),'expired-callback':()=>{}})};
    }else api.reset(widget.id);
    const id=widget.id;
    return await new Promise<string>(resolve=>{settle=resolve;api.execute(id);});
  })().catch(()=>'');
  try{return await Promise.race([token,timeout]);}finally{clearTimeout(timer);}
}
