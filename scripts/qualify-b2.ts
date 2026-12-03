import { Database } from 'bun:sqlite';
import { randomUUID } from 'node:crypto';
import { createVault } from '../server/credential-vault';
import { createRemoteStore, discoverCredentials } from '../server/connector-provider';

const dataDirectory = process.argv[2] || 'data';
const database = new Database(`${dataDirectory}/openbacky.sqlite`, { readonly: true });
const row = database.query(`SELECT id,owner,provider,bucket,prefix,credentials FROM connectors WHERE provider='b2' ORDER BY created DESC LIMIT 1`).get() as any;
if (!row) throw new Error('No saved B2 connector was found.');
const credentials = createVault(dataDirectory, true).open(row.credentials, `${row.owner}:${row.id}`);
const discovered = await discoverCredentials(credentials);
if (!discovered.buckets.some((bucket: any) => bucket.name === row.bucket)) throw new Error('The saved bucket is no longer authorized.');
if (discovered.config.allowedPrefix && !row.prefix.startsWith(discovered.config.allowedPrefix)) throw new Error('The saved prefix is outside the current key restriction.');

const store = createRemoteStore(discovered.config, row.bucket, row.prefix);
const key = `${row.prefix}.qualification-${randomUUID()}`;
const abortKey = `${row.prefix}.qualification-abort-${randomUUID()}`;
let version: string | null = null;
try {
  await store.listAccess();
  const uploadId = await store.beginMultipart(key, 'application/octet-stream');
  const first = new Uint8Array(5 * 1024 * 1024); first.fill(41);
  const parts = [
    { PartNumber: 1, ETag: await store.uploadPart(key, uploadId, 1, first) },
    { PartNumber: 2, ETag: await store.uploadPart(key, uploadId, 2, new Uint8Array([42])) }
  ];
  version = await store.finishMultipart(key, uploadId, parts);
  const head = await store.head(key);
  if (head?.ContentLength !== first.byteLength + 1) throw new Error('Multipart size verification failed.');
  const ranged = await store.get(key, version, 'bytes=5242880-5242880');
  if ((await ranged.Body.transformToByteArray())[0] !== 42) throw new Error('Ranged read verification failed.');
  const signed = await store.playback(key, version, 'application/octet-stream', 60);
  if (!signed || (await fetch(signed, { headers: { Range: 'bytes=5242880-5242880' } })).status !== 206) throw new Error('Signed ranged read verification failed.');
  const abandoned = await store.beginMultipart(abortKey, 'application/octet-stream');
  await store.uploadPart(abortKey, abandoned, 1, new Uint8Array([1]));
  await store.abortMultipart(abortKey, abandoned);
  if (await store.head(abortKey)) throw new Error('Aborted multipart upload became visible.');
  let boundary = false;
  try { await store.remove(`outside-${randomUUID()}`, null); } catch (error: any) { boundary = error?.status === 400; }
  if (!boundary) throw new Error('Prefix boundary did not fail closed.');
  await store.remove(key, version); version = null;
  if (await store.head(key)) throw new Error('Qualification object cleanup failed.');
  console.log(JSON.stringify({ provider: 'b2', bucket: row.bucket, prefix: row.prefix, authorization: 'passed', list: 'passed', multipartComplete: 'passed', head: 'passed', rangedRead: 'passed', signedRange: 'passed', multipartAbort: 'passed', prefixBoundary: 'passed', cleanup: 'passed' }));
} finally {
  if (await store.head(key).catch(() => null)) await store.remove(key, version);
  store.close();
  database.close();
}
