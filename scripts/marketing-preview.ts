import {prepareMarketingAssets} from './hosted-deployment';

await prepareMarketingAssets();
const server=Bun.serve({hostname:'127.0.0.1',port:Number(process.env.MARKETING_PORT||4173),async fetch(request){
  const path=new URL(request.url).pathname;
  if(path.includes('..')||/%2e|%2f|%5c|\\/i.test(path))return new Response('Not found',{status:404});
  const file=Bun.file('.alchemy/marketing-assets'+(path==='/'?'/index.html':path));
  if(await file.exists())return new Response(file);
  const index=Bun.file('.alchemy/marketing-assets'+path.replace(/\/$/,'')+'/index.html');
  if(await index.exists())return new Response(index);
  // Like the production Worker's 404-page handling (infra/marketing-config.ts).
  const missing=Bun.file('.alchemy/marketing-assets/404.html');
  return await missing.exists()?new Response(missing,{status:404,headers:{'content-type':'text/html; charset=utf-8'}}):new Response('Not found',{status:404});
}});
console.log(`Marketing preview: ${server.url}`);
