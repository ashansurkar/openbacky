import {expect,test} from 'bun:test';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';

test('FCM requests work in Workers while OAuth and FCM redirects stay unfollowed',async()=>{
  const bundle=await Bun.build({entrypoints:['./tests/fixtures/fcm-worker.ts'],format:'esm',target:'browser'});
  expect(bundle.success).toBe(true);
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,compatibilityDate:'2026-09-10',script:await bundle.outputs[0].text()}));
  try{
    expect(await(await mf.dispatchFetch('http://localhost/success')).json()).toEqual({ok:true,modes:['manual','manual']});
    expect(await(await mf.dispatchFetch('http://localhost/oauth-redirect')).json()).toEqual({ok:false,failure:{stage:'oauth-token',code:'HTTP_ERROR',status:302},modes:['manual']});
    expect(await(await mf.dispatchFetch('http://localhost/fcm-redirect')).json()).toEqual({ok:false,failure:{stage:'fcm-send',code:'HTTP_ERROR',status:302},modes:['manual','manual']});
  }finally{await mf.dispose();}
},15000);
