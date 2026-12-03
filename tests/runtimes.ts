import {existsSync} from 'node:fs';

// The public self-hosted source leaves out the hosted Worker (cloudflare/). Tests that cover both runtimes
// run only the self-hosted case there, and the hosted case everywhere the Worker exists.
export const HOSTED_RUNTIME=existsSync(new URL('../cloudflare/worker.ts',import.meta.url));
export const RUNTIMES:boolean[]=HOSTED_RUNTIME?[false,true]:[false];
/** Loads a hosted module by path, so the public source has no static import of a file it leaves out. */
export const hostedModule=(path:string)=>import(new URL(path,import.meta.url).href);
