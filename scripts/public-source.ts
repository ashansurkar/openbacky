import {spawnSync} from 'node:child_process';

// The public source archive is one commit's tree with no Git history. It leaves out
// private agent, CI, memory and hosted-deployment tooling, plus tests that only cover it.
export const PRIVATE_PATHS=[
 '.agents/','.codex/','.cursor/','.impeccable/','.githooks/','AGENTS.md',
 'memory-service/','scripts/memory.ts','docs/AGENT_MEMORY.md',
 '.gitea/','scripts/gitea-release.ts','docs/GITEA.md',
 'infra/','alchemy.run.ts','alchemy.production.run.ts','tsconfig.infra.json',
 'scripts/staging.ts','scripts/production.ts','scripts/hosted-deployment.ts',
 'tests/factory-workflow.test.ts','tests/install-on-phone.test.ts','tests/gitea-release.test.ts',
 'tests/staging-infra.test.ts','tests/production-infra.test.ts','tests/marketing-infra.test.ts',
 'tests/marketing-site.test.ts','tests/browser/marketing-archive-visual.spec.ts',
];
export const REQUIRED_PUBLIC_FILES=['README.md','LICENSE','THIRD_PARTY_NOTICES.md','SECURITY.md','Dockerfile','compose.release.yaml','package.json','bun.lock','server/index.ts','server/package.json','server/bun.lock'];
export const isPrivatePath=(path:string)=>PRIVATE_PATHS.some(entry=>entry.endsWith('/')?path.startsWith(entry):path===entry);

const run=(command:string,args:string[])=>{
 const result=spawnSync(command,args,{encoding:'utf8',maxBuffer:1<<28});
 if(result.status!==0)throw Error(`${command} ${args[0]} failed: ${result.stderr.trim()}`);
 return result.stdout;
};

export function writePublicSource(commit:string,output:string){
 const sha=run('git',['rev-parse','--verify',`${commit}^{commit}`]).trim();
 const tracked=run('git',['ls-tree','-r','--name-only',sha]).split('\n').filter(Boolean);
 const missing=REQUIRED_PUBLIC_FILES.filter(path=>!tracked.includes(path));
 if(missing.length)throw Error(`${sha} lacks required public files: ${missing.join(', ')}`);
 const prefix=`openbacky-${sha.slice(0,12)}/`;
 run('git',['archive','--format=tar.gz',`--prefix=${prefix}`,'-o',output,sha,'--','.',...PRIVATE_PATHS.map(path=>`:(exclude)${path.replace(/\/$/,'')}`)]);
 const files=run('tar',['-tzf',output]).split('\n').filter(path=>path&&!path.endsWith('/')).map(path=>path.slice(prefix.length));
 const leaked=files.filter(isPrivatePath);
 if(leaked.length)throw Error(`Private paths reached the archive: ${leaked.slice(0,5).join(', ')}`);
 return {sha,prefix,files:files.length,omitted:tracked.filter(isPrivatePath).length};
}

if(import.meta.main){
 const [commit,output]=process.argv.slice(2);
 if(!commit||!output?.endsWith('.tar.gz'))throw Error('Usage: bun scripts/public-source.ts <commit> <output.tar.gz>');
 const result=writePublicSource(commit,output);
 console.log(`${output}: ${result.sha}, ${result.files} files, ${result.omitted} private files left out`);
}
