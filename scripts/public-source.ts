import {spawnSync} from 'node:child_process';

// The public source archive is one commit's tree with no Git history. It leaves out
// private agent, CI, memory and hosted-deployment tooling, plus tests that only cover it.
// An entry ending in `/` is a folder; one ending in `*` matches every path with that prefix.
export const PRIVATE_PATHS=[
 '.agents/','.codex/','.cursor/','.impeccable/','.githooks/','AGENTS.md',
 'memory-service/','scripts/memory.ts','docs/AGENT_MEMORY.md',
 '.gitea/','scripts/gitea-release.ts','docs/GITEA.md','scripts/self-hosted-publish.ts','tests/self-hosted-publish.test.ts',
 'infra/','alchemy.run.ts','alchemy.production.run.ts','tsconfig.infra.json',
 'scripts/staging.ts','scripts/production.ts','scripts/hosted-deployment.ts','scripts/install-replica-cleanup-keys.ts',
 'tests/factory-workflow.test.ts','tests/install-on-phone.test.ts','tests/gitea-release.test.ts',
 'tests/staging-infra.test.ts','tests/production-infra.test.ts','tests/marketing-infra.test.ts',
 'tests/marketing-site.test.ts','tests/browser/marketing-archive-visual.spec.ts',
];
// The hosted service is developed with the self-hosted code but is not part of the self-hosted product:
// the Cloudflare Worker, its deployment configuration, the tests that only cover it and the docs on
// operating it (billing, sign-up, analytics, push, managed storage, tenancy, staging, production and
// Play releases). Code shared by both runtimes (src/, server/, media-container/) stays public, and
// dual-runtime tests run their self-hosted case (tests/runtimes.ts).
export const HOSTED_PATHS=[
 'cloudflare/','wrangler.jsonc','wrangler.marketing.jsonc','worker-configuration.d.ts',
 'tests/hosted-*','tests/managed-storage.test.ts','tests/admin-analytics.test.ts','tests/preview-edge-cache.test.ts',
 'tests/fixtures/event-host.ts','tests/browser/event-collection.spec.ts','tests/browser/studio-handoff.spec.ts',
 'docs/HOSTED_*','docs/ANALYTICS.md','docs/ANALYTICS_DELETION.md','docs/ANDROID_FCM_SETUP.md','docs/GOOGLE_AUTH.md',
 'docs/MANAGED_B2_ROLLOUT.md','docs/MARKETING.md','docs/NATIVE_PUSH_DIAGNOSTICS.md','docs/PLAY_STORE_OPEN_TESTING.md',
 'docs/PRODUCTION.md','docs/STAGING.md','docs/TENANCY.md','docs/WORKOS.md',
];
export const EXCLUDED_PATHS=[...PRIVATE_PATHS,...HOSTED_PATHS];
export const REQUIRED_PUBLIC_FILES=['README.md','LICENSE','THIRD_PARTY_NOTICES.md','SECURITY.md','Dockerfile','compose.release.yaml','package.json','bun.lock','server/index.ts','server/package.json','server/bun.lock'];
export const matchesEntry=(entry:string,path:string)=>entry.endsWith('/')||entry.endsWith('*')?path.startsWith(entry.replace(/\*$/,'')):path===entry;
export const isPrivatePath=(path:string)=>EXCLUDED_PATHS.some(entry=>matchesEntry(entry,path));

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
 run('git',['archive','--format=tar.gz',`--prefix=${prefix}`,'-o',output,sha,'--','.',...EXCLUDED_PATHS.map(path=>`:(exclude)${path.replace(/\/$/,'')}`)]);
 const files=run('tar',['-tzf',output]).split('\n').filter(path=>path&&!path.endsWith('/')).map(path=>path.slice(prefix.length));
 const leaked=files.filter(isPrivatePath);
 if(leaked.length)throw Error(`Private paths reached the archive: ${leaked.slice(0,5).join(', ')}`);
 return {sha,prefix,files:files.length,omitted:tracked.filter(isPrivatePath).length};
}

if(import.meta.main){
 const [commit,output]=process.argv.slice(2);
 if(!commit||!output?.endsWith('.tar.gz'))throw Error('Usage: bun scripts/public-source.ts <commit> <output.tar.gz>');
 const result=writePublicSource(commit,output);
 console.log(`${output}: ${result.sha}, ${result.files} files, ${result.omitted} private or hosted files left out`);
}
