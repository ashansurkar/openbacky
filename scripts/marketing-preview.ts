import {prepareMarketingAssets} from './hosted-deployment';

await prepareMarketingAssets();
const server=Bun.serve({hostname:'127.0.0.1',port:Number(process.env.MARKETING_PORT||4173),async fetch(request){
  const path=new URL(request.url).pathname;
  if(path.includes('..')||/%2e|%2f|%5c|\\/i.test(path))return new Response('Not found',{status:404});
  const file=Bun.file('.alchemy/marketing-assets'+(path==='/'?'/index.html':path));
  if(await file.exists())return new Response(file);
  const index=Bun.file('.alchemy/marketing-assets'+path.replace(/\/$/,'')+'/index.html');
  return await index.exists()?new Response(index):new Response('Not found',{status:404});
}});
console.log(`Marketing preview: ${server.url}`);
