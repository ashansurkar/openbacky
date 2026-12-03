import {test,expect} from 'bun:test';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runtimeNotices} from '../scripts/runtime-notices';

test('runtime notices retain multiple dependency versions and scoped/symlinked notices without following cycles',async()=>{
 const root=await mkdtemp(join(tmpdir(),'openbacky-notices-'));
 try{
  for(const [path,name,version,file] of [['modules/one','one','1','LICENSE'],['modules/one/node_modules/two','two','2','COPYING'],['modules/@scope/two','@scope/two','3','NOTICE.txt']]){
   await mkdir(join(root,path),{recursive:true});await writeFile(join(root,path,'package.json'),JSON.stringify({name,version,license:'MIT'}));await writeFile(join(root,path,file),'copyright '+name);
  }
  await symlink(join(root,'modules/one'),join(root,'modules/alias'));await symlink(join(root,'modules/one'),join(root,'modules/one/node_modules/cycle'));
  const inventory=await runtimeNotices(join(root,'modules'),join(root,'out'));expect(inventory.map(p=>p.name).sort()).toEqual(['@scope/two','one','two']);
  for(const pkg of inventory)expect(await readFile(join(root,'out',pkg.notices[0]),'utf8')).toBe('copyright '+pkg.name);
  expect(JSON.parse(await readFile(join(root,'out/inventory.json'),'utf8'))).toHaveLength(3);
  for(const pkg of inventory){const folder=join(root,'out',pkg.notices[0].split('/')[0]);expect(await Bun.file(join(folder,'package.json')).exists()).toBe(false);expect(JSON.parse(await readFile(join(folder,'package.json.notice'),'utf8')).name).toBe(pkg.name);}
 }finally{await rm(root,{recursive:true,force:true});}
});

test('native library notices preserve the upstream README license bundle and separate copyright texts',async()=>{
 const root=await mkdtemp(join(tmpdir(),'openbacky-native-notices-'));
 try{
  const native=join(root,'modules/@img/sharp-libvips-linux-arm64');await mkdir(native,{recursive:true});
  await writeFile(join(native,'package.json'),JSON.stringify({name:'@img/sharp-libvips-linux-arm64',version:'1.3.4',license:'LGPL-3.0-or-later'}));
  for(const [file,text] of [['README.md','bundled native component license texts'],['COPYRIGHT','native copyright'],['THIRD-PARTY-NOTICES.md','additional native notices']])await writeFile(join(native,file),text);
  const [pkg]=await runtimeNotices(join(root,'modules'),join(root,'out'));
  expect(pkg.notices.map(path=>path.split('/').at(-1)).sort()).toEqual(['COPYRIGHT','README.md','THIRD-PARTY-NOTICES.md']);
  const readme=pkg.notices.find(path=>path.endsWith('/README.md'))!;expect(await readFile(join(root,'out',readme),'utf8')).toBe('bundled native component license texts');
 }finally{await rm(root,{recursive:true,force:true});}
});
