import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {buildPreview} from '../preview/build';

const args=process.argv.slice(2),command=args[0]||'build';
function option(name:string,fallback:string){const at=args.indexOf(name);if(at<0)return fallback;if(!args[at+1]||args[at+1].startsWith('--'))throw Error(name+' needs a value.');return args[at+1];}
const source=resolve(option('--source',process.cwd())),output=resolve(option('--out',resolve(process.cwd(),'.preview')));
if(!['build','watch','serve'].includes(command))throw Error('Use build, watch or serve. Optional: --source <checkout> --out <directory> --port <port>.');
if(command==='serve'){
 const file=resolve(output,'index.html');if(!existsSync(file))throw Error('Build the preview first with bun run preview:build.');
 const port=Number(option('--port','5196'));if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid static preview port.');
 const server=Bun.serve({hostname:'127.0.0.1',port,fetch(request){if(!['GET','HEAD'].includes(request.method)||new URL(request.url).pathname.startsWith('/api/'))return new Response('This is a static visual preview, with no API.',{status:404});return new Response(request.method==='HEAD'?null:Bun.file(file),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});}});
 console.log(`Static HTML only: ${server.url} (no API, database or login server)`);
}else await buildPreview(source,output,command==='watch');
