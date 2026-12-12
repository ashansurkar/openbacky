import {test,expect} from 'bun:test';
import {mkdtemp,rm,readFile,lstat,cp,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,basename} from 'node:path';
import {builtinModules} from 'node:module';
import {parseConfigFileTextToJson} from 'typescript';
import {existsSync} from 'node:fs';

// The public source archive omits hosted deployment tooling; the self-hosted check below still runs there.
const hostedDeployment=existsSync(new URL('../scripts/hosted-deployment.ts',import.meta.url));

test.skipIf(!hostedDeployment)('hosted media build context contains every Docker COPY input',async()=>{
 const {prepareMediaContext}=await import('../scripts/hosted-deployment');
 const directory=await mkdtemp(join(tmpdir(),'openbacky-media-context-'));
 try{
  await prepareMediaContext(directory);
  const dockerfile=await readFile(join(directory,'media-container/Dockerfile'),'utf8');
  expect(dockerfile.split('\n').some(line=>line.startsWith('COPY ')&&line.split(/\s+/).includes('media-container/happy-loop.ogg'))).toBe(true);
  for(const line of dockerfile.split('\n').filter(line=>line.startsWith('COPY ')&&!line.includes('--from=')))for(const source of line.split(/\s+/).slice(1,-1))expect((await lstat(join(directory,source))).isFile()).toBe(true);
 }finally{await rm(directory,{recursive:true,force:true});}
});

test('self-hosted Docker runtime includes the API and media worker module dependencies',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'openbacky-runtime-context-'));
 try{
  const runtime=(await readFile('Dockerfile','utf8')).split(/^FROM /m).at(-1)!;
  for(const line of runtime.split('\n').filter(line=>line.startsWith('COPY ')&&!line.includes('--from='))){
   const tokens=line.split(/\s+/),destination=resolve(directory,tokens.at(-1)!);
   for(const source of tokens.slice(1,-1)){
    const folder=(await lstat(source)).isDirectory(),target=folder?destination:tokens.at(-1)!.endsWith('/')?join(destination,basename(source)):destination;
    await mkdir(resolve(target,'..'),{recursive:true});await cp(source,target,{recursive:folder});
   }
  }
  expect((await lstat(join(directory,'media-container/happy-loop.ogg'))).size).toBeGreaterThan(0);
  const build=await Bun.build({entrypoints:['index','media-worker','recovery'].map(name=>join(directory,'server/'+name+'.ts')),target:'bun',packages:'external'});
  expect(build.logs).toEqual([]);expect(build.success).toBe(true);
  const manifest=JSON.parse(await readFile('server/package.json','utf8')),root=JSON.parse(await readFile('package.json','utf8')),external=new Set<string>(),parser=new Bun.Transpiler({loader:'js'});
  for(const output of build.outputs)for(const item of parser.scan(await output.text()).imports){const path=item.path;if(/^(node:|bun:|\.\/)/.test(path)||path==='bun'||builtinModules.includes(path))continue;external.add(path.startsWith('@')?path.split('/').slice(0,2).join('/'):path.split('/')[0]);}
  expect([...external].sort()).toEqual(Object.keys(manifest.dependencies).sort());
  expect(manifest.version).toBe(root.version);
  for(const [name,range] of Object.entries(manifest.dependencies))expect(range).toBe(root.dependencies[name]);
  const lock=parseConfigFileTextToJson('server/bun.lock',await readFile('server/bun.lock','utf8')),tested=parseConfigFileTextToJson('bun.lock',await readFile('bun.lock','utf8'));
  expect(lock.error).toBeUndefined();expect(tested.error).toBeUndefined();
  const known=new Set(Object.values(tested.config.packages).map(value=>JSON.stringify(value)));
  // Removing dev packages can hoist an existing nested resolution to the root.
  for(const [name,resolution] of Object.entries(lock.config.packages))expect(known.has(JSON.stringify(resolution)),'Unknown runtime resolution: '+name).toBe(true);
  for(const name of Object.keys(manifest.dependencies))expect(lock.config.packages[name][0]).toBe(tested.config.packages[name][0]);
 }finally{await rm(directory,{recursive:true,force:true});}
});
