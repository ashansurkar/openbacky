import { test, expect } from 'bun:test';
import { join } from 'node:path';

// In the container, Bun runs as PID 1, which ignores a signal it has no handler for.
// Outside a container a missing handler shows up as death by SIGTERM (exit 143) instead of a clean exit.
async function start() {
  const child = Bun.spawn([process.execPath, join(import.meta.dir, 'fixtures/media-server.ts')], { stdout: 'pipe', stderr: 'pipe' });
  let errors = '';
  void (async () => { for await (const chunk of child.stderr) errors += new TextDecoder().decode(chunk); })();
  const reader = child.stdout.getReader();
  let output = '';
  while (!output.includes('\n')) {
    const next = await Promise.race([reader.read(), Bun.sleep(5000).then(() => ({ done: true, value: undefined }))]);
    if (next.done) break;
    output += new TextDecoder().decode(next.value);
  }
  reader.releaseLock();
  const port = Number(output.trim());
  expect(port, errors).toBeGreaterThan(0);
  const base = `http://127.0.0.1:${port}`;
  const exited = (ms: number) => Promise.race([child.exited, Bun.sleep(ms).then(() => 'still running' as const)]);
  return { child, base, exited, errors: () => errors };
}
const job = (base: string, ms: number, size = 4) => fetch(`${base}/process`, { method: 'POST', body: JSON.stringify({ ms, size }) });
const health = (base: string) => fetch(`${base}/health`).then(async response => (await response.json() as { queueDepth: number }), () => null);
async function queued(base: string, depth: number) {
  for (let attempt = 0; attempt < 200; attempt++) { if (((await health(base))?.queueDepth ?? -1) >= depth) return; await Bun.sleep(25); }
  throw new Error(`queue never reached ${depth}`);
}

test('an idle media server exits cleanly as soon as it gets SIGTERM', async () => {
  const server = await start();
  try {
    server.child.kill('SIGTERM');
    expect(await server.exited(3000), server.errors()).toBe(0);
    expect(server.child.signalCode).toBeNull();
    expect(await health(server.base)).toBeNull();
  } finally { server.child.kill('SIGKILL'); }
}, 15_000);

test('on SIGTERM the media server keeps serving and takes new jobs until its queue is empty, then exits', async () => {
  const server = await start();
  try {
    const running = job(server.base, 1200, 5_000_000);
    await queued(server.base, 1);
    server.child.kill('SIGTERM');
    expect(await health(server.base)).toEqual(expect.objectContaining({ ok: true }));
    const late = job(server.base, 100);
    await queued(server.base, 2);
    expect(await server.exited(0)).toBe('still running');
    const [first, second] = await Promise.all([running, late]);
    expect(first.status).toBe(200);
    expect((await first.text()).length).toBe(5_000_000);
    expect(second.status).toBe(200);
    expect(await server.exited(3000), server.errors()).toBe(0);
  } finally { server.child.kill('SIGKILL'); }
}, 15_000);

test('a second signal stops a draining media server at once', async () => {
  const server = await start();
  try {
    void job(server.base, 60_000).catch(() => {});
    await queued(server.base, 1);
    server.child.kill('SIGTERM');
    expect(await server.exited(300)).toBe('still running');
    server.child.kill('SIGINT');
    expect(await server.exited(3000), server.errors()).toBe(1);
  } finally { server.child.kill('SIGKILL'); }
}, 15_000);

test('an uncaught media server error is a plain 500 without the error message', async () => {
  const server = await start();
  try {
    const response = await fetch(`${server.base}/boom`);
    const body = await response.text();
    expect(response.status).toBe(500);
    expect(response.headers.get('content-type') || '').not.toContain('html');
    expect(body).not.toContain('secret-detail-from-handler');
  } finally { server.child.kill('SIGKILL'); }
}, 15_000);
