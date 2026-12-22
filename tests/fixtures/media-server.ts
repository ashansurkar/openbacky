// Runs the media container's real entrypoint on a free port and prints that port, so a test can signal it the way
// Cloudflare does. Its /process job waits for the job's "ms" and answers with "size" bytes, so a test can hold a job
// open across SIGTERM and check that the whole response arrives.
import { mediaServerOptions, serveMedia } from '../../media-container/server';
import type { processJob } from '../../media-container/processor';

const wait: typeof processJob = async (job: any) => { await Bun.sleep(Number(job?.ms) || 0); return new Response('x'.repeat(Number(job?.size) || 4)); };
const options = mediaServerOptions(wait);
// An uncaught handler error, to check what the entrypoint lets a caller see.
(options.routes as Record<string, unknown>)['/boom'] = () => { throw new Error('secret-detail-from-handler'); };
console.log(serveMedia(0, options).port);
