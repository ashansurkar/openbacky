import {filmPath,highlightPath} from './album-films';
import {localAlbumFilms} from './local-album-films';
import {albumCopyName,albumCopySource,finishAlbumCopy,listFileOperations,personalCopyFailure} from './album-upload-copies';
import {fileTypeSQL} from '../src/lib/file-type-filter';
import {receivedAlbumBrowse,receivedAlbumCandidates,addReceivedAlbumItem,removeReceivedAlbumReference,receivedAlbumSessionGuard} from './received-albums';
import {pendingLibrarySQL,latestLibraryUploadSQL} from './library-upload-activity';
import {entryFingerprint,objectFingerprintRevision,localFingerprintRevision} from './content-fingerprints';
import {originalCacheHeaders,privateViewerRequest} from './viewer-original-cache';
import {phonePhotoOrigin} from '../src/lib/viewer-original';
import {listMatchingCopies,matchingCopy,matchingChecks,checkMatchingCopies} from './device-matching';
import {diagnosticId} from '../src/lib/diagnostic-id';
import {recipientDirectory,saveAccountContact,removeAccountContact,recipientAvatarAllowed,recipientPublicIdentity} from './recipient-directory';
import {androidPasskeyOrigins} from './android-assetlinks';
import {SERVER_INFO_PATH,serverInfo} from '../src/lib/server-info';
import {HOME_ROUTES_PATH,HOME_ROUTE_PROOF_PATH,ROUTE_HEADER,ROUTED_READ,homeCookieName,homeIdentity,homeRoutesConfig,isHomeNetworkClient,matchLocalOrigin,proxiedRequest,routeProof,sessionSubject,sessionSubjectMatches,subjectKey,validNonce,validSubject} from './home-routes.ts';
import {availableUpdate,fetchLatestRelease,readBuildInfo,releasesAddress,updateCheckEnabled,RELEASE_CHECK_INTERVAL,type AvailableUpdate} from '../src/lib/release-updates';
import {isPasskeyPath,passkeyConfiguration,passkeyRoute,limitLocalPasskeys} from './passkey-routes';
import {createAuthentication,browserSessionQuery,sessionCookie} from './authentication.ts';
import {acquireDataLock} from './data-lock';
import {libraryShares} from './library-shares.ts';
import {libraryFeed,libraryFeedMonths} from './library-feed';
import {pinnedFolderRoute,keepOutOfPhotos} from './pinned-folders';
import {activityNameJoins} from './activity';
import {pushRoute,deliverPush} from './push.ts';
import {deliverDevicePush} from './device-push.ts';
import {mediaDiagnosticBatch,allowMediaDiagnostics} from './media-diagnostics';
import {sharedFolder,folderPermission,folderPeople} from './shared-folder.ts';
import {notifications} from './notifications.ts';
import {searchResponse} from './search-api.ts';
import {tagRoute} from './organization.ts';
import {libraryDateConditions,collectionFilters,hasCollectionFilters} from '../src/lib/collection-query';
import {documentFilesSQL} from '../src/lib/document-files';
import {receivedItemAccess} from '../src/lib/library-access';
import {libraryMediaSQL,receivedFolderListing,usesReceivedLibraryListing} from '../src/lib/library-listing';
import {imageNameSQL,videoNameSQL,resolveMediaMime} from '../media-container/media-types';
import {albumAvatarAccessSQL} from '../src/lib/album-people';
import http from 'node:http';
import {open as openFile} from 'node:fs/promises';
import {createVideo} from './video';
import { migrateCore, page, audit, SCHEMA_VERSION } from './core.ts';
import {orderedPage} from './list-order.ts';
import {
  activateDeviceEnrollment,asDeviceActor,assertDeviceOrigin,assertDeviceUploadScope,assertDeviceRoute,
  configuredOrigin,deviceActorSql,deviceFail,DEVICE_LAST_USED_WRITE_INTERVAL_MS,listDeviceDestinations,
  listDeviceSessions,nativePushCapability,parseBearer,prepareDeviceEnrollment,registerDevicePush,
  revokeDeviceSession,unregisterDevicePush,
} from './device-sessions.ts';
import { authorize,entryAvailable,entryAvailableSQL } from './policy.ts';
import {deletionImpact,entryAudience} from './deletion-impact.ts';
import {copyShareAddress,saveAddressSQL,sharedFiles} from './share-management';
import { createAlbums } from './albums.ts';
import {resolveDeviceBackupTarget,addDeviceBackupAlbumItem} from './device-backup.ts';
import {editPath,rebuildEdit,revertInPlace,saveInPlace,saveLibraryPhoto,sendRawSource,verifyEditorOriginal} from './edit-photo';
import {editRevision,storedRecipe,wantsOriginal} from '../media-container/photo-edit/in-place';
import {guestObjectMarker,matchesGuestMarker} from './guest-object';
import {galleryRoute,readGuestGallery} from './guest-gallery';
import {createGuestLinks,guestRoute,guestVisitor} from './guest-uploads';
import { createUploads } from './uploads.ts';
import { createSharing } from './sharing.ts';
import {SHARE_PAGE_PATH,albumLinkPreviewTags,sharePreviewTags,withSharePreview} from './share-preview.ts';
import {linkDownloads,linkExpires,linkMinutes,linkPassword} from './link-rules.ts';
import {ALBUM_LINK_PATH,albumLinkPreview,openAlbumLink,requestAlbumAccess} from './album-links.ts';
import {listSortedShares} from './share-listing';
import {sharingOverview} from './sharing-overview.ts';
import { createTrash } from './trash.ts';
import { Database } from 'bun:sqlite';
import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, unlinkSync, statSync, createReadStream, createWriteStream, readdirSync, statfsSync } from 'node:fs';
import { resolve, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { createStorage } from './storage.ts';
import { createUsers } from './users.ts';
import {displayName,username,suggestedUsername} from './identity.ts';
import { createMedia, videoMime, previewEtag } from './media.ts';
import {recipientExpiry,inheritedFileSharesSQL} from './recipient-access.ts';
import {reactionSummarySQL,reactionValue} from './reactions.ts';
import {withoutUploader} from './uploader.ts';

const scrypt = promisify(scryptCallback);
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DATA = resolve(process.env.DATA_DIR || join(ROOT, 'data'));
const BLOBS = join(DATA, 'blobs');
const EDITS = join(DATA, 'edits');
const AVATARS = join(DATA, 'avatars');
const BUILD = join(ROOT, 'build');
const shellPath = join(BUILD, 'index.html');
const shellHashes = existsSync(shellPath) ? [...readFileSync(shellPath, 'utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].filter(match => match[1].trim()).map(match => "'sha256-" + createHash('sha256').update(match[1]).digest('base64') + "'").join(' ') : '';
mkdirSync(DATA,{recursive:true,mode:0o700});
const releaseDataLock=acquireDataLock(DATA);
process.on('exit',releaseDataLock);
mkdirSync(BLOBS,{recursive:true,mode:0o700});
mkdirSync(AVATARS,{recursive:true,mode:0o700});
const capacity=statfsSync(DATA),minFree=Number(process.env.MIN_FREE_BYTES||16*1024*1024);if(!Number.isSafeInteger(minFree)||minFree<0||capacity.bavail*capacity.bsize<minFree)throw new Error('Insufficient free space in the data directory. Free space before starting OpenBacky.');
const db = new Database(join(DATA, 'openbacky.sqlite'));
if (db.prepare('PRAGMA user_version').get().user_version > SCHEMA_VERSION) throw new Error('Database is newer than this release. Upgrade OpenBacky.');
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), parent TEXT REFERENCES entries(id) ON DELETE CASCADE, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('file','folder')), size INTEGER NOT NULL DEFAULT 0, mime TEXT, created INTEGER NOT NULL, modified INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS sibling_names ON entries(owner, IFNULL(parent,''),name);
CREATE INDEX IF NOT EXISTS entry_parent ON entries(owner,parent);
CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE, owner TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL, created INTEGER NOT NULL);
`);
const storage = createStorage(db, DATA);
const users = createUsers(db, { passwordHash, passwordMatches, maxMembers:()=>entitlements().maxMembers });
migrateCore(db);
const media = createMedia(db, DATA, storage);
// Rebuild edited versions whose files are missing, one at a time, without holding up startup.
setTimeout(async()=>{for(const row of db.prepare("SELECT * FROM entries WHERE edit_key IS NOT NULL AND deleted_at IS NULL").all()){const path=editPath(EDITS,row.edit_key);if(!path||!existsSync(path))await rebuildEdit({entry:row,storage,blobs:BLOBS,edits:EDITS,db,refresh:id=>{const latest=db.prepare('SELECT * FROM entries WHERE id=?').get(id);if(latest)media.refresh(latest);}}).catch(()=>{});}},2000).unref();
const video = createVideo(db, DATA, storage);
const trash = createTrash(db, DATA, storage, media);
void storage.cleanup();
// Interrupted uploads never become visible entries. Reconcile leftover blobs on startup.
for (const name of readdirSync(BLOBS)) {
  if (/^[a-f0-9-]{36}(\.part)?$/.test(name) && (name.endsWith('.part') || (!db.prepare('SELECT id FROM entries WHERE id=?').get(name)&&!db.prepare('SELECT id FROM upload_sessions WHERE id=?').get(name)))) unlinkSync(join(BLOBS, name));
}
const MAX_FILE = Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 ** 3);
const QUOTA = Number(process.env.STORAGE_QUOTA_BYTES || 100 * 1024 ** 3);
const ENTITLEMENT_VERSION=1;
const entitlementDefaults={maxStorageBytes:QUOTA,maxUploadBytes:MAX_FILE,maxMembers:Number(process.env.MAX_HOUSEHOLD_MEMBERS||25),maxConnectors:Number(process.env.MAX_CONNECTORS||5),maxPrivateShares:Number(process.env.MAX_PRIVATE_SHARES||1000)};
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
if (!Object.values(entitlementDefaults).every(value => Number.isSafeInteger(value) && value > 0)) throw new Error('Entitlement limits must be positive safe integers.');
const PUBLIC_ORIGIN = process.env.PUBLIC_ORIGIN?.replace(/\/$/, '');
// Images record their version and source revision in build-info.json; a source checkout reports package.json.
const RELEASE=readBuildInfo((()=>{try{return readFileSync(join(ROOT,'build-info.json'),'utf8');}catch{return null;}})(),String(JSON.parse(readFileSync(join(ROOT,'package.json'),'utf8')).version));
// Published release images ask GitHub for the latest release twice a day so administrators hear about
// updates. Images built from source do not, unless OPENBACKY_UPDATE_CHECK=1; =0 turns it off everywhere.
const UPDATE_CHECK=updateCheckEnabled(process.env.OPENBACKY_UPDATE_CHECK,RELEASE.published);
const RELEASES_URL=releasesAddress(process.env.OPENBACKY_RELEASES_URL);
let latestRelease:AvailableUpdate|null=null;
const SECURE = PUBLIC_ORIGIN?.startsWith('https://');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const now = () => Date.now();
const authSecretPath=join(DATA,'auth-secret');
const authSecret=process.env.BETTER_AUTH_SECRET||(existsSync(authSecretPath)?readFileSync(authSecretPath,'utf8').trim():randomBytes(32).toString('base64url'));
if(!process.env.BETTER_AUTH_SECRET&&!existsSync(authSecretPath))writeFileSync(authSecretPath,authSecret,{mode:0o600,flag:'wx'});
const authenticationCore=createAuthentication({get:async(sql,args=[])=>db.prepare(sql).get(...args),run:async(sql,args=[])=>db.prepare(sql).run(...args)},{password:{hash:passwordHash,verify:({password,hash})=>passwordMatches(password,hash)}});
// Optional home-network listener: a faster route to this same server for members at home (docs/HOME_NETWORK.md).
const HOME=homeRoutesConfig({LOCAL_ORIGINS:process.env.LOCAL_ORIGINS,HOME_PORT:process.env.HOME_PORT,PORT:process.env.PORT},PUBLIC_ORIGIN),homeId=homeIdentity(authSecret),homeRequests=new WeakSet();
const isHome=req=>homeRequests.has(req);
/** Origins a browser may send. The home listener also accepts the home address the request was sent to. */
const allowedOrigins=req=>isHome(req)?[PUBLIC_ORIGIN,matchLocalOrigin(HOME.origins,req.headers.host)]:[PUBLIC_ORIGIN||`http://${req.headers.host}`];
/** The origin a request belongs to: its allowed Origin header, otherwise the home address it was sent to. */
function requestOrigin(req){
  if(!isHome(req))return configuredOrigin(PUBLIC_ORIGIN,`http://${req.headers.host}`);
  const origin=req.headers.origin;
  if(typeof origin==='string'&&allowedOrigins(req).includes(origin))return origin;
  return matchLocalOrigin(HOME.origins,req.headers.host);
}
/** Only a live browser session or an active device of an enabled member gets a route proof. */
function activeRouteSubject(subject){
  const [kind,id]=subject.split(':');
  if(kind==='device')return !!db.prepare('SELECT 1 FROM device_sessions d JOIN users u ON u.id=d.owner WHERE d.id=? AND d.revoked_at IS NULL AND u.disabled=0').get(id);
  // Signing out, a password change or reset, and disabling the member all delete these rows.
  const userId=id.slice(0,36),tokens=db.prepare('SELECT s.token FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.user_id=? AND s.expires>? AND u.disabled=0').all(userId,now()).map(row=>row.token);
  return sessionSubjectMatches(homeId.routeSecret,subject,userId,tokens);
}
/** The cookie a browser keeps its session in. A browser at a home address has its own, named after the port. */
const browserCookieName=req=>isHome(req)?homeCookieName(matchLocalOrigin(HOME.origins,req.headers.host)):'openbacky_session';
/**
 * The session token a request carries. At home, the Android app's routed reads carry the public session
 * cookie and say so with a header that pages elsewhere can't add; a repeated cookie is refused there, because
 * another app on the same address could have planted one.
 */
function sessionToken(req){
  const routedRead=isHome(req)&&req.headers[ROUTE_HEADER.toLowerCase()]===ROUTED_READ&&['GET','HEAD'].includes(req.method);
  const name=routedRead?'openbacky_session':browserCookieName(req);
  const found=(req.headers.cookie||'').split(';').map(value=>value.trim()).filter(value=>value.startsWith(name+'=')).map(value=>value.slice(name.length+1));
  return isHome(req)&&found.length!==1?undefined:found[0];
}
// A plain-HTTP home address can't keep a Secure cookie, so cookies follow the request's own origin there.
const secureFor=req=>isHome(req)?requestOrigin(req).startsWith('https://'):!!SECURE;
const userCount = () => db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
function entitlements(){const row=db.prepare("SELECT * FROM workspace_entitlements WHERE workspace='installation'").get()||{};return{definitionVersion:ENTITLEMENT_VERSION,maxStorageBytes:row.max_storage_bytes??entitlementDefaults.maxStorageBytes,maxUploadBytes:row.max_upload_bytes??entitlementDefaults.maxUploadBytes,maxMembers:row.max_members??entitlementDefaults.maxMembers,maxConnectors:row.max_connectors??entitlementDefaults.maxConnectors,maxPrivateShares:row.max_private_shares??entitlementDefaults.maxPrivateShares};}
function entitlementInput(data){const names={maxStorageBytes:'max_storage_bytes',maxUploadBytes:'max_upload_bytes',maxMembers:'max_members',maxConnectors:'max_connectors',maxPrivateShares:'max_private_shares'},values={};for(const [name,column] of Object.entries(names)){const value=data[name];if(value!==undefined&&(!Number.isSafeInteger(value)||value<1))throw error(400,`${name} must be a positive integer.`);values[column]=value??null;}return values;}
const setupPath = join(DATA, 'setup-token');
// The owner is created only with an operator-supplied SETUP_TOKEN; openBacky never generates one.
let setupToken = (process.env.SETUP_TOKEN || '').trim();
const setupKeyProblem = () => !setupToken ? 'Set SETUP_TOKEN to a random value of at least 24 characters, then restart openBacky.'
  : setupToken.length < 24 ? 'SETUP_TOKEN must be at least 24 characters. Change it, then restart openBacky.' : '';
// Each key value works once, ever: to create the owner or to reset one administrator password, never over the
// plain-HTTP home listener. Only its hash is kept. Failed resets share one budget, because behind a proxy every
// request has the same address.
const setupKeyUsed = () => !!setupToken && !!db.prepare('SELECT 1 FROM setup_keys WHERE key_hash=?').get(hash(setupToken));
const usedKeyProblem = 'This setup key was already used. Set a new SETUP_TOKEN, then restart openBacky.';
const resetKeyProblem = () => setupKeyProblem() || (setupKeyUsed() ? usedKeyProblem : '');
const adminResetAvailable = req => !isHome(req) && userCount() > 0 && !resetKeyProblem();
const useSetupKey = () => db.prepare('INSERT INTO setup_keys(key_hash,used) VALUES(?,?)').run(hash(setupToken), now());
let resetFailures = { count: 0, until: 0 };
// An owner created by an earlier release used whatever key is set at the first start after the upgrade.
if (db.prepare("SELECT 1 FROM setup_keys WHERE key_hash='earlier-release'").get()) db.transaction(() => {
  if (setupToken) db.prepare('INSERT OR IGNORE INTO setup_keys(key_hash,used) VALUES(?,?)').run(hash(setupToken), now());
  db.prepare("DELETE FROM setup_keys WHERE key_hash='earlier-release'").run();
})();
// Keys generated by earlier releases are no longer used.
if (existsSync(setupPath)) unlinkSync(setupPath);
const failures = new Map();
const reservations = new Map();
let activeUploads = 0;
const activeUploadIds = new Set();
let authBusy = 0;
const error = (status, message, details = {}) => Object.assign(new Error(message), { status, details });
function json(res, status, body, headers = {}) {
  if(status<400&&body)res.auditTarget=body.id||body.entry?.id||body.album?.id||body.user?.id||null;
  const requestId=res.getHeader('X-Request-ID');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(requestId?{'X-Request-ID':requestId}:{}), ...headers });
  res.end(JSON.stringify(body));
}
async function rawJson(req,maximum=16384) {
  if(req.openbackyBody)return req.openbackyBody;
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > maximum) throw error(413, 'Request is too large.'); chunks.push(chunk); }
  try { const value=JSON.parse(Buffer.concat(chunks).toString() || '{}');if(!value||typeof value!=='object'||Array.isArray(value))throw Error();req.openbackyBody=value;return value; } catch { throw error(400, 'Use a JSON object for this request.'); }
}
async function body(req,maximum=16384) {
  if(req.openbackyBody)return req.openbackyBody;
  const startedAs=session(req);
  const value=await rawJson(req,maximum);
  if(startedAs){const current=session(req);if(!current||current.id!==startedAs.id)throw error(401,'Your session changed. Sign in again.');if(!startedAs.must_change_password&&current.must_change_password)throw error(403,'Change your temporary password before continuing.');}
  return value;
}
function nameOf(value) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || Buffer.byteLength(value) > 240 || /[\x00-\x1f\x7f/\\]/.test(value) || ['.', '..'].includes(value)) throw error(400, 'Use a name of 1–240 bytes without slashes or control characters.');
  return value;
}
function getEntry(id, owner) {
  const entry = db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(id, owner);
  if (!entry) throw error(404, 'File or folder not found.');
  return entry;
}
function parentOf(id, owner) {
  if (!id) return null;
  if (typeof id !== 'string' || getEntry(id, owner).kind !== 'folder') throw error(400, 'Choose a folder.');
  return id;
}
function connectorFor(parent, requested, owner, actorId=owner) {
  const inherited = parent ? getEntry(parent, owner).connector_id : null;
  if (parent && requested && requested !== inherited) throw error(400, 'The folder belongs to another storage location.');
  return storage.assertConnector(parent ? inherited : requested || null, actorId);
}
// Edited versions (edits/) are stored here whatever the original's location, so they count for every photo.
function used(owner) { return db.prepare('SELECT COALESCE(SUM(CASE WHEN connector_id IS NULL THEN size ELSE 0 END),0)+COALESCE(SUM(edit_size),0) AS bytes FROM entries WHERE owner=?').get(owner).bytes; }
function safeUser(user) { return { id: user.id, email: user.email, displayName:user.display_name, username:user.username, avatarVersion:Number(user.avatar_version||0), hasAvatar:!!user.avatar_mime, role:user.role, mustChangePassword:!!user.must_change_password }; }
function avatarMime(bytes){if(bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff)return'image/jpeg';if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return'image/png';if(bytes.length>=12&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP')return'image/webp';throw error(415,'Choose a JPEG, PNG or WebP image.');}
async function avatarBytes(req){let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>2*1024*1024)throw error(413,'Avatar images must be 2 MB or smaller.');chunks.push(chunk);}if(!size)throw error(400,'Choose an avatar image.');return Buffer.concat(chunks);}
function session(req) {
  if (req.headers.authorization) {
    const bearer=parseBearer(req.headers.authorization);
    if(!bearer)throw deviceFail(401,'DEVICE_AUTH_INVALID');
    const row=db.prepare(deviceActorSql).get(hash(bearer));
    if(!row)throw deviceFail(401,'DEVICE_AUTH_INVALID');
    const actor=asDeviceActor(row),stamp=now();
    if(!row.device_last_used||stamp-row.device_last_used>=DEVICE_LAST_USED_WRITE_INTERVAL_MS)db.prepare('UPDATE device_sessions SET last_used=? WHERE id=? AND revoked_at IS NULL AND (last_used IS NULL OR last_used<=?)').run(stamp,actor.deviceSessionId,stamp-DEVICE_LAST_USED_WRITE_INTERVAL_MS);
    return actor;
  }
  const token = sessionToken(req);
  if (!token) return null;
  const user=db.prepare(browserSessionQuery()).get(hash(token), now());
  return user?{...user,kind:'browser'}:null;
}
function cookie(token, maxAge = 604800, secure = !!SECURE, name = 'openbacky_session') { const value=sessionCookie(token,secure,maxAge); return name==='openbacky_session'?value:name+value.slice('openbacky_session'.length); }
async function newSession(user, res, token=null) {
  res.authActor=user.id;
  db.prepare('DELETE FROM sessions WHERE expires<?').run(now());
  token ||= await authenticationCore.issue(user.id);
  json(res, 200, { user: safeUser(user) }, { 'Set-Cookie': cookie(token, undefined, res.secureCookie ?? !!SECURE, res.sessionCookieName) });
}
async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}
async function passwordMatches(password, stored) {
  const [salt, hex] = stored.split(':');
  return timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(hex, 'hex'));
}
async function authentication(req, res, action) {
  const ip = req.socket.remoteAddress;
  const old = failures.get(ip);
  if (old && old.until > now() && old.count >= 10) throw error(429, 'Too many attempts. Try again in 15 minutes.');
  if (authBusy >= 4) throw error(429, 'Server is busy. Try again shortly.');
  authBusy++;
  try {
    const data = await body(req);
    const email = String(data.email || '').trim().toLowerCase();
    const password = data.password;
    if (typeof password !== 'string' || password.length > 1024) throw error(400, 'Invalid password.');
    let user,token=null;
    if (action === 'setup') {
      if (userCount()) throw error(409, 'An account already exists. Sign in instead.');
      if (setupKeyProblem()) throw error(503, setupKeyProblem());
      if (typeof data.setupToken !== 'string' || hash(data.setupToken) !== hash(setupToken)) throw error(401, 'Setup key is incorrect.');
      if (setupKeyUsed()) throw error(409, usedKeyProblem);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 12) throw error(400, 'Enter a valid email and a password with at least 12 characters.');
      const stored = await passwordHash(password);
      // Recheck after asynchronous hashing so concurrent setup cannot create two owners.
      if (userCount()) throw error(409, 'An account already exists.');
      if (setupKeyUsed()) throw error(409, usedKeyProblem);
      user = { id: randomUUID(), email, role:'ADMIN', must_change_password:0 };
      user.display_name=displayName(email.split('@')[0]);user.username=suggestedUsername(email,user.id);
      db.transaction(() => { db.prepare('INSERT INTO users(id,email,password,created,display_name,username) VALUES(?,?,?,?,?,?)').run(user.id, email, stored, now(),user.display_name,user.username); useSetupKey(); })();
    } else {
      user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
      token=await authenticationCore.signIn(email,password);
      if (!user || user.disabled) {await authenticationCore.revoke(token);throw error(401, 'Email or password is incorrect.');}
    }
    failures.delete(ip);
    await newSession(user, res, token);
  } catch (err) {
    if (err.status === 401) failures.set(ip, { count: old && old.until > now() ? old.count + 1 : 1, until: now() + 900000 });
    throw err;
  } finally { authBusy--; }
}
async function adminReset(req, res) {
  if (isHome(req)) throw error(404, 'Not found.');
  if (!userCount()) throw error(409, 'Create the owner account first.');
  const recent = resetFailures.until > now() ? resetFailures : { count: 0, until: 0 };
  if (recent.count >= 5) throw error(429, 'Too many attempts. Try again in 15 minutes.');
  if (authBusy >= 4) throw error(429, 'Server is busy. Try again shortly.');
  authBusy++;
  try {
    const data = await body(req);
    const email = String(data.email || '').trim().toLowerCase(), password = data.password;
    if (typeof password !== 'string' || password.length < 12 || password.length > 1024) throw error(400, 'Use a new password of 12–1024 characters.');
    if (resetKeyProblem()) throw error(setupKeyProblem() ? 503 : 409, resetKeyProblem());
    const administrator = () => db.prepare("SELECT * FROM users WHERE email=? AND role='ADMIN' AND disabled=0").get(email);
    // One answer for a wrong key and an unknown email, so the form can't be used to find accounts.
    if (typeof data.setupToken !== 'string' || hash(data.setupToken) !== hash(setupToken) || !administrator()) {
      // Count from the current budget, not the copy read before the body arrived, so parallel guesses all count.
      resetFailures = { count: (resetFailures.until > now() ? resetFailures.count : 0) + 1, until: now() + 900000 };
      throw error(401, 'The setup key or administrator email is incorrect.');
    }
    const stored = await passwordHash(password);
    // Recheck after asynchronous hashing so two requests cannot both use the key.
    if (resetKeyProblem()) throw error(409, resetKeyProblem());
    const target = administrator();
    if (!target) throw error(401, 'The setup key or administrator email is incorrect.');
    db.exec('BEGIN IMMEDIATE');
    try { useSetupKey(); db.prepare('UPDATE users SET password=?,must_change_password=0 WHERE id=?').run(stored, target.id); db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id); db.exec('COMMIT'); }
    catch (err) { db.exec('ROLLBACK'); throw err; }
    resetFailures = { count: 0, until: 0 };
    console.log('An administrator password was reset with the setup key. Set a new SETUP_TOKEN to reset again.');
    await newSession(db.prepare('SELECT * FROM users WHERE id=?').get(target.id), res);
  } finally { authBusy--; }
}
async function download(req, res, entry, inline=false,guestOriginal=false) {
  const videoURL=new URL(guestOriginal?'/?original=1':req.url,'http://localhost');
  if(!inline&&videoURL.searchParams.get('quality')==='preview'){
    if(media.info(entry).kind!=='image')throw error(400,'Reduced-size downloads are available for images only.');const result=media.thumbnail(entry,'viewer');if(!result.file)throw error(409,'The preview is not ready. Try again or download Original.');
    res.writeHead(200,{'Content-Type':'image/webp','Content-Length':statSync(result.file).size,'Cache-Control':'private, no-store','Content-Disposition':`attachment; filename="preview.webp"; filename*=UTF-8''${encodeURIComponent(entry.name.replace(/\.[^.]+$/,'')+'-preview.webp').replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`});if(req.method==='HEAD')return res.end();const stream=createReadStream(result.file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);
  }
  if(videoURL.searchParams.has('video'))return video.serve(req,res,entry,videoURL);
  if(!inline&&entry.edit_key&&!wantsOriginal(videoURL))return downloadEdit(req,res,entry,videoURL);
  const path = join(BLOBS, entry.id);
  if (!entry.connector_id && !existsSync(path)) throw error(404, 'File data is unavailable.');
  const viewer=!inline&&privateViewerRequest(videoURL,req.headers['x-openbacky-viewer'],req.headers.range);
  // Bind the version and the stream to the same file if an original is replaced mid-request.
  const file=viewer&&!entry.connector_id&&req.method==='GET'?await openFile(path,'r'):null;
  if(file){
    if(res.destroyed){await file.close();return;}
    res.once('close',()=>{void file.close().catch(()=>{});});
  }
  const local=file?await file.stat():entry.connector_id?null:statSync(path);
  if(viewer&&local&&local.size!==entry.size)throw error(404,'File data is unavailable.');
  const size = local ? local.size : entry.size;
  const conditional=req.headers['if-none-match'];
  let viewerHeaders:Record<string,string>={};
  if(viewer){
    if(local)viewerHeaders=originalCacheHeaders(entry,localFingerprintRevision(local));
    else if(req.method==='HEAD'||conditional){
      const head=await storage.multipart(entry.connector_id,'head',entry.object_key,entry.version_id);
      if(!head||head.ContentLength!==size)throw error(404,'File data is unavailable.');
      viewerHeaders=originalCacheHeaders(entry,objectFingerprintRevision(head));
    }
    if(conditional&&viewerHeaders.ETag===conditional){res.writeHead(304,{'Cache-Control':'private, no-store',...viewerHeaders});return res.end();}
  }
  let start = 0, end = size - 1, status = 200;
  if (req.headers.range && size > 0) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (!match || (!match[1] && !match[2])) throw error(416, 'Invalid byte range.');
    if (!match[1]) start = Math.max(0, size - Number(match[2]));
    else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
    if (start > end || start >= size) { res.setHeader('Content-Range', `bytes */${size}`); throw error(416, 'Range is outside the file.'); }
    status = 206;
  }
  const remote = entry.connector_id && !(viewer&&req.method==='HEAD') ? await storage.get(entry, status === 206 ? `bytes=${start}-${end}` : undefined) : null;
  if(guestOriginal&&remote&&!matchesGuestMarker(remote,guestObjectMarker(entry.id,entry.object_key))){
    remote.Body.destroy();throw error(404,'File data is unavailable.');
  }
  if(viewer&&remote)viewerHeaders=originalCacheHeaders(entry,remote.ContentLength===size?objectFingerprintRevision(remote):null);
  res.writeHead(status, {
    'Content-Type': inline ? videoMime(entry) : 'application/octet-stream', 'Content-Length': size ? end - start + 1 : 0,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="download"; filename*=UTF-8''${encodeURIComponent(entry.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`,
    'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes', ...viewerHeaders, ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
  });
  if (req.method === 'HEAD' || !size) { remote?.Body.destroy(); return res.end(); }
  const stream = remote ? remote.Body : file?file.createReadStream({start,end}):createReadStream(path, { start, end });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
}
// The edited version of a photo: the same headers, ranges and private viewer caching as an original,
// keyed by the edit's own revision so a browser never keeps showing the previous version.
const editRefresh=id=>{const latest=db.prepare('SELECT * FROM entries WHERE id=?').get(id);if(latest)media.refresh(latest);};
async function downloadEdit(req,res,entry,url){
  let path=editPath(EDITS,entry.edit_key);
  if(!path||!existsSync(path)){
    const rebuilt=await rebuildEdit({entry,storage,blobs:BLOBS,edits:EDITS,db,refresh:editRefresh}).catch(()=>null);
    path=rebuilt?editPath(EDITS,rebuilt.edit_key):null;if(rebuilt)entry=rebuilt;
    if(!path||!existsSync(path))throw error(409,'The edited photo is being prepared. Try again, or download the original.');
  }
  const file=await openFile(path,'r');res.once('close',()=>{void file.close().catch(()=>{});});
  const size=(await file.stat()).size,viewer=privateViewerRequest(url,req.headers['x-openbacky-viewer'],req.headers.range);
  const viewerHeaders=viewer?originalCacheHeaders({...entry,object_key:entry.edit_key},editRevision(entry)):{};
  if(viewer&&req.headers['if-none-match']&&viewerHeaders.ETag===req.headers['if-none-match']){res.writeHead(304,{'Cache-Control':'private, no-store',...viewerHeaders});return res.end();}
  let start=0,end=size-1,status=200;
  if(req.headers.range&&size>0){
    const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if(!match||(!match[1]&&!match[2]))throw error(416,'Invalid byte range.');
    if(!match[1])start=Math.max(0,size-Number(match[2]));else{start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
    if(start>end||start>=size){res.setHeader('Content-Range',`bytes */${size}`);throw error(416,'Range is outside the file.');}
    status=206;
  }
  res.writeHead(status,{'Content-Type':'application/octet-stream','Content-Length':size?end-start+1:0,
    'Content-Disposition':`attachment; filename="download"; filename*=UTF-8''${encodeURIComponent(entry.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))}`,
    'Cache-Control':'private, no-store','Accept-Ranges':'bytes','X-Openbacky-Edited':'1',...viewerHeaders,...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});
  if(req.method==='HEAD'||!size)return res.end();
  const stream=file.createReadStream({start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}
async function moveFileStorage(entry, connectorId, parent, name, beforeCommit=()=>{}) {
  if(entry.kind!=='file')throw error(400,'Moving folders between storage locations is not available yet. Move the files inside first.');
  const duplicate=db.prepare('SELECT id FROM entries WHERE owner=? AND connector_id IS ? AND parent IS ? AND name=? AND id!=? AND deleted_at IS NULL').get(entry.owner,connectorId,parent,name,entry.id);
  if(duplicate)throw error(409,`A file or folder named "${name}" already exists at the destination.`);
  const reserved=!connectorId&&entry.connector_id?Number(entry.size||0):0;
  if(reserved){const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(entry.owner,now()).n,batches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(entry.owner).n;if(used(entry.owner)+pending+batches+(reservations.get(entry.owner)||0)+reserved>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');reservations.set(entry.owner,(reservations.get(entry.owner)||0)+reserved);}
  const guestFile=!!db.prepare('SELECT 1 FROM album_guest_files WHERE entry_id=?').get(entry.id);
  const temporary=join(BLOBS,`${entry.id}.moving`), sourcePath=join(BLOBS,entry.id);
  let object=null,targetWritten=false,committed=false;
  try {
    if(entry.connector_id){
      const source=await storage.get(entry);
      if(guestFile&&entry.object_key!==storage.objectKey(entry.connector_id,entry.id)&&!matchesGuestMarker(source,guestObjectMarker(entry.id,entry.object_key))){
        source.Body.destroy();throw error(404,'File data is unavailable.');
      }
      await pipeline(source.Body,createWriteStream(temporary,{flags:'wx',mode:0o600}));}
    const uploadPath=entry.connector_id?temporary:sourcePath;
    if(connectorId){object=await storage.put({...entry,connector_id:connectorId},uploadPath,undefined,guestFile);storage.complete(entry.id);}
    else renameSync(temporary,sourcePath);
    targetWritten=true;
    const current=getEntry(entry.id,entry.owner);if(!entryAvailable(db,current)||current.modified!==entry.modified||current.connector_id!==entry.connector_id||current.object_key!==entry.object_key||current.version_id!==entry.version_id)throw error(403,'The source file is no longer available.');storage.assertConnector(connectorId,entry.owner);if(parent){const target=getEntry(parent,entry.owner);if(target.kind!=='folder'||target.connector_id!==connectorId)throw error(409,'The destination folder changed.');}beforeCommit();
    db.prepare('UPDATE entries SET name=?,parent=?,connector_id=?,object_key=?,version_id=?,modified=? WHERE id=?').run(name,parent,connectorId,object?.objectKey||null,object?.version||null,now(),entry.id);
    committed=true;
    if(entry.connector_id)storage.queueDelete(entry);else if(connectorId&&existsSync(sourcePath))unlinkSync(sourcePath);
  } catch(cause) {
    storage.abandon(entry.id);
    if(targetWritten&&!committed&&connectorId)storage.queueDelete({id:randomUUID(),connector_id:connectorId,object_key:object.objectKey,version_id:object.version});
    if(targetWritten&&!committed&&!connectorId&&existsSync(sourcePath))unlinkSync(sourcePath);
    throw cause;
  } finally {if(existsSync(temporary))unlinkSync(temporary);if(reserved)reservations.set(entry.owner,(reservations.get(entry.owner)||0)-reserved);}
}
async function copyEntryTree(entry,connectorId,parent,destinationOwner=entry.owner,rootName=entry.name,options={}){
  const rows=options.albumCopy?[entry]:db.prepare("WITH RECURSIVE tree(id,depth) AS (SELECT id,0 FROM entries WHERE id=? UNION ALL SELECT e.id,t.depth+1 FROM entries e JOIN tree t ON e.parent=t.id WHERE e.deleted_at IS NULL) SELECT e.*,tree.depth FROM entries e JOIN tree ON tree.id=e.id ORDER BY tree.depth,e.created,e.id LIMIT 101").all(entry.id);
  if(rows.length>100)throw error(413,'Copy folders with at most 100 items at a time.');
  // A photo edited in place is copied as people see it: its edited version becomes the new photo.
  for(const [index,row] of rows.entries()){const edited=row.kind==='file'?editPath(EDITS,row.edit_key):null;if(edited&&existsSync(edited))rows[index]={...row,copySource:edited,size:Number(row.edit_size),mime:row.edit_mime||row.mime};}
  const verify=()=>{
    users.active(destinationOwner);storage.assertConnector(connectorId,destinationOwner);
    if(parent){const target=getEntry(parent,destinationOwner);if(target.kind!=='folder'||target.connector_id!==connectorId)throw error(409,'The destination folder changed.');}
    for(const row of rows){const current=getEntry(row.id,row.owner);if(!entryAvailable(db,current))throw error(403,'The source file is no longer available.');if(current.modified!==row.modified||current.connector_id!==row.connector_id||current.object_key!==row.object_key||current.version_id!==row.version_id)throw error(409,'The source file changed.');}
    options.beforeCommit?.();
  };
  verify();
  if(!options.albumCopy&&db.prepare('SELECT 1 FROM entries WHERE owner=? AND connector_id IS ? AND parent IS ? AND name=? AND deleted_at IS NULL').get(destinationOwner,connectorId,parent,rootName))throw error(409,'That name is already in use at the destination. Choose another name.');
  const size=rows.reduce((total,row)=>total+Number(row.size||0),0),reserved=connectorId||options.reserved?0:size;
  if(reserved){const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(destinationOwner,now()).n,batches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(destinationOwner).n;if(used(destinationOwner)+pending+batches+(reservations.get(destinationOwner)||0)+reserved>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');reservations.set(destinationOwner,(reservations.get(destinationOwner)||0)+reserved);}
  const ids=new Map(rows.map(row=>[row.id,randomUUID()])),created=[],temporaryFiles=[];let published=false;
  try{
    for(const row of rows.filter(row=>row.kind==='file')){
      verify();const id=ids.get(row.id),temporary=join(BLOBS,`${id}.copy`),sourcePath=row.copySource||join(BLOBS,row.id),remoteSource=!!row.connector_id&&!row.copySource;
      if(remoteSource&&connectorId){temporaryFiles.push(temporary);const source=await storage.get(row);await pipeline(source.Body,createWriteStream(temporary,{flags:'wx',mode:0o600}));}
      const path=remoteSource?temporary:sourcePath;
      if(connectorId){const object=await storage.put({...row,id,owner:destinationOwner,connector_id:connectorId},path);storage.complete(id);row.newKey=object.objectKey;row.newVersion=object.version;created.push({id:randomUUID(),connector_id:connectorId,object_key:object.objectKey,version_id:object.version});}
      else{
        const source=remoteSource?(await storage.get(row)).Body:createReadStream(path);
        created.push({id,connector_id:null});await pipeline(source,createWriteStream(join(BLOBS,id),{flags:'wx',mode:0o600}));
        if(options.albumCopy&&statSync(join(BLOBS,id)).size!==row.size)throw error(409,'The source file size changed.');
      }
      if(existsSync(temporary))unlinkSync(temporary);
    }
    // No await between the final availability/grant check and metadata publication.
    verify();const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(destinationOwner,now()).n,batches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(destinationOwner).n;if(!connectorId&&size&&used(destinationOwner)+pending+batches+(reservations.get(destinationOwner)||0)>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');db.exec('BEGIN IMMEDIATE');
    try{const stamp=now();for(const row of rows){const id=ids.get(row.id),newParent=row.id===entry.id?parent:ids.get(row.parent);const name=options.albumCopy?albumCopyName(destinationOwner,rootName,id,options.albumCopy):{sql:'?',args:[row.id===entry.id?rootName:row.name]};db.prepare(`INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified,connector_id,object_key,version_id,uploader_kind,uploader_user_id) VALUES(?,?,?,${name.sql},?,?,?,?,?,?,?,?,?,?)`).run(id,destinationOwner,newParent,...name.args,row.kind,row.size,row.mime,stamp,stamp,connectorId,row.kind==='file'?row.newKey:null,row.kind==='file'?row.newVersion:null,row.uploader_kind,row.uploader_user_id);}options.afterInsert?.(ids.get(entry.id));db.exec('COMMIT');published=true;}catch(cause){db.exec('ROLLBACK');throw cause;}
    for(const row of rows.filter(row=>row.kind==='file'))media.enqueue(getEntry(ids.get(row.id),destinationOwner));return withoutUploader(getEntry(ids.get(entry.id),destinationOwner));
  }catch(cause){if(published)throw cause;for(const id of ids.values())storage.abandon(id);for(const item of created){if(item.connector_id)storage.queueDelete(item);else if(existsSync(join(BLOBS,item.id)))unlinkSync(join(BLOBS,item.id));}throw cause;}
  finally{for(const temporary of temporaryFiles)if(existsSync(temporary))unlinkSync(temporary);if(reserved)reservations.set(destinationOwner,(reservations.get(destinationOwner)||0)-reserved);}
}
const runningBatches=new Set();
function safeBatch(row,items=[]){return{id:row.id,kind:row.kind,status:row.status,total:row.total,completed:row.completed,failed:row.failed,cancelRequested:!!row.cancel_requested,...(row.source_album_id?{albumUploadName:row.personal_copy_name}:{}),created:row.created,updated:row.updated,items:items.map(item=>({entryId:item.entry_id,status:item.status,error:item.error}))};}
function scheduleBatch(id){queueMicrotask(()=>runBatch(id).catch(cause=>console.error('Batch operation failed',cause)));}
async function runBatch(id){
  if(runningBatches.has(id))return;runningBatches.add(id);
  try{
    db.prepare("UPDATE batch_items SET status='pending',updated=? WHERE batch_id=? AND status='processing' AND updated<?").run(now(),id,now()-300_000);
    for(let count=0;count<100;count++){
      const operation=db.prepare('SELECT b.*,u.disabled FROM batch_operations b JOIN users u ON u.id=b.owner WHERE b.id=?').get(id);
      if(!operation||!['pending','running'].includes(operation.status))return;
      if(operation.disabled||operation.cancel_requested){db.prepare("UPDATE batch_operations SET status='cancelled',reserved_bytes=0,updated=? WHERE id=?").run(now(),id);return;}
      const item=db.prepare("SELECT * FROM batch_items WHERE batch_id=? AND status='pending' ORDER BY position LIMIT 1").get(id);
      if(!item){if(db.prepare("SELECT 1 FROM batch_items WHERE batch_id=? AND status='processing'").get(id))return;const failed=db.prepare("SELECT COUNT(*) n FROM batch_items WHERE batch_id=? AND status='failed'").get(id).n;db.prepare('UPDATE batch_operations SET status=?,reserved_bytes=0,updated=? WHERE id=?').run(failed?'completed_with_errors':'completed',now(),id);return;}
      const claimedAt=now();
      if(!db.prepare("UPDATE batch_items SET status='processing',updated=? WHERE batch_id=? AND entry_id=? AND status='pending'").run(claimedAt,id,item.entry_id).changes)continue;
      try{
        if(operation.source_album_id){
          const claim={batchId:id,entryId:item.entry_id,claimedAt};
          const entry=db.prepare(albumCopySource(false)).get(id,item.entry_id,claimedAt);
          if(!entry)throw error(403,'The album upload is no longer available to copy.');
          await copyEntryTree(entry,null,null,operation.owner,entry.name,{albumCopy:claim,reserved:!!operation.reserved_bytes,afterInsert(copyId){
            for(const step of finishAlbumCopy(claim,copyId))db.prepare(step.sql).run(...step.args);
          }});
          return;
        }
        let entry;if(operation.source_share){const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND r.allow_download=1 AND (r.expires_at IS NULL OR r.expires_at>?)').get(operation.source_share,operation.owner,now());if(!grant)throw error(403,'The share expired, was revoked, or saving was disabled.');entry=recipientResource(grant,item.entry_id);}else entry=db.prepare("SELECT * FROM entries WHERE id=? AND owner=? AND kind='file' AND deleted_at IS NULL").get(item.entry_id,operation.owner);
        if(!entry||entry.kind!=='file'||entry.modified!==item.source_modified)throw error(409,'The source file changed before this operation started.');
        if(!entryAvailable(db,entry))throw error(403,'The source file is no longer available.');
        const targetParent=operation.destination_parent?parentOf(operation.destination_parent,operation.owner):null;
        const parentEntry=targetParent?getEntry(targetParent,operation.owner):null;
        const connectorId=storage.assertConnector(parentEntry?parentEntry.connector_id:operation.destination_connector,operation.owner);
        if(connectorId!==operation.destination_connector)throw error(409,'The destination folder changed.');
        let resultId=entry.id;
        const beforeCommit=()=>{const active=db.prepare('SELECT disabled FROM users WHERE id=?').get(operation.owner),latest=db.prepare('SELECT cancel_requested,reserved_bytes FROM batch_operations WHERE id=?').get(id);if(!active||active.disabled||!latest||latest.cancel_requested)throw error(403,'This operation is no longer available.');if(operation.kind==='copy'&&operation.reserved_bytes&&latest.reserved_bytes<Number(entry.size||0))throw error(409,'The copy reservation changed.');if(operation.source_share){const grant=db.prepare('SELECT * FROM recipient_shares WHERE id=? AND recipient=? AND allow_download=1 AND (expires_at IS NULL OR expires_at>?)').get(operation.source_share,operation.owner,now());if(!grant)throw error(403,'The share expired, was revoked, or saving was disabled.');recipientResource(grant,entry.id);}};
        if(operation.kind==='copy'){if(!connectorId&&!operation.reserved_bytes&&!operation.source_share&&used(operation.owner)+Number(entry.size||0)>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');resultId=(await copyEntryTree(entry,connectorId,targetParent,operation.owner,item.requested_name||entry.name,{reserved:!!operation.reserved_bytes,afterInsert(){if(operation.reserved_bytes&&!db.prepare('UPDATE batch_operations SET reserved_bytes=reserved_bytes-? WHERE id=? AND reserved_bytes>=?').run(Number(entry.size||0),id,Number(entry.size||0)).changes)throw error(409,'The copy reservation changed.');},beforeCommit})).id;}
        else if(connectorId!==entry.connector_id)await moveFileStorage(entry,connectorId,targetParent,entry.name,beforeCommit);
        else{const changed=db.prepare('UPDATE entries SET parent=?,modified=? WHERE id=? AND owner=? AND modified=? AND deleted_at IS NULL').run(targetParent,now(),entry.id,operation.owner,entry.modified);if(!changed.changes)throw error(409,'The source file changed before it could be moved.');}
        db.transaction(()=>{db.prepare("UPDATE batch_items SET status='completed',result_entry_id=?,error=NULL,updated=? WHERE batch_id=? AND entry_id=?").run(resultId,now(),id,entry.id);db.prepare("UPDATE batch_operations SET status='running',completed=completed+1,updated=? WHERE id=?").run(now(),id);})();
      }catch(cause){if(operation.source_album_id&&db.prepare("SELECT 1 FROM batch_items WHERE batch_id=? AND entry_id=? AND status='completed'").get(id,item.entry_id))return;const message=operation.source_album_id?personalCopyFailure(cause):cause instanceof Error&&cause.message?cause.message:'The file could not be transferred.';db.transaction(()=>{db.prepare("UPDATE batch_items SET status='failed',error=?,updated=? WHERE batch_id=? AND entry_id=?").run(message.slice(0,240),now(),id,item.entry_id);db.prepare("UPDATE batch_operations SET status='running',failed=failed+1,updated=? WHERE id=?").run(now(),id);})();}
    }
  }finally{runningBatches.delete(id);}
}
async function upload(req, res, url, user) {
  const name = nameOf(url.searchParams.get('name'));
  const parent = parentOf(url.searchParams.get('parent'), user.id);
  const connectorId = connectorFor(parent, url.searchParams.get('connector'), user.id, user.accessActor||user.id);
  const overwrite = url.searchParams.get('overwrite') === '1';
  const length = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(length) || length < 0) throw error(411, 'Content-Length is required.');
  if (length > entitlements().maxUploadBytes) throw error(413, 'File exceeds the upload limit.');
  if (activeUploads >= 8) throw error(429, 'Too many uploads. Retry shortly.');
  const requestedId = req.headers['x-upload-id'];
  if (typeof requestedId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestedId)) throw error(400, 'A valid upload ID is required.');
  const existing = db.prepare('SELECT * FROM entries WHERE id=? AND owner=?').get(requestedId, user.id);
  if (existing) {
    if (existing.name !== name || existing.parent !== parent || existing.size !== length || existing.connector_id !== connectorId) throw error(409, 'Upload ID is already in use.');
    req.resume(); return json(res, 200, { entry: withoutUploader(existing) });
  }
  if(db.prepare('SELECT id FROM upload_sessions WHERE id=?').get(requestedId))throw error(409,'This ID belongs to a resumable upload. Resume that session instead.');
  const duplicate = db.prepare('SELECT * FROM entries WHERE owner=? AND connector_id IS ? AND parent IS ? AND name=? AND deleted_at IS NULL').get(user.id, connectorId, parent, name);
  if(duplicate&&db.prepare("SELECT 1 FROM upload_sessions WHERE replaces_id=? AND status!='complete' AND expires>?").get(duplicate.id,now()))throw error(409,'A resumable replacement is in progress. Finish or cancel it first.');
  if (duplicate && !overwrite) {
    req.resume();
    throw error(409, `A ${duplicate.kind} named "${name}" already exists in this folder.`, { code:'FILE_EXISTS', canOverwrite:duplicate.kind==='file' });
  }
  if (duplicate?.kind === 'folder') {
    req.resume();
    throw error(409, `A folder named "${name}" already exists and cannot be replaced.`, { code:'FOLDER_EXISTS', canOverwrite:false });
  }
  const pending = reservations.get(user.id) || 0;
  const durableReserved=db.prepare("SELECT COALESCE(SUM(size),0) AS n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(user.id,now()).n;
  if (!connectorId && used(user.id) - (duplicate?.size || 0) + pending + durableReserved + db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(user.id).n + length > entitlements().maxStorageBytes) throw error(413, 'Storage quota exceeded.');
  const id = requestedId, partial = join(BLOBS, `${id}.part`), final = join(BLOBS, id);
  const uploadActor=user.accessActor||user.id;
  if (activeUploadIds.has(id) || (duplicate && activeUploadIds.has(duplicate.id)) || existsSync(partial)) throw error(409, 'This upload or replacement is already running.');
  activeUploadIds.add(id); if(duplicate)activeUploadIds.add(duplicate.id); activeUploads++; reservations.set(user.id, pending + (connectorId?0:length));
  const release = storage.acquire(connectorId);
  const controller = new AbortController();
  const abort = () => { if (!res.writableFinished) controller.abort(); };
  res.on('close', abort);
  let bytes = 0;
  try {
    const limiter = new Transform({ transform(chunk, encoding, done) { bytes += chunk.length; done(bytes > length || bytes > entitlements().maxUploadBytes ? error(413, 'File is too large.') : null, chunk); } });
    await pipeline(req, limiter, createWriteStream(partial, { flags: 'wx', mode: 0o600 }));
    if (bytes !== length) throw error(400, 'Upload was interrupted. Retry the file.');
    parentOf(parent, user.id);
    const mime = resolveMediaMime(name,req.headers['content-type']);
    let object = null;
    if (connectorId) object = await storage.put({id, owner:user.id, connector_id:connectorId, size:bytes, mime}, partial, controller.signal);
    else renameSync(partial, final);
    parentOf(parent, user.id);
    users.active(user.id);
    const currentActor=session(req);
    if(!currentActor||currentActor.id!==uploadActor||currentActor.must_change_password)throw error(401,'Sign in again before uploading.');
    storage.assertConnector(connectorId,currentActor.id);
    if (controller.signal.aborted) throw error(499, 'Upload cancelled.');
    db.exec('BEGIN IMMEDIATE');
    try {
      if(duplicate){
        if(!db.prepare('SELECT 1 FROM entries WHERE id=? AND owner=? AND parent IS ? AND name=? AND modified=? AND deleted_at IS NULL').get(duplicate.id,user.id,parent,name,duplicate.modified))throw error(409,'The original file changed during upload. Choose the replacement again.');
        if(duplicate.connector_id)storage.queueDelete(duplicate);
        else db.prepare('INSERT OR IGNORE INTO local_cleanup(id) VALUES(?)').run(duplicate.id);
        db.prepare('DELETE FROM entries WHERE id=?').run(duplicate.id);
      }
      db.prepare("INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified,connector_id,object_key,version_id,uploader_kind,uploader_user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'account',?)").run(id,user.id,parent,name,'file',bytes,mime,now(),now(),connectorId,object?.objectKey||null,object?.version||null,uploadActor);
      storage.complete(id);
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    if(duplicate){
      if(!duplicate.connector_id){try{unlinkSync(join(BLOBS,duplicate.id));}catch(err){if(err.code!=='ENOENT')console.error('Replaced blob cleanup failed:',duplicate.id);}}
      media.remove(duplicate.id);
      if(duplicate.connector_id)void storage.cleanup();
    }
    if (connectorId && existsSync(partial)) unlinkSync(partial);
    const entry=getEntry(id,user.id);media.enqueue(entry);
    json(res, 201, { entry:withoutUploader(entry), replaced:!!duplicate });
  } catch (err) {
    if (connectorId) storage.abandon(id);
    for (const path of [partial, final]) if (existsSync(path)) unlinkSync(path);
    throw err;
  } finally { res.off('close', abort); release(); activeUploadIds.delete(id); if(duplicate)activeUploadIds.delete(duplicate.id); activeUploads--; reservations.set(user.id, (reservations.get(user.id) || 0) - (connectorId?0:length)); }
}
function ownedLibraryPath(entry,viewerId){if(!viewerId||entry.owner!==viewerId)return'';const names=[];let parent=entry.parent,depth=0;while(parent&&depth++<64){const folder=db.prepare("SELECT name,parent FROM entries WHERE id=? AND owner=? AND kind='folder' AND deleted_at IS NULL").get(parent,entry.owner);if(!folder)break;names.unshift(folder.name);parent=folder.parent;}const root=entry.connector_id?(db.prepare('SELECT name FROM connectors WHERE id=?').get(entry.connector_id)?.name||'Storage'):'OpenBacky';return[root,...names,entry.name].filter(Boolean).join(' / ');}
async function mediaRequest(req,res,url,entry,action,publicShare=false,viewerId=''){
  if(action==='/media'){const libraryPath=ownedLibraryPath(entry,viewerId);return json(res,200,{...media.info(entry),...(libraryPath?{libraryPath}:{})});}
  if(action==='/thumbnail'){
    const requested=url.searchParams.get('variant'),legacy=Number(url.searchParams.get('size')||420),variant=requested||`legacy-${[320,420,768].includes(legacy)?legacy:420}`;
    const result=media.thumbnail(entry,variant);
    if(!result.file)return json(res,result.status==='failed'?422:202,galleryRoute.test(url.pathname)?{status:result.status}:result,{'Retry-After':'3'});
    // Every caller has already checked the current route-specific grant/session.
    const privatePreview=/^\/api\/(entries|albums|received|public|guest|folder-guest)\//.test(url.pathname);
    const etag=previewEtag(result.file),previewHeaders={'Content-Type':'image/webp','Content-Length':statSync(result.file).size,'Cache-Control':'private, no-store','Vary':'Cookie','ETag':etag,'X-Preview-Layout':entry.thumbnail_uncropped?'uncropped':'legacy',...(Number.isFinite(entry.focal_x)&&Number.isFinite(entry.focal_y)?{'X-Preview-Focal':`${entry.focal_x},${entry.focal_y}`}:{}),...(privatePreview&&!result.fallback?{'X-Preview-Cache':'private'}:{}),...(result.fallback?{'X-Preview-Fallback':result.file.endsWith('320.webp')?'320':'420'}:{}),...(result.fallbackFailed?{'X-Preview-Upgrade':'failed'}:{})};
    if(privatePreview&&!result.fallback&&req.method==='GET'&&!req.headers.range&&req.headers['if-none-match']===etag){const {'Content-Length':_length,...headers}=previewHeaders;res.writeHead(304,headers);return res.end();}
    res.writeHead(200,previewHeaders);
    if(req.method==='HEAD')return res.end();
    const stream=createReadStream(result.file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());return stream.pipe(res);
  }
  if(action==='/stream'||action==='/playback'){
    if(!videoMime(entry))throw error(415,'This file has no supported video preview.');
    if(action==='/stream')return await download(req,res,entry,true);
    if(url.searchParams.get('adaptive')==='1'){
      const fallback={url:url.pathname.replace(/\/playback$/,'/stream')+url.search,type:'original',direct:false,expires:null};
      if(!video.enabled)return json(res,200,fallback);
      const result=video.playback(entry,url);return json(res,200,result.status==='ready'?result:{...result,...fallback});
    }
    const direct=entry.connector_id&&!publicShare?await storage.playback({...entry,mime:videoMime(entry)},300):null;
    const path=url.pathname.replace(/\/playback$/,'/stream');
    return json(res,200,{url:direct||path+url.search,direct:!!direct,expires:direct?Date.now()+300000:null});
  }
  throw error(404,'Media endpoint not found.');
}
function recipientResource(grant,selected){
  if(!db.prepare('SELECT 1 FROM users WHERE id=? AND disabled=0').get(grant.owner))throw error(404,'Shared item not found.');
  if(grant.album_id){
    const album=db.prepare('SELECT * FROM albums WHERE id=? AND owner=?').get(grant.album_id,grant.owner);
    if(!album)throw error(404,'Shared item not found.');
    if(!selected||selected===album.id)return{id:album.id,name:album.title,kind:'album',size:0,owner:album.owner,hidden:!!album.hidden};
    const entry=db.prepare('SELECT e.* FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=? AND e.deleted_at IS NULL').get(album.id,selected);
    if(!entryAvailable(db,entry))throw error(404,'Shared item not found.');return entry;
  }
  const root=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(grant.entry_id,grant.owner);
  if(!entryAvailable(db,root))throw error(404,'Shared item not found.');
  if(!selected||selected===root.id)return root;
  let entry=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(selected,root.owner),current=entry,depth=0;
  while(current&&current.id!==root.id&&depth++<128)current=current.parent?db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(current.parent,root.owner):null;
  if(!current||current.id!==root.id||entry.connector_id!==root.connector_id||!entryAvailable(db,entry))throw error(404,'Shared item not found.');return entry;
}
function recipientContext(grant,entry){
  const person=db.prepare('SELECT id,display_name,username,avatar_version FROM users WHERE id=?').get(grant.owner),breadcrumbs=[];
  if(entry.kind==='folder'){let current=entry;for(let depth=0;current&&depth<=128;depth++){breadcrumbs.unshift({id:current.id,name:current.name});if(current.id===grant.entry_id)break;current=current.parent?db.prepare('SELECT id,name,parent FROM entries WHERE id=? AND owner=? AND deleted_at IS NULL').get(current.parent,grant.owner):null;}if(breadcrumbs[0]?.id!==grant.entry_id)throw error(404,'Shared folder path is unavailable.');}
  return{person,breadcrumbs};
}
function recipientSafe(entry){return{created:entry.created,modified:entry.modified,mime:entry.mime,capture_time:entry.capture_time,media_width:entry.media_width,media_height:entry.media_height,id:entry.id,name:entry.name,size:entry.size||0,type:entry.kind,kind:entry.kind==='album'?'album':media.info(entry).kind};}
function inheritedFileShares(file,owner){return db.prepare(inheritedFileSharesSQL).all(file.id,owner,owner,owner,now()).sort((a,b)=>a.depth-b.depth);}
function receivedFolderStats(owner,ids){const stats=new Map();if(!ids.length)return stats;const rows=db.prepare(`SELECT parent,COUNT(*) AS total,SUM(CASE WHEN ${libraryMediaSQL} THEN 1 ELSE 0 END) AS media,SUM(CASE WHEN kind='file' AND NOT (${libraryMediaSQL}) THEN 1 ELSE 0 END) AS other_files,SUM(size) AS total_size,MAX(CASE WHEN ${libraryMediaSQL} THEN id END) AS cover_id FROM entries WHERE owner=? AND deleted_at IS NULL AND parent IN (${ids.map(()=>'?').join(',')}) GROUP BY parent`).all(owner,...ids);for(const row of rows)stats.set(row.parent,{total:Number(row.total),media:Number(row.media),other_files:Number(row.other_files),total_size:Number(row.total_size),cover_id:row.cover_id||null});return stats;}
function receivedFavourites(userId,ids){return new Set(ids.length?db.prepare(`SELECT entry_id FROM entry_favourites WHERE user_id=? AND entry_id IN (${ids.map(()=>'?').join(',')})`).all(userId,...ids).map(row=>row.entry_id):[]);}
function decorateReceived(items,grant,actorId,parentKind){const favourites=receivedFavourites(actorId,items.map(item=>item.id)),stats=parentKind==='folder'?receivedFolderStats(grant.owner,items.filter(item=>item.kind==='folder').map(item=>item.id)):new Map();return items.map(item=>({...recipientSafe(item),parent:item.parent??null,connector_id:item.connector_id??null,favourite:favourites.has(item.id),...receivedItemAccess(item,grant,actorId,parentKind),...(item.kind==='folder'?{folder_stats:stats.get(item.id)||{total:0,media:0,other_files:0,total_size:0,cover_id:null}}:{})}));}
async function recipientAccess(req,res,url,actor,id,action){const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(id,actor.id,now());if(!grant)throw error(404,'Shared item not found.');const entry=recipientResource(grant,url.searchParams.get('entry'));if(action==='/download'){if(!grant.allow_download)throw error(403,'Downloads are disabled for this share.');if(entry.kind!=='file')throw error(400,'Download individual files from this collection.');return download(req,res,entry);}if(action)return mediaRequest(req,res,url,entry,action,true);if(!action&&entry.kind==='album')return json(res,200,await receivedAlbumBrowse(catalogDb,actor,id,url));let listing={items:[],nextCursor:null,limit:100};if(entry.kind==='folder'&&usesReceivedLibraryListing(url)){const built=receivedFolderListing(url,{parent:entry.id,owner:grant.owner,connectorId:entry.connector_id,viewerId:actor.id,shareId:grant.id});listing=page(db,{table:'entries',where:built.where,params:built.params,url,scope:built.scope,direction:built.direction,foldersFirst:built.foldersFirst,photoRuntime:built.view==='media'?'self-hosted':undefined});}else if(entry.kind==='folder')listing=page(db,{table:'entries',where:'parent=? AND owner=? AND connector_id IS ? AND deleted_at IS NULL',params:[entry.id,grant.owner,entry.connector_id],url,scope:'recipient:'+grant.id+':'+entry.id});if(entry.kind==='album')listing=page(db,{table:'entries',where:'id IN (SELECT entry_id FROM album_items WHERE album_id=?) AND deleted_at IS NULL AND '+entryAvailableSQL('entries'),params:[grant.album_id],url,scope:'recipient-album:'+grant.id});return json(res,200,{...recipientSafe(entry),...(entry.kind==='album'?{hidden:!!entry.hidden}:{}),...recipientContext(grant,entry),root:grant.entry_id||grant.album_id,allowDownload:!!grant.allow_download,permission:grant.permission,expiresAt:grant.expires_at,entries:decorateReceived(listing.items.filter(item=>entryAvailable(db,item)),grant,actor.id,entry.kind==='album'?'album':'folder'),nextCursor:listing.nextCursor,shareId:grant.id,limit:listing.limit});}
async function recipientSocial(req,res,url,actor,id,action){const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(id,actor.id,now());if(!grant)throw error(404,'Shared item not found.');const entry=recipientResource(grant,url.searchParams.get('entry'));if(!['image','video'].includes(media.info(entry).kind))throw error(400,'Choose shared photo or video.');if(action==='favourite'){if(req.method==='PUT')db.prepare('INSERT OR IGNORE INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(actor.id,entry.id,now());else if(req.method==='DELETE')db.prepare('DELETE FROM entry_favourites WHERE user_id=? AND entry_id=?').run(actor.id,entry.id);return json(res,200,{favourite:!!db.prepare('SELECT 1 FROM entry_favourites WHERE user_id=? AND entry_id=?').get(actor.id,entry.id)});}if(!grant.album_id)throw error(400,'Reactions are available for media in shared albums.');if(req.method==='PUT'){const input=await body(req),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');db.prepare('INSERT OR REPLACE INTO album_reactions(album_id,target,user_id,reaction,created) VALUES(?,?,?,?,?)').run(grant.album_id,entry.id,latest.id,reactionValue(input.reaction),now());}else if(req.method==='DELETE'){await body(req);db.prepare('DELETE FROM album_reactions WHERE album_id=? AND target=? AND user_id=?').run(grant.album_id,entry.id,actor.id);}return json(res,200,{reactions:db.prepare(reactionSummarySQL).all(actor.id,grant.album_id,entry.id)});}
// Album links ("people with access"): self-hosted accounts all share one household.
const albumLinkDeps=()=>({db:catalogDb,vault:storage.shareVault,digest:hash,random:()=>randomBytes(32).toString('base64url'),now:Date.now,sameHouseholdSQL:'1'});
const catalogDb={all:async(sql,args=[])=>db.prepare(sql).all(...args),get:async(sql,args=[])=>db.prepare(sql).get(...args),run:async(sql,args=[])=>db.prepare(sql).run(...args)};
let albums;
const guestLinks=createGuestLinks(db,storage.shareVault,PUBLIC_ORIGIN);
const uploads=createUploads(db,DATA,{storage,media,maxFile:()=>entitlements().maxUploadBytes,quota:()=>entitlements().maxStorageBytes,reserved:owner=>(reservations.get(owner)||0)+db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(owner).n,scheduleBatch,legacyBusy:id=>activeUploadIds.has(id),validateName:nameOf,validateParent:parentOf,connectorFor,async authorizeRequest(req,entry){const actor=session(req);if(!actor)throw error(401,'Sign in to continue.');assertDeviceUploadScope(actor,entry);if(actor.id===entry.owner&&(req.method==='DELETE'||(req.method==='GET'&&entry.personal_copy_batch))){users.active(entry.owner);return;}if(entry.personal_copy_batch&&actor.id!==entry.contributor)throw error(403,'This upload belongs to another contributor.');if(entry.folder_share_id){if(!actor)throw error(401,'Sign in to continue.');await sharedFolder(catalogDb,actor,entry.folder_share_id,entry.parent,true);}else if(entry.album_share_id){if(!actor)throw error(401,'Sign in to continue.');const grant=db.prepare("SELECT r.*,a.archived FROM recipient_shares r JOIN albums a ON a.id=r.album_id AND a.owner=r.owner JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>?)").get(entry.album_share_id,actor.id,now());if(!grant||grant.album_id!==entry.album_id||grant.owner!==entry.owner||grant.archived)throw error(403,'Album contribution access changed.');}else if(entry.album_id)albums.permission(actor,db.prepare('SELECT * FROM albums WHERE id=?').get(entry.album_id),'contribute');else authorize({actor,space:entry.owner,action:'write'});users.active(entry.owner);parentOf(entry.parent,entry.owner);storage.assertConnector(entry.connector_id,entry.owner);}});
albums=createAlbums(db,{storage,media,json,body,download,mediaRequest,session,albumLinks:albumLinkDeps,hashPassword:async password=>{if(authBusy>=4)throw error(429,'Server is busy. Try again shortly.');authBusy++;try{return await passwordHash(password);}finally{authBusy--;}},copyAddress:(owner,id)=>copyShareAddress(catalogDb,{id:owner},id,false,storage.shareVault),async saveCopy(entry,actor,input,beforeCommit){const targetParent=parentOf(input.parent,actor.id),parentEntry=targetParent?getEntry(targetParent,actor.id):null,targetConnector=storage.assertConnector(parentEntry?parentEntry.connector_id:input.connectorId||null,actor.id),name=Object.hasOwn(input,'name')?nameOf(input.name):entry.name,pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(actor.id,now()).n,batches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(actor.id).n;if(!targetConnector&&used(actor.id)+pending+batches+(reservations.get(actor.id)||0)+entry.size>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');return copyEntryTree(entry,targetConnector,targetParent,actor.id,name,{beforeCommit});}});
const publicSharing=createSharing(db,{passwordMatches,json,body,download,mediaRequest,media,secure:secureFor});
const albumVideos=localAlbumFilms(catalogDb,DATA,BLOBS,storage);
async function handleRequest(req, res) {
  res.secureCookie=secureFor(req);
  res.sessionCookieName=browserCookieName(req);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  // Libraries and share links are private; keep every page, API response and shared file out of search results.
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${shellHashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${phonePhotoOrigin}; connect-src 'self'; media-src 'self' https: blob:; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`);
  const requestId=randomUUID(),suppliedCorrelation=req.headers['x-correlation-id'],correlationId=diagnosticId(suppliedCorrelation)?suppliedCorrelation:requestId;res.setHeader('X-Request-ID',requestId);res.setHeader('X-Correlation-ID',correlationId);
  let auditActor=null,auditSpace=null,auditAction=null,auditTarget=null;
  res.on('finish',()=>{if(auditAction)audit(db,{actor:auditActor||res.authActor||null,space:auditSpace||res.authActor||null,action:auditAction,target:auditTarget||res.auditTarget||null,outcome:res.statusCode<400?'success':'failure',requestId});});
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const method = req.method;
    if(!['GET','HEAD'].includes(method)&&/^\/api\/(auth\/(setup|login|logout|password|admin-reset)|profile(?:\/avatar)?|folders|shares(?:\/[a-f0-9-]{36})?|entries\/[a-f0-9-]{36}|trash(?:\/[a-f0-9-]{36}(?:\/restore)?)?|users(?:\/[a-f0-9-]{36}(?:\/reset-password)?)?|connectors(?:\/[a-f0-9-]{36}(?:\/(credentials|check))?|\/(verify|cleanup))?|uploads(?:\/[a-f0-9-]{36}(?:\/complete)?)?|albums(?:\/[a-f0-9-]{36}(?:\/(grants|items)(?:\/[a-f0-9-]{36})?)?)?|public\/[A-Za-z0-9_-]{43}\/unlock|operations\/retry)$/.test(path)&&!(method==='PATCH'&&path.startsWith('/api/uploads/'))){auditAction=method+' '+path.replace(/\/public\/[^/]+/,'/public/[link]');auditActor=session(req)?.id||null;auditSpace=auditActor;auditTarget=path.match(/[a-f0-9-]{36}/)?.[0]||null;}
    if(path==='/api/ready'&&method==='GET'){const database=db.prepare('PRAGMA quick_check').get().quick_check==='ok';return json(res,database?200:503,{ready:database,api:true,database,decoders:{ffmpeg:!!Bun.which('ffmpeg'),pdftoppm:!!Bun.which('pdftoppm')},providers:db.prepare('SELECT COUNT(*) AS n FROM connectors WHERE last_error IS NOT NULL').get().n?'degraded':'no-known-failures'});}
    if (path === '/api/health' && method === 'GET') return json(res, 200, { ok: true });
    // The web build carries hosted openBacky's Digital Asset Links. A self-hosted domain must not delegate
    // links or credentials to the Android app, which only uses passkeys on hosted openBacky.
    if (path === '/.well-known/assetlinks.json') return json(res, 404, { error: 'Not found.' });
    // Without PUBLIC_ORIGIN the canonical address is unknown (a request's Host can be a proxy-internal name), so
    // apps keep the address they were given instead of following a guess.
    if (path === SERVER_INFO_PATH && method === 'GET') { const effective=requestOrigin(req);
      return json(res, 200, serverInfo({edition:'self-hosted',version:RELEASE.version,revision:RELEASE.revision,origin:PUBLIC_ORIGIN||null,features:{deviceBackup:true,nativePush:nativePushCapability('self-hosted').available,
        passkeys:!isHome(req)&&passkeyConfiguration(effective,authSecret,androidPasskeyOrigins())!==null,emailSignIn:false,googleSignIn:false,homeRoutes:!!HOME}})); }
    // Only the home listener answers, so the answer can't be fetched through the public address and replayed elsewhere.
    if (path === HOME_ROUTE_PROOF_PATH && method === 'GET') {
      if(!isHome(req))throw Object.assign(Error('Not found.'),{status:404});
      const nonce=url.searchParams.get('nonce'),subject=url.searchParams.get('subject');
      if(!validNonce(nonce)||!validSubject(subject))throw Object.assign(Error('Send a nonce of 16–128 URL-safe characters and a route subject.'),{status:400});
      if(!activeRouteSubject(subject))throw Object.assign(Error('Not found.'),{status:404});
      return json(res,200,{instanceId:homeId.instanceId,proof:routeProof(subjectKey(homeId.routeSecret,subject),nonce)});
    }
    if (req.headers.authorization) {
      if (req.headers['x-openbacky'] !== '1') throw error(403, 'Request verification failed.');
      assertDeviceOrigin(configuredOrigin(PUBLIC_ORIGIN, `http://${req.headers.host}`), req.headers.origin);
    } else if (!['GET', 'HEAD'].includes(method)) {
      if (req.headers['x-openbacky'] !== '1') throw error(403, 'Request verification failed.');
      if (req.headers.origin && !allowedOrigins(req).includes(req.headers.origin)) throw error(403, 'Origin is not allowed.');
      if (req.headers['sec-fetch-site'] === 'cross-site') throw error(403, 'Cross-site request blocked.');
    }
    const deviceActivate=/^\/api\/device-sessions\/([0-9a-f-]{36})\/activate$/.exec(path);
    if(deviceActivate&&method==='POST'){
      if(req.headers.cookie)throw deviceFail(401,'DEVICE_AUTH_REQUIRED');
      const data=await rawJson(req),result=await activateDeviceEnrollment(catalogDb,deviceActivate[1],req.headers.authorization,data,configuredOrigin(PUBLIC_ORIGIN,`http://${req.headers.host}`));
      audit(db,{actor:result.owner,space:result.owner,action:'POST /api/device-sessions/[id]/activate',target:result.deviceSession.id,requestId});
      return json(res,200,{deviceSession:result.deviceSession});
    }
    if(req.headers.authorization&&path.startsWith('/api/auth/')&&path!=='/api/auth/status')throw deviceFail(403,'DEVICE_SCOPE_DENIED');
    if(isPasskeyPath(path)){
      const headers=new Headers();for(const[name,value]of Object.entries(req.headers))if(typeof value==='string')headers.set(name,value);
      const result=await passkeyRoute({path,method,headers,data:method==='POST'?await body(req):{},user:session(req),store:catalogDb,configuration:isHome(req)?null:passkeyConfiguration(PUBLIC_ORIGIN||`http://${req.headers.host}`,authSecret,androidPasskeyOrigins()),safeUser,limit:()=>limitLocalPasskeys(req.socket.remoteAddress||'unknown')});
      return json(res,result.status,result.body,result.cookies.length?{'Set-Cookie':result.cookies}:{});
    }
    if (path === '/api/auth/status' && method === 'GET') {const user=req.headers.authorization?session(req):await authenticationCore.actor(sessionToken(req));const setupRequired=!userCount();return json(res, 200, { setupRequired, ...(setupRequired&&setupKeyProblem()?{setupKeyHelp:setupKeyProblem()}:{}), ...(adminResetAvailable(req)?{adminReset:true}:{}), user: user ? safeUser(user) : null });}
    if (['/api/auth/setup', '/api/auth/login'].includes(path) && method === 'POST') return await authentication(req, res, path.split('/').at(-1));
    if (path === '/api/auth/admin-reset' && method === 'POST') return await adminReset(req, res);
    if (path === '/api/auth/logout' && method === 'POST') {
      const token = sessionToken(req);
      await authenticationCore.revoke(token);
      return json(res, 200, { ok: true }, { 'Set-Cookie': cookie('', 0, secureFor(req), browserCookieName(req)) });
    }
    const gallery=galleryRoute.exec(path);
    if(gallery){
      if(req.headers.authorization||(method!=='GET'&&!(method==='HEAD'&&gallery[5]==='thumbnail')))throw error(404,'This guest gallery is unavailable.');
      const token=/(?:^|;\s*)event_collect=([^;]+)/.exec(req.headers.cookie||'')?.[1];
      const result=await readGuestGallery(catalogDb,false,gallery,url,token,hash);
      if(result.page)return json(res,200,result.page);
      if(result.action==='thumbnail')return await mediaRequest(req,res,url,result.entry,'/thumbnail',true);
      return await download(req,res,result.entry,false,true);
    }
    const collect=guestRoute.exec(path);
    if(collect)return await guestVisitor(req,res,collect,{links:guestLinks,uploads,body:rawJson,json,cookie,validateName:nameOf});
    const publicMatch = /^\/api\/public\/([A-Za-z0-9_-]{43})(\/(?:download|thumbnail|media|playback|stream|unlock))?$/.exec(path);
    if(publicMatch)return await publicSharing(req,res,url,publicMatch);
    // Album links work signed out (to sign in or show an opted-in title) and signed in (to open or ask).
    const albumLink=/^\/api\/album-links\/([A-Za-z0-9_-]{43})(\/(?:requests|cover))?$/.exec(path);
    if(albumLink){
      const token=albumLink[1],action=albumLink[2]||'';
      if(action==='/cover'&&method==='GET'){
        const facts=await albumLinkPreview(albumLinkDeps(),token),cover=facts&&publicSharing.cover(facts.albumId);
        if(!cover)throw error(404,'This link has no preview.');
        url.searchParams.set('variant','library');return await mediaRequest(req,res,url,cover,'/thumbnail',true);
      }
      if(req.headers.authorization)throw error(403,'Open the album link in openBacky.');
      const viewer=await authenticationCore.actor(sessionToken(req));
      if(!action&&method==='GET')return json(res,200,await openAlbumLink(albumLinkDeps(),token,viewer));
      if(action==='/requests'&&method==='POST'){if(!viewer)throw error(401,'Sign in to ask for access.');return json(res,200,await requestAlbumAccess(albumLinkDeps(),token,viewer));}
      throw error(405,'Method not allowed.');
    }
    if (path.startsWith('/api/')) {
      const actor = req.headers.authorization?session(req):await authenticationCore.actor(sessionToken(req));
      if(actor&&!actor.kind)actor.kind='browser';
      if (!actor) throw error(401, 'Sign in to continue.');
      if(path==='/api/auth/password'&&method==='POST'){if(actor.kind==='device')throw deviceFail(403,'DEVICE_SCOPE_DENIED');return await newSession(await users.changePassword(actor,await body(req)),res);}
      if(actor.must_change_password)throw error(403,'Change your temporary password before accessing files.');
      assertDeviceRoute(actor,method,path);
      if(actor.kind==='device'&&url.searchParams.get('space')&&url.searchParams.get('space')!==actor.id)throw deviceFail(403,'DEVICE_SCOPE_DENIED');
      if(path==='/api/diagnostics/media'&&method==='POST'){
        if(actor.kind==='device')throw deviceFail(403,'DEVICE_SCOPE_DENIED');
        const events=mediaDiagnosticBatch(await body(req,4096));
        if(!allowMediaDiagnostics(actor.id))throw error(429,'Media diagnostic budget exceeded.');
        for(const item of events)console.info(JSON.stringify({event:'client_media_diagnostic',requestId,...item}));
        return json(res,202,{ok:true});
      }
      if(path==='/api/device-sessions/prepare'&&method==='POST'){
        const result=await prepareDeviceEnrollment(catalogDb,actor,await body(req),configuredOrigin(PUBLIC_ORIGIN,`http://${req.headers.host}`));
        audit(db,{actor:actor.id,space:actor.id,action:'POST /api/device-sessions/prepare',target:result.enrollment.id,requestId});
        return json(res,201,result);
      }
      if(path==='/api/device-sessions'&&method==='GET')return json(res,200,await listDeviceSessions(catalogDb,actor,nativePushCapability('self-hosted')));
      const deviceRevoke=/^\/api\/device-sessions\/([0-9a-f-]{36})$/.exec(path);
      if(deviceRevoke&&method==='DELETE'){
        const result=await revokeDeviceSession(catalogDb,actor,deviceRevoke[1]);
        audit(db,{actor:actor.id,space:actor.id,action:'DELETE /api/device-sessions/[id]',target:deviceRevoke[1],requestId});
        return json(res,200,result);
      }
      const devicePush=/^\/api\/device-sessions\/([0-9a-f-]{36})\/push$/.exec(path);
      if(devicePush&&method==='PUT')return json(res,200,await registerDevicePush(catalogDb,actor,devicePush[1],await body(req),process.env,'self-hosted'));
      if(devicePush&&method==='DELETE')return json(res,200,await unregisterDevicePush(catalogDb,actor,devicePush[1]));
      if(path==='/api/device-sync/destinations'&&method==='GET')return json(res,200,await listDeviceDestinations(catalogDb,actor,url));
      if(path==='/api/device-sync/matches/check'&&method==='POST'){
        const checks=matchingChecks(await body(req));const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in again.');
        const granted=new Map<string,unknown>();
        return json(res,200,await checkMatchingCopies(catalogDb,latest,checks,async entry=>{
          if(entry.connector_id&&!granted.has(entry.connector_id))granted.set(entry.connector_id,storage.assertConnector(entry.connector_id,latest.id));
          if(!entry.connector_id){if(!existsSync(join(BLOBS,entry.id)))throw error(404,'File data is unavailable.');const stat=statSync(join(BLOBS,entry.id));if(stat.size!==entry.size)throw error(404,'File data is unavailable.');return localFingerprintRevision(stat);}
          const object=await storage.multipart(entry.connector_id,'head',entry.object_key,entry.version_id);if(!object||object.ContentLength!==entry.size)throw error(404,'File data is unavailable.');return objectFingerprintRevision(object);
        },false,async rows=>{
          const current=session(req);if(!current||current.id!==latest.id)throw error(401,'Sign in again.');
          for(const row of rows){authorize({actor:current,space:current.id,entry:row,action:'download'});storage.assertConnector(row.connector_id,current.id);}
        }));
      }
      if(path==='/api/device-sync/matches'&&method==='GET')return json(res,200,await listMatchingCopies(catalogDb,actor,url));
      if(method==='POST'&&(path==='/api/device-sync/target'||path==='/api/device-sync/album-item')){
        const data=await body(req),authorize=async()=>{const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in again.');};
        await authorize();
        const action=path.endsWith('/target')?resolveDeviceBackupTarget:addDeviceBackupAlbumItem;
        return json(res,200,await action(catalogDb,actor,data,{pageKey:async()=>now(),authorize}));
      }
      if(path.startsWith('/api/notifications')){
        if(method!=='GET'){const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');}
        return json(res,200,await notifications({all:async(sql,args=[])=>db.prepare(sql).all(...args),get:async(sql,args=[])=>db.prepare(sql).get(...args),run:async(sql,args=[])=>db.prepare(sql).run(...args)},url,method,actor,async(kind,id)=>{
          try{if(kind==='folder'){const entry=getEntry(id,actor.id);return{title:entry.name,path:'/library/'+id};}if(kind==='album'){const album=db.prepare('SELECT * FROM albums WHERE id=?').get(id);if(!album)return null;albums.permission(actor,album,'view');return{title:album.title,path:'/albums/'+id};}
          if(kind==='recipient-share'){const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users u ON u.id=r.owner AND u.disabled=0 WHERE r.id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(id,actor.id,now());if(!grant)return null;const resource=recipientResource(grant,null);return{title:resource.name,path:'/received/'+id};}}catch{return null;}return null;
        }));
      }
      const searchResult=searchResponse(url,method,catalogDb,actor);
      if(searchResult){const result=await searchResult;res.writeHead(result.status,Object.fromEntries(result.headers));return res.end(await result.text());}
      if(path==='/api/push'){const input=method==='POST'?await body(req):{},latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');const token=sessionToken(req);return json(res,200,await pushRoute(catalogDb,process.env,latest.id,hash(token||''),method,input));}
      if(path.startsWith('/api/organization/tags')){
        const input=method==='GET'?{}:await body(req),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Your session changed. Sign in again.');
        const result=await tagRoute({all:async(sql,args=[])=>db.prepare(sql).all(...args),get:async(sql,args=[])=>db.prepare(sql).get(...args),run:async(sql,args=[])=>db.prepare(sql).run(...args)},latest,url,method,input,async(albumId,entryId,action)=>{
          const current=session(req);if(!current||current.id!==actor.id)throw error(401,'Sign in to continue.');authorize({actor:current,space:current.id,action:'view'});
          if(albumId){const album=db.prepare('SELECT * FROM albums WHERE id=?').get(albumId);if(!album)throw error(404,'Album not found.');albums.permission(current,album,action);if(entryId){const entry=db.prepare('SELECT e.* FROM entries e JOIN album_items i ON i.entry_id=e.id WHERE i.album_id=? AND e.id=?').get(albumId,entryId);if(!albums.available(entry))throw error(404,'Album item is unavailable.');}}
          else if(entryId){const entry=db.prepare("SELECT * FROM entries WHERE id=? AND owner=? AND kind='file' AND deleted_at IS NULL").get(entryId,current.id);if(!entry)throw error(404,'File not found.');storage.assertConnector(entry.connector_id,current.id);}
        });if(result)return json(res,200,result);
      }
      if(path==='/api/profile'&&method==='PATCH')return json(res,200,{user:safeUser(users.updateProfile(actor,await body(req)))});
      // The route key only travels over the public address, never over a plain-HTTP home listener.
      if(path===HOME_ROUTES_PATH&&method==='GET'){
        if(isHome(req))throw error(404,'Not found.');
        if(!HOME)return json(res,200,{routes:[]});
        const subject=actor.kind==='device'?`device:${actor.deviceSessionId}`:sessionSubject(homeId.routeSecret,actor.id,hash(sessionToken(req)||''));
        return json(res,200,{instanceId:homeId.instanceId,subject,routeKey:subjectKey(homeId.routeSecret,subject),routes:HOME.origins});
      }
      if(path==='/api/release'&&method==='GET')return json(res,200,{edition:'self-hosted',version:RELEASE.version,...(actor.role==='ADMIN'?{update:availableUpdate(RELEASE.version,latestRelease)}:{})});
      if(path==='/api/entitlements'&&method==='GET')return json(res,200,{entitlements:entitlements()});
      if(path==='/api/entitlements'&&method==='PATCH'){users.admin(actor);const values=entitlementInput(await body(req));db.prepare(`INSERT INTO workspace_entitlements(workspace,definition_version,max_storage_bytes,max_upload_bytes,max_members,max_connectors,max_private_shares,updated,updated_by) VALUES('installation',?,?,?,?,?,?,?,?) ON CONFLICT(workspace) DO UPDATE SET definition_version=excluded.definition_version,max_storage_bytes=excluded.max_storage_bytes,max_upload_bytes=excluded.max_upload_bytes,max_members=excluded.max_members,max_connectors=excluded.max_connectors,max_private_shares=excluded.max_private_shares,updated=excluded.updated,updated_by=excluded.updated_by`).run(ENTITLEMENT_VERSION,values.max_storage_bytes,values.max_upload_bytes,values.max_members,values.max_connectors,values.max_private_shares,now(),actor.id);audit(db,{actor:actor.id,space:actor.id,action:'PATCH /api/entitlements',target:'installation',requestId});return json(res,200,{entitlements:entitlements()});}
      if(path==='/api/profile/avatar'&&method==='PUT'){const bytes=await avatarBytes(req),mime=avatarMime(bytes),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Your session changed. Sign in again.');const temporary=join(AVATARS,actor.id+'.upload'),target=join(AVATARS,actor.id);writeFileSync(temporary,bytes,{mode:0o600});renameSync(temporary,target);db.prepare('UPDATE users SET avatar_mime=?,avatar_version=avatar_version+1 WHERE id=?').run(mime,actor.id);return json(res,200,{user:safeUser(users.get(actor.id))});}
      if(path==='/api/profile/avatar'&&method==='DELETE'){const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Your session changed. Sign in again.');try{unlinkSync(join(AVATARS,actor.id));}catch(cause){if(cause.code!=='ENOENT')throw cause;}db.prepare('UPDATE users SET avatar_mime=NULL,avatar_version=avatar_version+1 WHERE id=?').run(actor.id);return json(res,200,{user:safeUser(users.get(actor.id))});}
      const avatarMatch=/^\/api\/avatars\/([a-f0-9-]{36})$/.exec(path);if(avatarMatch&&method==='GET'){const stamp=now(),targetId=avatarMatch[1],maySee=targetId===actor.id||actor.role==='ADMIN'||db.prepare('SELECT 1 FROM recipient_shares WHERE ((owner=? AND recipient=?) OR (owner=? AND recipient=?)) AND (expires_at IS NULL OR expires_at>?)').get(targetId,actor.id,actor.id,targetId,stamp)||db.prepare(albumAvatarAccessSQL).get(actor.id,actor.id,actor.id,stamp,targetId,targetId,targetId,stamp);if(!maySee)throw error(404,'Avatar not found.');const target=users.active(targetId),file=join(AVATARS,target.id);if(!target.avatar_mime||!existsSync(file))throw error(404,'Avatar not found.');res.writeHead(200,{'Content-Type':target.avatar_mime,'Content-Length':statSync(file).size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return createReadStream(file).pipe(res);}
      if(path==='/api/recipients'&&method==='GET')return json(res,200,await recipientDirectory(catalogDb,actor,url));
      if(path==='/api/contacts'&&method==='POST'){const data=await body(req),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in again.');return json(res,200,await saveAccountContact(catalogDb,actor,data.recipientId));}
      const contactMatch=/^\/api\/contacts\/([a-f0-9-]{36})$/.exec(path);if(contactMatch&&method==='DELETE'){await body(req);const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in again.');return json(res,200,await removeAccountContact(catalogDb,actor,contactMatch[1]));}
      const recipientAvatar=/^\/api\/recipient-avatars\/([a-f0-9-]{36})$/.exec(path);if(recipientAvatar&&method==='GET'){if(!await recipientAvatarAllowed(catalogDb,actor,url,recipientAvatar[1]))throw error(404,'Avatar not found.');const target=users.active(recipientAvatar[1]),file=join(AVATARS,target.id);if(!target.avatar_mime||!existsSync(file))throw error(404,'Avatar not found.');res.writeHead(200,{'Content-Type':target.avatar_mime,'Content-Length':statSync(file).size,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return createReadStream(file).pipe(res);}
      const folderAccess=/^\/api\/(?:folders|files)\/([a-f0-9-]{36})\/(access|guests)$/.exec(path);if(folderAccess){const guestKind=path.startsWith('/api/files/')?'file':'folder',folder=getEntry(folderAccess[1],actor.id);if(folder.kind!==guestKind)throw error(404,guestKind==='file'?'File not found.':'Folder not found.');if(folderAccess[2]==='guests')throw error(503,'Email-only invitations require hosted email delivery.');if(method!=='GET')throw error(405,'Method not allowed.');const stamp=now(),recipients=db.prepare('SELECT r.id,r.recipient,r.allow_download,r.permission,r.expires_at,r.created,(SELECT username FROM users WHERE id=r.invited_by) invited_by_username,(SELECT display_name FROM users WHERE id=r.invited_by) invited_by_name,u.display_name,u.username,u.avatar_version,u.email,u.avatar_mime FROM recipient_shares r JOIN users u ON u.id=r.recipient AND u.disabled=0 WHERE r.entry_id=? AND r.owner=? ORDER BY r.created,r.id').all(folder.id,actor.id).map(item=>({...recipientPublicIdentity(item),household:true,status:item.expires_at!==null&&item.expires_at<=stamp?'expired':'active'}));return json(res,200,{recipients,guests:[],canManageExternal:true});}
      const inheritedFile=/^\/api\/files\/([a-f0-9-]{36})\/inherited-access$/.exec(path);if(inheritedFile&&method==='GET'){const file=getEntry(inheritedFile[1],actor.id);if(file.kind!=='file')throw error(404,'File not found.');return json(res,200,{shares:inheritedFileShares(file,actor.id).map(share=>({...share,household:true}))});}
      if(path==='/api/library-feed/months'&&method==='GET')return json(res,200,await libraryFeedMonths(catalogDb,actor,url));
      if(path==='/api/library-feed'&&method==='GET'){const result=await libraryFeed(catalogDb,actor,url);return json(res,200,{...result,entries:result.entries.map(entry=>{const info=media.info(entry);return {...entry,preview_kind:info.kind,thumbnail_status:info.status};})});}
      if(path.startsWith('/api/pinned-folders')){const result=await pinnedFolderRoute(catalogDb,actor,path,method);if(result)return json(res,200,result);}
      if(path==='/api/library-shares'&&method==='GET')return json(res,200,await libraryShares(catalogDb,actor,url));
      // Everything this account shares, and every way it is shared, for the Shared page.
      if(path==='/api/sharing/overview'&&method==='GET'){if(actor.kind==='device')throw deviceFail(403,'DEVICE_SCOPE_DENIED');return json(res,200,await sharingOverview(catalogDb,actor,false,now()));}
      if(path==='/api/recipient-shares'&&method==='GET'){const received=url.searchParams.get('direction')==='received',stamp=now(),result=page(db,{table:'recipient_shares',where:(received?'recipient=? AND (expires_at IS NULL OR expires_at>?)':'owner=?')+" AND EXISTS(SELECT 1 FROM users o WHERE o.id=recipient_shares.owner AND o.disabled=0) AND (album_id IS NOT NULL OR EXISTS(SELECT 1 FROM entries e WHERE e.id=recipient_shares.entry_id AND e.owner=recipient_shares.owner AND e.deleted_at IS NULL AND "+entryAvailableSQL('e')+"))",params:received?[actor.id,stamp]:[actor.id],url,scope:'recipient-shares:'+actor.id+':'+received,direction:'DESC'});return json(res,200,{shares:result.items.map(grant=>{const resource=recipientResource(grant,null),identity=db.prepare('SELECT id,display_name,username,avatar_version'+(received?'':',email,avatar_mime')+' FROM users WHERE id=?').get(received?grant.owner:grant.recipient),person={...(received?identity:recipientPublicIdentity(identity)),household:true};return{...grant,...recipientSafe(resource),id:grant.id,resourceId:resource.id,person,status:grant.expires_at!==null&&grant.expires_at<=stamp?'expired':'active'};}),nextCursor:result.nextCursor});}
      if(path==='/api/recipient-shares'&&method==='POST'){const data=await body(req),recipient=typeof data.recipientId==='string'?db.prepare('SELECT * FROM users WHERE id=? AND disabled=0').get(data.recipientId):db.prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE AND disabled=0').get(username(data.username));if(!recipient)throw error(404,'OpenBacky account not found.');if(recipient.id===actor.id)throw error(400,'Choose another person.');let entry=null,album=null;if(data.albumId){album=db.prepare('SELECT * FROM albums WHERE id=?').get(data.albumId);if(!album)throw error(404,'Album not found.');albums.permission(actor,album,'share-external');}else entry=getEntry(data.entryId,actor.id);if(data.allowDownload!==undefined&&typeof data.allowDownload!=='boolean')throw error(400,'Choose whether downloads are allowed.');const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Your session changed. Sign in again.');if(album){albums.permission(latest,album,'share-external');if(recipient.id===album.owner)throw error(400,'The album owner already has access.');}if(db.prepare('SELECT COUNT(*) n FROM recipient_shares WHERE owner=?').get(album?.owner||latest.id).n>=entitlements().maxPrivateShares)throw error(409,'Private share limit reached. Revoke an existing private share to continue.');if(entry?.kind==='file'&&inheritedFileShares(entry,actor.id).some(share=>share.recipient===recipient.id))throw error(409,'This person already has access through a shared folder.');const id=randomUUID(),created=now(),expiresAt=recipientExpiry(data.hours??0,created,true);try{db.prepare('INSERT INTO recipient_shares(id,owner,recipient,entry_id,album_id,allow_download,created,page_key,permission,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,album?.owner||actor.id,recipient.id,entry?.id||null,album?.id||null,data.allowDownload===false?0:1,created,created,folderPermission(data.permission,entry?.kind||'album'),expiresAt);}catch(cause){if(String(cause).includes('UNIQUE'))throw error(409,'This item is already shared with that person.');throw cause;}audit(db,{actor:actor.id,space:album?.owner||actor.id,action:'POST /api/recipient-shares',target:id,requestId});return json(res,201,{id,expiresAt});}
      const folderPeopleMatch=/^\/api\/received\/([a-f0-9-]{36})\/people$/.exec(path);if(folderPeopleMatch){const input=method==='PUT'?await body(req):{},latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');const result=await folderPeople(catalogDb,latest,folderPeopleMatch[1],method,input,entitlements().maxPrivateShares);if(method==='PUT')audit(db,{actor:latest.id,space:result.owner,action:'PUT /api/received/[share]/people',target:folderPeopleMatch[1],requestId});return json(res,200,result);}
      const recipientShare=/^\/api\/recipient-shares\/([a-f0-9-]{36})$/.exec(path);if(recipientShare&&method==='PATCH'){const data=await body(req),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');const grant=db.prepare('SELECT r.*,e.kind FROM recipient_shares r LEFT JOIN entries e ON e.id=r.entry_id WHERE r.id=?').get(recipientShare[1]);if(!grant)throw error(404,'Private share not found.');if(grant.album_id){const album=db.prepare('SELECT * FROM albums WHERE id=? AND owner=?').get(grant.album_id,grant.owner);if(!album)throw error(404,'Album not found.');albums.permission(latest,album,'share-external');}else if(grant.owner!==latest.id)throw error(404,'Private share not found.');const permission=folderPermission(data.permission===undefined?grant.permission:data.permission,grant.kind||'album');if(data.allowDownload!==undefined&&typeof data.allowDownload!=='boolean')throw error(400,'Choose whether downloads are allowed.');const expiresAt=data.hours===undefined?grant.expires_at:recipientExpiry(data.hours,now(),true);db.prepare('UPDATE recipient_shares SET permission=?,allow_download=?,expires_at=? WHERE id=? AND owner=?').run(permission,data.allowDownload===undefined?grant.allow_download:Number(data.allowDownload),expiresAt,grant.id,grant.owner);audit(db,{actor:latest.id,space:grant.owner,action:'PATCH /api/recipient-shares/[share]',target:grant.id,requestId});return json(res,200,{ok:true,expiresAt});}if(recipientShare&&method==='DELETE'){const latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');const grant=db.prepare('SELECT * FROM recipient_shares WHERE id=?').get(recipientShare[1]);if(!grant)throw error(404,'Private share not found.');if(grant.album_id){const album=db.prepare('SELECT * FROM albums WHERE id=? AND owner=?').get(grant.album_id,grant.owner);if(!album)throw error(404,'Album not found.');albums.permission(latest,album,'share-external');}else if(grant.owner!==latest.id)throw error(404,'Private share not found.');const result=db.prepare('DELETE FROM recipient_shares WHERE id=? AND owner=?').run(grant.id,grant.owner);if(!result.changes)throw error(404,'Private share not found.');audit(db,{actor:latest.id,space:grant.owner,action:'DELETE /api/recipient-shares/[share]',target:recipientShare[1],requestId});return json(res,200,{ok:true});}
      const receivedAlbumRoute=/^\/api\/received\/([a-f0-9-]{36})\/(uploaders|tags|candidates|items)$/.exec(path);
      if(receivedAlbumRoute){const [,id,action]=receivedAlbumRoute;
        if(action==='items'&&method==='POST'){const input=await body(req),latest=session(req);if(!latest||latest.id!==actor.id||latest.kind==='device')throw error(401,'Sign in to continue.');const token=sessionToken(req)||'';const result=await addReceivedAlbumItem(catalogDb,latest,id,input,false,receivedAlbumSessionGuard(latest,hash(token)));audit(db,{actor:latest.id,space:latest.id,action:'POST /api/received/[share]/items',target:input.entryId,requestId});return json(res,200,result);}
        if(method!=='GET'||action==='items')throw error(405,'Method not allowed.');return json(res,200,action==='candidates'?await receivedAlbumCandidates(catalogDb,actor,id,url):await receivedAlbumBrowse(catalogDb,actor,id,url,false,action));
      }
      const folderItem=/^\/api\/received\/([a-f0-9-]{36})\/items\/([a-f0-9-]{36})$/.exec(path);
      if(folderItem&&['DELETE','PATCH'].includes(method)){
        const input=method==='PATCH'?await body(req):{},latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');if(method==='DELETE'&&db.prepare('SELECT 1 FROM recipient_shares WHERE id=? AND album_id IS NOT NULL').get(folderItem[1])&&await removeReceivedAlbumReference(catalogDb,latest,folderItem[1],folderItem[2],receivedAlbumSessionGuard(latest,hash(sessionToken(req)||''))))return json(res,200,{ok:true});const albumContribution=db.prepare("SELECT r.*,e.id entry_id FROM recipient_shares r JOIN albums a ON a.id=r.album_id AND a.owner=r.owner AND a.archived=0 JOIN album_items i ON i.album_id=a.id AND i.entry_id=? AND i.contributor=r.recipient JOIN entries e ON e.id=i.entry_id AND e.owner=r.owner AND e.contributed_by=r.recipient AND e.deleted_at IS NULL WHERE r.id=? AND r.recipient=? AND r.permission='CONTRIBUTE' AND (r.expires_at IS NULL OR r.expires_at>?)").get(folderItem[2],folderItem[1],latest.id,now());if(albumContribution){if(method!=='DELETE')throw error(403,'External album contributors can remove only their own uploads.');db.transaction(()=>{db.prepare('DELETE FROM album_items WHERE album_id=? AND entry_id=?').run(albumContribution.album_id,albumContribution.entry_id);db.prepare('UPDATE entries SET deleted_at=?,trash_root=? WHERE id=? AND owner=?').run(now(),albumContribution.entry_id,albumContribution.entry_id,albumContribution.owner);db.prepare('DELETE FROM shares WHERE entry_id=?').run(albumContribution.entry_id);})();audit(db,{actor:latest.id,space:albumContribution.owner,action:'DELETE /api/received/[share]/items/[entry]',target:albumContribution.entry_id,requestId});return json(res,200,{ok:true});}const {grant,entry}=await sharedFolder(catalogDb,latest,folderItem[1],folderItem[2],true);if(entry.kind!=='file')throw error(400,'Manage individual files in this shared folder.');
        if(method==='DELETE'){if(grant.permission!=='MANAGE'&&(entry.contributed_by!==latest.id||entry.contribution_root!==grant.entry_id))throw error(403,'You can only remove your own contributions.');trash.remove(entry);}
        else{if(grant.permission!=='MANAGE')throw error(403,'Managing this folder requires manager access.');const destination=Object.hasOwn(input,'parent')?(await sharedFolder(catalogDb,latest,grant.id,input.parent,true)).entry:null;if(destination&&destination.kind!=='folder')throw error(400,'Choose a destination folder.');db.prepare('UPDATE entries SET name=?,parent=?,modified=? WHERE id=?').run(input.name===undefined?entry.name:nameOf(input.name),destination?.id||entry.parent,now(),entry.id);}
        audit(db,{actor:latest.id,space:grant.owner,action:method+' /api/received/[share]/items/[entry]',target:entry.id,requestId});return json(res,200,{ok:true});
      }
      const receivedMatch=/^\/api\/received\/([a-f0-9-]{36})(\/(?:download|thumbnail|media|playback|stream|save))?$/.exec(path);if(receivedMatch&&(['GET','HEAD'].includes(method)||(method==='POST'&&receivedMatch[2]==='/save'))){if(receivedMatch[2]==='/save'){const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND (r.expires_at IS NULL OR r.expires_at>?)').get(receivedMatch[1],actor.id,now());if(!grant||!grant.allow_download)throw error(403,'Saving is not allowed for this share.');const data=await body(req),latest=session(req),fresh=latest&&db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND r.allow_download=1 AND (r.expires_at IS NULL OR r.expires_at>?)').get(grant.id,latest.id,now());if(!fresh)throw error(403,'This share expired, was revoked, or saving was disabled.');const source=recipientResource(fresh,typeof data.entryId==='string'?data.entryId:null);if(source.kind!=='file')throw error(400,'Save individual files from this collection.');const targetParent=parentOf(data.parent,latest.id),parentEntry=targetParent?getEntry(targetParent,latest.id):null,targetConnector=storage.assertConnector(parentEntry?parentEntry.connector_id:data.connectorId||null,latest.id),name=Object.hasOwn(data,'name')?nameOf(data.name):source.name;if(!targetConnector&&used(latest.id)+(reservations.get(latest.id)||0)+source.size>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');const saved=await copyEntryTree(source,targetConnector,targetParent,latest.id,name,{beforeCommit(){const current=session(req),grant=current&&db.prepare('SELECT * FROM recipient_shares WHERE id=? AND recipient=? AND allow_download=1 AND (expires_at IS NULL OR expires_at>?)').get(fresh.id,current.id,now());if(!current||current.id!==latest.id||!grant)throw error(403,'This share expired, was revoked, or saving was disabled.');recipientResource(grant,source.id);}});audit(db,{actor:latest.id,space:latest.id,action:'POST /api/received/[share]/save',target:saved.id,requestId});return json(res,201,{entry:saved});}return await recipientAccess(req,res,url,actor,receivedMatch[1],receivedMatch[2]||'');}
      const receivedSocial=/^\/api\/received\/([a-f0-9-]{36})\/(favourite|reactions)$/.exec(path);if(receivedSocial&&['GET','PUT','DELETE'].includes(method))return await recipientSocial(req,res,url,actor,receivedSocial[1],receivedSocial[2]);
      if(path==='/api/highlights'&&method==='GET')return json(res,200,await albumVideos.playlist(actor,url.searchParams.get('after'),url.searchParams.get('covers')));
      // One album's highlight story: its photos, for the owner and members the owner shares it with.
      const highlightMatch=highlightPath.exec(path);if(highlightMatch&&method==='GET')return json(res,200,await albumVideos.highlight(actor,highlightMatch[1]));
      const filmMatch=filmPath.exec(path);
      if(filmMatch){
        const data=method==='POST'?await body(req):{},latest=session(req);
        if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');
        const offset=Math.max(0,Math.min(1000000,Number(url.searchParams.get('offset'))||0));
        const range=req.headers.range;
        const result=await albumVideos.route(latest,filmMatch,method,data,Math.floor(offset),url.searchParams.get('status')==='1',Number(url.searchParams.get('part')||0),method==='GET'&&(!range||/^bytes=0-/.test(range)));
        if(result.asset){
          // Members may save the original only when their own grant or share allows downloads.
          if(url.searchParams.has('download')&&!result.download)throw error(403,'Downloads are turned off for this album.');
          return await albumVideos.play(req,res,result.asset,url.searchParams.has('download'),result.title);
        }
        albumVideos.wake();return json(res,200,result);
      }
      const guestManager=/^\/api\/albums\/([a-f0-9-]{36})\/event$/.exec(path);
      if(guestManager){
        if(!['GET','POST'].includes(method))throw error(405,'Method not allowed.');
        const input=method==='POST'?await body(req):null,latest=session(req);
        if(!latest||latest.id!==actor.id||latest.must_change_password)throw error(403,'Sign in again.');
        if(input){auditActor=latest.id;auditAction='POST /api/albums/[album]/event';auditTarget=guestManager[1];}
        return json(res,200,guestLinks.manage(guestManager[1],latest,input));
      }
      if(path==='/api/albums')return await albums.handle(req,res,url,actor,null);
      const albumMatch=/^\/api\/albums\/([a-f0-9-]{36})(?:\/(grants|links|items|order|reactions|candidates|uploaders|member-link|access-requests)(?:\/([a-f0-9-]{36})(?:\/(download|thumbnail|media|playback|stream|favourite|copy|replace))?)?)?$/.exec(path);
      if(albumMatch){if(albumMatch[2]==='order'&&method==='POST'){auditAction='POST /api/albums/[album]/order';auditActor=actor.id;auditSpace=actor.id;auditTarget=albumMatch[3]||albumMatch[1];}if(albumMatch[2]==='items'&&albumMatch[4]==='copy'&&method==='POST'){auditAction='POST /api/albums/[album]/items/[entry]/copy';auditActor=actor.id;auditSpace=actor.id;auditTarget=albumMatch[3];}return await albums.handle(req,res,url,actor,albumMatch);}
      if(path==='/api/users'&&method==='GET'){users.admin(actor);const result=page(db,{table:'users',url,scope:'users:'+actor.id,columns:'id,created'});return json(res,200,{users:users.list(actor,result.items.map(i=>i.id)),nextCursor:result.nextCursor,capacity:users.capacity()});}
      if(path==='/api/users'&&method==='POST')return json(res,201,await users.create(actor,await body(req)));
      const userMatch=/^\/api\/users\/([a-f0-9-]{36})(\/reset-password)?$/.exec(path);
      if(userMatch){
        if(userMatch[2]&&method==='POST')return json(res,200,await users.reset(actor,userMatch[1]));
        if(!userMatch[2]&&method==='PATCH')return json(res,200,users.update(actor,userMatch[1],await body(req)));
        if(!userMatch[2]&&method==='DELETE')return json(res,200,users.remove(actor,userMatch[1]));
      }
      let user=actor;
      const space=url.searchParams.get('space');
      if(space&&space!==actor.id){if(actor.kind==='device')throw deviceFail(403,'DEVICE_SCOPE_DENIED');users.admin(actor);user=users.get(space);}
      authorize({actor,space:user.id,action:['GET','HEAD'].includes(method)?'view':'write'});
      auditSpace=user.id;
      user={...user,accessActor:actor.id};
      if(path==='/api/activity'&&method==='GET'){const result=page(db,{table:'activity',where:actor.role==='ADMIN'&&url.searchParams.get('all')==='1'?'1=1':'space=?',params:actor.role==='ADMIN'&&url.searchParams.get('all')==='1'?[]:[user.id],url,scope:'activity:'+actor.id+':'+user.id+':'+url.searchParams.get('all'),key:'id',direction:'DESC'});const names=db.prepare(`SELECT COALESCE(e.name,b.title) target_name FROM activity a ${activityNameJoins()} WHERE a.id=?`);return json(res,200,{events:result.items.map(event=>({...event,...names.get(event.id)})),nextCursor:result.nextCursor});}
      if(path==='/api/trash'&&method==='GET'){const result=page(db,{table:'entries',where:'owner=? AND deleted_at IS NOT NULL AND id=trash_root',params:[user.id],url,scope:'trash:'+user.id});return json(res,200,{entries:result.items.map(withoutUploader),nextCursor:result.nextCursor,retentionDays:trash.retentionDays});}
      if(path==='/api/trash'&&method==='DELETE'){const entries=db.prepare('SELECT * FROM entries WHERE owner=? AND deleted_at IS NOT NULL AND id=trash_root').all(user.id);for(const entry of entries){storage.assertConnector(entry.connector_id,actor.id);authorize({actor,space:user.id,entry,action:'purge'});}for(const entry of entries)trash.purge(entry);return json(res,200,{ok:true,deleted:entries.length});}
      const trashMatch=/^\/api\/trash\/([a-f0-9-]{36})(\/restore)?$/.exec(path);
      if(trashMatch){const entry=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NOT NULL').get(trashMatch[1],user.id);if(!entry)throw error(404,'Trashed item not found.');storage.assertConnector(entry.connector_id,actor.id);authorize({actor,space:user.id,entry,action:trashMatch[2]?'restore':'purge'});if(trashMatch[2]&&method==='POST'){trash.restore(entry);return json(res,200,{ok:true});}if(!trashMatch[2]&&method==='DELETE'){trash.purge(entry);return json(res,200,{ok:true});}}
      if(path==='/api/operations'&&method==='GET'){
        users.admin(actor);
        const failures=page(db,{table:"(SELECT e.id,e.page_key,m.entry_id,m.attempts,m.error,m.next_attempt,e.name FROM media_jobs m JOIN entries e ON e.id=m.entry_id WHERE (m.status='failed' OR (m.status='thumbnail_ready' AND m.error IS NOT NULL AND m.attempts>=3)) AND e.deleted_at IS NULL)",url,scope:'preview-failures:'+actor.id});
        return json(res,200,{schema:SCHEMA_VERSION,previews:db.prepare('SELECT status,COUNT(*) AS count FROM media_jobs GROUP BY status').all(),previewItems:db.prepare("SELECT m.entry_id,m.status,m.attempts,m.error,e.modified AS updated,e.name FROM media_jobs m JOIN entries e ON e.id=m.entry_id WHERE m.status NOT IN ('ready','evicted') AND e.deleted_at IS NULL ORDER BY e.modified DESC LIMIT 100").all(),previewFailures:failures.items.map(({id,page_key,...failure})=>failure),previewNextCursor:failures.nextCursor,remoteFailures:db.prepare('SELECT id,attempts,next_attempt,error FROM pending_objects WHERE error IS NOT NULL LIMIT 100').all(),remoteCleanup:db.prepare('SELECT COUNT(*) AS count FROM pending_objects').get().count,localCleanupCount:db.prepare('SELECT COUNT(*) AS count FROM local_cleanup').get().count,localCleanup:db.prepare('SELECT * FROM local_cleanup LIMIT 100').all(),uploadFailures:db.prepare('SELECT id,cleanup_attempts AS attempts,cleanup_next_attempt AS next_attempt,cleanup_error AS error FROM upload_sessions WHERE cleanup_error IS NOT NULL LIMIT 100').all(),expiredUploads:db.prepare("SELECT COUNT(*) AS count FROM upload_sessions WHERE expires<? AND status!='complete'").get(now()).count,trashed:db.prepare('SELECT COUNT(*) AS count FROM entries WHERE deleted_at IS NOT NULL').get().count});}
      if(path==='/api/operations/previews/retry-failed'&&method==='POST'){
        users.admin(actor);auditAction='POST /api/operations/previews/retry-failed';auditActor=actor.id;
        const entries=db.prepare("SELECT e.* FROM media_jobs m JOIN entries e ON e.id=m.entry_id WHERE e.deleted_at IS NULL AND (m.status='failed' OR (m.status='thumbnail_ready' AND m.error IS NOT NULL AND m.attempts>=3)) ORDER BY m.entry_id LIMIT 20").all();
        let queued=0,skipped=0;
        for(const entry of entries){try{storage.assertConnector(entry.connector_id,actor.id);authorize({actor,space:entry.owner,entry,action:'write'});media.retry(entry);queued++;}catch{skipped++;}}
        return json(res,202,{queued,skipped,limit:20});
      }
      const previewRetry=/^\/api\/operations\/previews\/([a-f0-9-]{36})\/retry$/.exec(path);
      if(previewRetry&&method==='POST'){
        auditAction='POST /api/operations/previews/[entry]/retry';auditActor=actor.id;auditTarget=previewRetry[1];
        users.admin(actor);const entry=db.prepare('SELECT * FROM entries WHERE id=? AND deleted_at IS NULL').get(previewRetry[1]);if(!entry)throw error(404,'File not found.');
        auditSpace=entry.owner;storage.assertConnector(entry.connector_id,actor.id);authorize({actor,space:entry.owner,entry,action:'write'});media.retry(entry);return json(res,202,{ok:true});
      }
      if(path==='/api/operations/retry'&&method==='POST'){users.admin(actor);db.prepare('UPDATE local_cleanup SET attempts=0,error=NULL').run();trash.cleanup();await storage.cleanup(true);await uploads.retryCleanup();return json(res,200,{ok:true});}
      if(path.startsWith('/api/connectors')&&method!=='GET')users.admin(actor);
      if(path==='/api/batches'&&method==='GET'){const rows=db.prepare(listFileOperations()).all(user.id);for(const row of rows.filter(row=>['pending','running'].includes(row.status)))scheduleBatch(row.id);return json(res,200,{batches:rows.map(row=>safeBatch(row,db.prepare("SELECT entry_id,status,error FROM batch_items WHERE batch_id=? AND status='failed' ORDER BY position LIMIT 20").all(row.id)))});}
      if(path==='/api/batches'&&method==='POST'){
        const data=await body(req);
        if(data.sourceShare){
          const entryIds=Array.isArray(data.entryIds)?data.entryIds:[];if(!entryIds.length||entryIds.length>100||new Set(entryIds).size!==entryIds.length)throw error(400,'Choose 1–100 unique files.');
          const grant=db.prepare('SELECT r.* FROM recipient_shares r JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND r.allow_download=1 AND (r.expires_at IS NULL OR r.expires_at>?)').get(String(data.sourceShare),user.id,now());if(!grant)throw error(403,'The share expired, was revoked, or saving was disabled.');
          const entries=entryIds.map(entryId=>recipientResource(grant,String(entryId)));if(entries.some(entry=>entry.kind!=='file'))throw error(400,'Save individual files from this collection.');
          const targetParent=parentOf(data.parent,user.id),parentEntry=targetParent?getEntry(targetParent,user.id):null,connectorId=storage.assertConnector(parentEntry?parentEntry.connector_id:data.connectorId,user.accessActor||user.id),reserved=connectorId?0:entries.reduce((total,entry)=>total+Number(entry.size||0),0),id=randomUUID(),stamp=now();
          db.exec('BEGIN IMMEDIATE');try{const pendingUploads=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(user.id,stamp).n,pendingBatches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(user.id).n;if(reserved&&used(user.id)+pendingUploads+pendingBatches+(reservations.get(user.id)||0)+reserved>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');db.prepare("INSERT INTO batch_operations(id,owner,kind,destination_parent,destination_connector,status,total,created,updated,source_share,reserved_bytes) VALUES(?,?,?,?,?,'pending',?,?,?,?,?)").run(id,user.id,'copy',targetParent,connectorId,entries.length,stamp,stamp,grant.id,reserved);const insert=db.prepare("INSERT INTO batch_items(batch_id,entry_id,source_modified,status,position,updated,requested_name) VALUES(?,?,?,'pending',?,?,?)");entries.forEach((entry,index)=>insert.run(id,entry.id,entry.modified,index,stamp,index===0&&typeof data.name==='string'?nameOf(data.name):null));db.exec('COMMIT');}catch(cause){db.exec('ROLLBACK');throw cause;}
          scheduleBatch(id);return json(res,202,{batch:{id,status:'pending',kind:'copy',total:entries.length,completed:0,failed:0}});
        }
      }
      if(path==='/api/batches'&&method==='POST'){
        const data=await body(req),kind=String(data.kind),entryIds=Array.isArray(data.entryIds)?data.entryIds:[];
        if(!['move','copy'].includes(kind)||!entryIds.length||entryIds.length>100||new Set(entryIds).size!==entryIds.length)throw error(400,'Choose 1–100 unique files and a supported operation.');
        const targetParent=parentOf(data.parent,user.id),parentEntry=targetParent?getEntry(targetParent,user.id):null,connectorId=storage.assertConnector(parentEntry?parentEntry.connector_id:data.connectorId,user.accessActor||user.id),entries=entryIds.map(entryId=>getEntry(String(entryId),user.id));
        if(entries.some(entry=>entry.kind!=='file'))throw error(400,'Batch operations currently support files only.');
        if(entries.some(entry=>!entryAvailable(db,entry)))throw error(403,'The source file is no longer available.');
        const id=randomUUID(),stamp=now(),reserved=!connectorId&&kind==='copy'?entries.reduce((sum,entry)=>sum+Number(entry.size||0),0):0;
        db.transaction(()=>{
          const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(user.id,stamp).n,batches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND status IN ('pending','running')").get(user.id).n;
          if(reserved&&used(user.id)+pending+batches+(reservations.get(user.id)||0)+reserved>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');
          db.prepare("INSERT INTO batch_operations(id,owner,kind,destination_parent,destination_connector,status,total,created,updated,reserved_bytes) VALUES(?,?,?,?,?,'pending',?,?,?,?)").run(id,user.id,kind,targetParent,connectorId,entries.length,stamp,stamp,reserved);
          const insert=db.prepare("INSERT INTO batch_items(batch_id,entry_id,source_modified,status,position,updated) VALUES(?,?,?,'pending',?,?)");entries.forEach((entry,index)=>insert.run(id,entry.id,entry.modified,index,stamp));
        })();scheduleBatch(id);return json(res,202,{batch:{id,status:'pending',kind,total:entries.length,completed:0,failed:0}});
      }
      const batchMatch=/^\/api\/batches\/([a-f0-9-]{36})\/(cancel|retry)$/.exec(path);if(batchMatch&&method==='POST'){const operation=db.prepare('SELECT * FROM batch_operations WHERE id=? AND owner=?').get(batchMatch[1],user.id);if(!operation)throw error(404,'Batch operation not found.');if(batchMatch[2]==='cancel')db.prepare("UPDATE batch_operations SET cancel_requested=1,updated=? WHERE id=? AND status IN ('pending','running')").run(now(),operation.id);else{if(['pending','running'].includes(operation.status)||runningBatches.has(operation.id))throw error(409,'Wait for this operation to finish before retrying.');db.exec('BEGIN IMMEDIATE');try{const stamp=now(),reserved=!operation.destination_connector&&operation.kind==='copy'?db.prepare("SELECT COALESCE(SUM(e.size),0) n FROM batch_items i JOIN entries e ON e.id=i.entry_id WHERE i.batch_id=? AND i.status='failed'").get(operation.id).n:0,pendingUploads=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(user.id,stamp).n,pendingBatches=db.prepare("SELECT COALESCE(SUM(reserved_bytes),0) n FROM batch_operations WHERE owner=? AND destination_connector IS NULL AND id!=? AND status IN ('pending','running')").get(user.id,operation.id).n;if(reserved&&used(user.id)+pendingUploads+pendingBatches+(reservations.get(user.id)||0)+reserved>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');db.prepare("UPDATE batch_operations SET status='pending',failed=0,cancel_requested=0,reserved_bytes=?,updated=? WHERE id=?").run(reserved,stamp,operation.id);db.prepare("UPDATE batch_items SET status='pending',error=NULL,updated=? WHERE batch_id=? AND status='failed'").run(stamp,operation.id);db.exec('COMMIT');}catch(cause){db.exec('ROLLBACK');throw cause;}scheduleBatch(operation.id);}return json(res,200,{ok:true});}
      if (path === '/api/connectors' && method === 'GET'){const result=page(db,{table:'connectors',where:actor.role==='ADMIN'?'1=1':'EXISTS(SELECT 1 FROM connector_access WHERE connector_id=connectors.id AND user_id=?)',params:actor.role==='ADMIN'?[]:[user.id],url,scope:'connectors:'+actor.id+':'+user.id,columns:'id,created'});return json(res,200,{connectors:storage.list(user.id,url.searchParams.get('manage')==='1',actor.id,result.items.map(i=>i.id)),nextCursor:result.nextCursor});}
      if (path === '/api/connectors/verify' && method === 'POST') return json(res, 200, await storage.verify(actor.id, await body(req)));
      if (path === '/api/connectors' && method === 'POST') {if(db.prepare('SELECT COUNT(*) n FROM connectors').get().n>=entitlements().maxConnectors)throw error(409,'Storage connection limit reached. Remove a connection to continue.');return json(res, 201, await storage.save(actor.id, await body(req)));}
      if (path === '/api/connectors/cleanup' && method === 'POST') { await storage.cleanup(true); return json(res, 200, {connectors:storage.list(user.id,url.searchParams.get('manage')==='1',actor.id)}); }
      const connectorMatch = /^\/api\/connectors\/([a-f0-9-]{36})(\/(check|credentials))?$/.exec(path);
      if (connectorMatch) {
        const id=connectorMatch[1];
        if (connectorMatch[3]==='check' && method==='POST') return json(res,200,await storage.check(actor.id,id));
        if (connectorMatch[3]==='credentials' && method==='POST') return json(res,200,await storage.save(actor.id,await body(req),id));
        if (!connectorMatch[2] && method==='DELETE') {storage.disconnect(actor.id,id);return json(res,200,{ok:true});}
      }
      if (path === '/api/storage' && method === 'GET') {
        const limits=entitlements(),usage=db.prepare("SELECT COALESCE(SUM(size),0)+COALESCE(SUM(edit_size),0) used,COALESCE(SUM(CASE WHEN connector_id IS NULL THEN size ELSE 0 END),0)+COALESCE(SUM(edit_size),0) managedUsed,COALESCE(SUM(CASE WHEN connector_id IS NOT NULL THEN size ELSE 0 END),0) connectedUsed FROM entries WHERE owner=? AND kind='file'").get(user.id);
        return json(res,200,{...usage,quota:limits.maxStorageBytes,maxUpload:limits.maxUploadBytes,files:db.prepare("SELECT COUNT(*) AS n FROM entries WHERE owner=? AND kind='file' AND deleted_at IS NULL").get(user.id).n});
      }
      if (path === '/api/entries' && method === 'GET') {
        const parent = parentOf(url.searchParams.get('parent'), user.id);
        const allLocations=!parent&&url.searchParams.get('connector')==='all';
        const connectorId = allLocations?null:connectorFor(parent, url.searchParams.get('connector'), user.id, user.accessActor||user.id);
        const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
        const recent = url.searchParams.get('view') === 'recent';
        const view = url.searchParams.get('view');
        const mediaView = view === 'media',documentsView=view==='documents';
        const type=url.searchParams.get('type'),favouritesOnly=url.searchParams.get('favourite')==='1',date=url.searchParams.get('date'),stamp="COALESCE(capture_time,modified,created)",dateWhere=date==='30d'?` AND ${stamp}>=?`:date==='year'?` AND ${stamp}>=? AND ${stamp}<?`:'';
        const filters=collectionFilters(url),extraWhere:string[]=[],extraParams:any[]=[];
        if(filters.fileType)extraWhere.push(fileTypeSQL(filters.fileType));
        if(allLocations){extraWhere.push(entryAvailableSQL('entries','?'));extraParams.push(user.accessActor||user.id);}
        if(filters.name){extraWhere.push('instr(lower(name),lower(?))>0');extraParams.push(filters.name);}
        if(filters.tag){extraWhere.push('EXISTS(SELECT 1 FROM entry_tags et JOIN tags t ON t.id=et.tag_id WHERE et.entry_id=entries.id AND t.id=? AND t.owner=? AND t.album_id IS NULL)');extraParams.push(filters.tag,user.id);}
        if(filters.favourite){extraWhere.push('EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND f.entry_id=entries.id)');extraParams.push(user.id);}
        libraryDateConditions(filters,extraWhere,extraParams);
        const filterWhere=(type==='image'?" AND (mime LIKE 'image/%' OR "+imageNameSQL+')':type==='video'?" AND (mime LIKE 'video/%' OR "+videoNameSQL+')':'')+(favouritesOnly?' AND EXISTS(SELECT 1 FROM entry_favourites f WHERE f.user_id=? AND f.entry_id=entries.id)':'')+dateWhere;
        const yearStart=new Date(new Date().getFullYear(),0,1).getTime(),dateParams=date==='30d'?[Date.now()-30*86400000]:date==='year'?[yearStart,new Date(new Date().getFullYear()+1,0,1).getTime()]:[];
        const mediaWhere=' AND '+libraryMediaSQL;
        const documentsWhere=' AND ('+documentFilesSQL+')';
        const result=page(db,{table:'entries',where:'owner=? '+(allLocations?'':'AND connector_id IS ? ')+'AND deleted_at IS NULL'+(q?' AND instr(lower(name),lower(?))>0'+(documentsView?documentsWhere+filterWhere+(parent?' AND parent IS ?':''):''):mediaView?mediaWhere+filterWhere+(parent?' AND parent IS ?':''):documentsView?documentsWhere+filterWhere+(parent?' AND parent IS ?':''):recent?" AND kind='file'"+filterWhere:' AND parent IS ?')+(extraWhere.length?' AND '+extraWhere.join(' AND '):''),params:[user.id,...(allLocations?[]:[connectorId]),...(q?[q,...(documentsView?[...(favouritesOnly?[user.id]:[]),...dateParams,...(parent?[parent]:[])]:[])]:mediaView?[...(favouritesOnly?[user.id]:[]),...dateParams,...(parent?[parent]:[])]:recent?[...(favouritesOnly?[user.id]:[]),...dateParams]:documentsView?[...(favouritesOnly?[user.id]:[]),...dateParams,...(parent?[parent]:[])]:[parent]),...extraParams],url,scope:JSON.stringify([user.id,allLocations?'all':connectorId,parent,q,recent,view,type,favouritesOnly,date,filters]),direction:recent||mediaView||documentsView?'DESC':'ASC',foldersFirst:view==='files',photoRuntime:mediaView?'self-hosted':undefined});
        const entries=result.items;
        const favourites=new Set(entries.length?db.prepare(`SELECT entry_id FROM entry_favourites WHERE user_id=? AND entry_id IN (${entries.map(()=>'?').join(',')})`).all(user.id,...entries.map(entry=>entry.id)).map(row=>row.entry_id):[]);
        const folderIds=entries.filter(entry=>entry.kind==='folder').map(entry=>entry.id);
        const folderStats=new Map<string,{total:number;media:number;other_files:number;total_size:number;cover_id:string|null}>();
        if(folderIds.length){
          const media=libraryMediaSQL;
          const rows=db.prepare(`SELECT parent,COUNT(*) AS total,SUM(CASE WHEN ${media} THEN 1 ELSE 0 END) AS media,SUM(CASE WHEN kind='file' AND NOT (${media}) THEN 1 ELSE 0 END) AS other_files,SUM(size) AS total_size,MAX(CASE WHEN ${media} THEN id END) AS cover_id FROM entries WHERE owner=? AND deleted_at IS NULL AND parent IN (${folderIds.map(()=>'?').join(',')}) GROUP BY parent`).all(user.id,...folderIds);
          for(const row of rows)folderStats.set(row.parent,{total:Number(row.total),media:Number(row.media),other_files:Number(row.other_files),total_size:Number(row.total_size),cover_id:row.cover_id||null});
        }
        const breadcrumbs = []; let cursor = parent;
        while (cursor) { const entry = getEntry(cursor, user.id); breadcrumbs.unshift({ id: entry.id, name: entry.name }); cursor = entry.parent; }
        return json(res, 200, { entries:entries.map(entry=>{const info=media.info(entry);return {...withoutUploader(entry),preview_kind:info.kind,thumbnail_status:info.status,favourite:favourites.has(entry.id),...(entry.kind==='folder'?{folder_stats:folderStats.get(entry.id)||{total:0,media:0,other_files:0,total_size:0,cover_id:null}}:{})};}), breadcrumbs, limit: result.limit,nextCursor:result.nextCursor });
      }
      if (path === '/api/folders' && method === 'GET') {
        const allLocations=url.searchParams.get('connector')==='all',connectorId=allLocations?null:storage.assertConnector(url.searchParams.get('connector'),actor.id);
        const result=page(db,{table:'entries',where:"owner=? "+(allLocations?'':'AND connector_id IS ? ')+"AND kind='folder' AND deleted_at IS NULL"+(allLocations?" AND "+entryAvailableSQL('entries','?'):''),params:[user.id,...(allLocations?[user.accessActor||user.id]:[connectorId])],url,scope:'folders:'+user.id+':'+(allLocations?'all':connectorId),columns:'id,parent,name,created,connector_id,keep_out_of_photos'});return json(res,200,{folders:result.items,nextCursor:result.nextCursor});
      }
      if (path === '/api/folders' && method === 'POST') {
        const data = await body(req), id = randomUUID();
        const parent=parentOf(data.parent,user.id), connectorId=connectorFor(parent,data.connectorId,user.id,actor.id);
        db.prepare('INSERT INTO entries(id,owner,parent,name,kind,size,mime,created,modified,connector_id) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, user.id, parent, nameOf(data.name), 'folder', 0, null, now(), now(), connectorId);
        return json(res, 201, { entry: withoutUploader(getEntry(id, user.id)) });
      }
      if(path==='/api/uploads'&&method==='GET'&&url.searchParams.get('library')==='pending'){
        if(actor.kind==='device'||url.searchParams.has('space'))throw error(403,'Open your own Library.');
        return json(res,200,{pending:db.prepare(pendingLibrarySQL('upload_sessions')).all(actor.id,now()),latest:db.prepare(latestLibraryUploadSQL('upload_sessions')).get(now(),actor.id)?.id??null});
      }
      if(path==='/api/uploads'&&method==='GET'){const items=uploads.list(user.id,actor.id);return json(res,200,{uploads:actor.kind==='device'?items.filter(item=>!item.albumId&&!item.albumShareId&&!item.folderShareId):items});}
      if(path==='/api/uploads'&&method==='POST'){users.active(user.id);const data=await body(req),latest=session(req);if(!latest||latest.id!==actor.id)throw error(401,'Sign in to continue.');assertDeviceUploadScope(latest,null,data);delete data.contributor;delete data.contributionRoot;let owner=user.id;if(data.folderShareId){if(data.albumId||data.albumShareId||data.overwrite)throw error(400,'Contribute a new file to one collection.');const shared=await sharedFolder(catalogDb,latest,String(data.folderShareId),data.parent,true);if(shared.entry.kind!=='folder')throw error(400,'Choose a destination folder.');owner=shared.grant.owner;data.parent=shared.entry.id;data.connectorId=shared.entry.connector_id;data.contributor=latest.id;data.contributionRoot=shared.grant.entry_id;}else if(data.albumShareId){if(data.albumId||data.overwrite)throw error(400,'Contribute a new file to one collection.');const grant=db.prepare("SELECT r.*,a.upload_connector_id,a.upload_parent_id,a.archived FROM recipient_shares r JOIN albums a ON a.id=r.album_id AND a.owner=r.owner JOIN users o ON o.id=r.owner AND o.disabled=0 WHERE r.id=? AND r.recipient=? AND r.permission IN ('CONTRIBUTE','MANAGE') AND (r.expires_at IS NULL OR r.expires_at>?)").get(String(data.albumShareId),latest.id,now());if(!grant)throw error(403,'This album is shared for viewing only.');if(grant.archived)throw error(409,'The owner archived this album.');if(!/^(image|video)\//.test(resolveMediaMime(String(data.name||''),data.mime)))throw error(400,'Albums accept photos and videos.');owner=grant.owner;data.albumId=grant.album_id;data.parent=grant.upload_parent_id;data.connectorId=grant.upload_connector_id;data.contributor=latest.id;}else if(data.albumId){const album=db.prepare('SELECT * FROM albums WHERE id=?').get(data.albumId);if(!album)throw error(404,'Album not found.');albums.permission(actor,album,'contribute');if(album.archived)throw error(409,'Restore the album before adding files.');if(!/^(image|video)\//.test(resolveMediaMime(String(data.name||''),data.mime)))throw error(400,'Albums accept photos and videos.');owner=album.owner;data.parent=album.upload_parent_id;data.connectorId=album.upload_connector_id;data.contributor=actor.id;}return json(res,201,await uploads.create(owner,data.albumId||data.folderShareId?owner:latest.id,data,latest.id));}
      const uploadMatch=/^\/api\/uploads\/([a-f0-9-]{36})(\/complete)?$/.exec(path);
      if(uploadMatch){const pending=uploads.lookup(uploadMatch[1]);const owner=(pending?.album_id||pending?.folder_share_id||pending?.album_share_id)&&pending.contributor===actor.id?pending.owner:user.id;const data=method==='POST'&&uploadMatch[2]==='/complete'?await body(req):{};
        if(data.favourite!==undefined&&typeof data.favourite!=='boolean')throw error(400,'Choose a valid favourite status.');
        const result=await uploads.handle(req,uploadMatch[1],owner,uploadMatch[2],actor.id);
        if(data.favourite===true&&result.entry)db.prepare('INSERT OR IGNORE INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(actor.id,result.entry.id,now());
        return json(res,200,result);}
      if (path === '/api/upload' && method === 'PUT') return await upload(req, res, url, user);
      const matchingAlias=/^\/api\/device-sync\/matches\/([a-f0-9-]{36})\/(fingerprint|status)$/.exec(path);
      const match = /^\/api\/entries\/([a-f0-9-]{36})(\/(?:fingerprint|download|thumbnail|media|playback|stream|retry-preview|copy|edited-copy|edit-source|edit|favourite|focal-point|deletion-impact|audience|keep-out-of-photos))?$/.exec(path)||
        (matchingAlias?[matchingAlias[0],matchingAlias[1],'/'+matchingAlias[2]]:null);
      if (match) {
        const entry = getEntry(match[1], user.id);
        storage.assertConnector(entry.connector_id,actor.id);
        const requestWrite=connectorId=>{const current=session(req);if(!current||current.id!==actor.id)throw error(401,'Your session changed. Sign in again.');authorize({actor:current,space:user.id,entry:getEntry(entry.id,user.id),action:'write'});storage.assertConnector(entry.connector_id,current.id);storage.assertConnector(connectorId,current.id);};
        authorize({actor,space:user.id,entry,action:method==='DELETE'?'trash':method==='PATCH'||method==='POST'?'write':match[2]==='/download'?'download':match[2]==='/stream'?'stream':match[2]==='/thumbnail'?'thumbnail':'view'});
        if(match[2]==='/edit'){
          // Edit in place: owner only. GET returns the recipe to reopen; PUT saves; DELETE reverts.
          if(actor.kind==='device'||actor.id!==user.id||entry.owner!==actor.id)throw error(403,'Edit a photo in your own Library.');
          if(method==='GET')return json(res,200,{recipe:storedRecipe(entry.edit_recipe),edited:entry.edited||null});
          if(!['PUT','DELETE'].includes(method))throw error(405,'Method not allowed.');
          requestWrite(entry.connector_id);users.active(user.id);
          const refresh=id=>{const latest=db.prepare('SELECT * FROM entries WHERE id=?').get(id);if(latest)media.refresh(latest);};
          if(method==='DELETE'){const reverted=await revertInPlace({entry,edits:EDITS,db,refresh});return json(res,200,{entry:withoutUploader(getEntry(reverted.id,user.id))});}
          const check=async()=>{
            requestWrite(entry.connector_id);users.active(user.id);
            const latest=getEntry(entry.id,user.id);
            authorize({actor:session(req),space:user.id,entry:latest,action:'download'});
            if(latest.modified!==entry.modified||latest.size!==entry.size||latest.object_key!==entry.object_key||latest.version_id!==entry.version_id||latest.edit_key!==entry.edit_key)throw error(409,'The photo changed. Reopen it and try again.');
          };
          const quota=delta=>{if(delta<=0)return;const pending=db.prepare("SELECT COALESCE(SUM(size),0) n FROM upload_sessions WHERE owner=? AND connector_id IS NULL AND status!='complete' AND expires>?").get(user.id,now()).n;if(used(user.id)+pending+delta>entitlements().maxStorageBytes)throw error(413,'Storage quota exceeded.');};
          const saved=await saveInPlace({entry,data:await body(req),storage,blobs:BLOBS,edits:EDITS,db,check,quota,refresh});
          return json(res,200,{entry:withoutUploader(getEntry(saved.id,user.id))});
        }
        if(match[2]==='/edit-source'||match[2]==='/edited-copy'){
          const copy=match[2]==='/edited-copy';
          if(method!==(copy?'POST':'GET'))throw error(405,'Method not allowed.');
          if(actor.kind==='device'||actor.id!==user.id)throw error(403,'Edit a photo in your own Library.');
          const check=()=>{
            if(copy)requestWrite(entry.connector_id);
            users.active(user.id);
            const latest=getEntry(entry.id,user.id);
            authorize({actor:session(req),space:user.id,entry:latest,action:'download'});
            if(latest.connector_id!==entry.connector_id)throw error(404,'File bytes are unavailable.');
            if(latest.modified!==entry.modified||latest.size!==entry.size||latest.object_key!==entry.object_key||latest.version_id!==entry.version_id)throw error(409,'The original changed. Reopen the photo.');
          };
          const data=copy?await body(req):null;
          check();
          await verifyEditorOriginal(entry,storage);
          if(!copy){check();return await sendRawSource(res,entry,storage,BLOBS);}
          const result=await saveLibraryPhoto({req,entry,data,uploads,storage,blobs:BLOBS,check});
          return json(res,201,result);
        }
        if((match[2]==='/fingerprint'||matchingAlias&&match[2]==='/status')&&method==='GET'){
          if(actor.kind==='device'&&!matchingAlias||actor.id!==entry.owner||entry.kind!=='file'||matchingAlias&&!/^(image|video)\//.test(entry.mime||''))throw error(403,'Only the file owner can check this copy.');
          authorize({actor,space:user.id,entry,action:'download'});
          const revision=async()=>{
            if(!entry.connector_id){if(!existsSync(join(BLOBS,entry.id)))throw error(404,'File data is unavailable.');const stat=statSync(join(BLOBS,entry.id));if(stat.size!==entry.size)throw error(404,'File data is unavailable.');return localFingerprintRevision(stat);}
            const object=await storage.multipart(entry.connector_id,'head',entry.object_key,entry.version_id);if(!object||object.ContentLength!==entry.size)throw error(404,'File data is unavailable.');return objectFingerprintRevision(object);
          };
          const before=await revision();
          if(match[2]==='/status')return json(res,200,{entry:await matchingCopy(entry)});
          const fingerprint=await entryFingerprint(catalogDb,entry,async()=>entry.connector_id?(await storage.get(entry)).Body:createReadStream(join(BLOBS,entry.id)),before,revision,req.headers['x-openbacky-viewer']==='local');
          return json(res,200,matchingAlias?{...fingerprint,entry:await matchingCopy(entry)}:fingerprint);
        }
        if(match[2]==='/audience'&&method==='GET'){authorize({actor,space:user.id,entry,action:'view'});if(entry.owner!==actor.id)throw error(403,'Only the owner can see who has access.');return json(res,200,await entryAudience({all:(sql,args)=>db.prepare(sql).all(...args)},entry));}
        if(match[2]==='/deletion-impact'&&method==='GET'){authorize({actor,space:user.id,entry,action:'trash'});return json(res,200,await deletionImpact({all:(sql,args)=>db.prepare(sql).all(...args)},entry));}
        if(match[2]==='/focal-point'){
          if(!['PUT','DELETE'].includes(method))throw error(405,'Method not allowed.');
          authorize({actor,space:user.id,entry,action:'write'});
          if(entry.owner!==actor.id)throw error(403,'Only the photo owner can adjust its thumbnail.');
          if(entry.kind!=='file'||media.info(entry).kind!=='image')throw error(400,'Choose a photo to adjust.');
          if(method==='PUT'){
            const data=await body(req);
            const current=session(req);if(!current||current.id!==actor.id)throw error(401,'Your session changed. Sign in again.');
            storage.assertConnector(entry.connector_id,current.id);authorize({actor:current,space:user.id,entry:getEntry(entry.id,user.id),action:'write'});
            if(typeof data.x!=='number'||typeof data.y!=='number'||!Number.isFinite(data.x)||!Number.isFinite(data.y)||data.x<0||data.x>1||data.y<0||data.y>1)throw error(400,'Choose a valid position inside the photo.');
            db.prepare('UPDATE entries SET focal_x=?,focal_y=?,focal_manual=1 WHERE id=?').run(data.x,data.y,entry.id);
          }else db.prepare('UPDATE entries SET focal_x=focal_auto_x,focal_y=focal_auto_y,focal_manual=0 WHERE id=?').run(entry.id);
          if(!entry.thumbnail_uncropped&&!['pending','processing','thumbnail_ready'].includes(media.info(entry).status))media.retry(entry);
          audit(db,{actor:actor.id,space:user.id,action:method+' /api/entries/[entry]/focal-point',target:entry.id});
          return json(res,200,{entry:{...withoutUploader(getEntry(entry.id,user.id)),focal_refresh_pending:!entry.thumbnail_uncropped}});
        }
        if(match[2]==='/keep-out-of-photos')return json(res,200,await keepOutOfPhotos(catalogDb,actor,entry,method));
        if(match[2]==='/favourite'){
          const kind=media.info(entry).kind;if(!['image','video'].includes(kind))throw error(400,'Only photos and videos can be favourited.');
          if(method==='PUT')db.prepare('INSERT OR IGNORE INTO entry_favourites(user_id,entry_id,created) VALUES(?,?,?)').run(user.id,entry.id,now());
          else if(method==='DELETE')db.prepare('DELETE FROM entry_favourites WHERE user_id=? AND entry_id=?').run(user.id,entry.id);
          else if(method!=='GET')throw error(405,'Method not allowed.');
          return json(res,200,{favourite:!!db.prepare('SELECT 1 FROM entry_favourites WHERE user_id=? AND entry_id=?').get(user.id,entry.id)});
        }
        if (match[2] && match[2]!=='/download') {
          if(match[2]==='/copy'&&method==='POST'){const data=await body(req),targetParent=parentOf(data.parent,user.id),parentEntry=targetParent?getEntry(targetParent,user.id):null,targetConnector=storage.assertConnector(parentEntry?parentEntry.connector_id:Object.hasOwn(data,'connectorId')?data.connectorId:entry.connector_id,actor.id);return json(res,201,{entry:await copyEntryTree(entry,targetConnector,targetParent,entry.owner,entry.name,{beforeCommit:()=>requestWrite(targetConnector)})});}
          if(match[2]==='/retry-preview'&&method==='POST'){media.retry(entry);return json(res,200,{ok:true});}
          if(['GET','HEAD'].includes(method))return await mediaRequest(req,res,url,entry,match[2],false,user.id);
        }
        if (match[2]==='/download' && ['GET', 'HEAD'].includes(method)) {
          if (entry.kind !== 'file') throw error(400, 'Download individual files from this folder.');
          return await download(req, res, entry);
        }
        if (!match[2] && method === 'PATCH') {
          const data = await body(req);
          const parent = Object.hasOwn(data, 'parent') ? parentOf(data.parent, user.id) : entry.parent;
          const destinationConnector=storage.assertConnector(parent?getEntry(parent,user.id).connector_id:Object.hasOwn(data,'connectorId')?data.connectorId:entry.connector_id,actor.id);
          requestWrite(destinationConnector);
          let cursor = parent;
          while (cursor) { if (cursor === entry.id) throw error(400, 'A folder cannot be moved inside itself.'); cursor = getEntry(cursor, user.id).parent; }
          const nextName=data.name === undefined ? entry.name : nameOf(data.name);
          if(destinationConnector!==entry.connector_id)await moveFileStorage(entry,destinationConnector,parent,nextName,()=>requestWrite(destinationConnector));
          else db.prepare('UPDATE entries SET name=?,parent=?,modified=? WHERE id=?').run(nextName, parent, now(), entry.id);
          return json(res, 200, { entry: withoutUploader(getEntry(entry.id, user.id)) });
        }
        if (!match[2] && method === 'DELETE') {
          const data=await body(req);
          if(data.permanent!==undefined&&typeof data.permanent!=='boolean')throw error(400,'Choose whether to permanently delete this item.');
          if(data.permanent===true){authorize({actor,space:user.id,entry,action:'purge'});trash.remove(entry);const removed=db.prepare('SELECT * FROM entries WHERE id=? AND owner=? AND deleted_at IS NOT NULL').get(entry.id,user.id);if(removed)trash.purge(removed);}
          else trash.remove(entry);
          return json(res, 200, { ok: true });
        }
      }
      if (path === '/api/shares' && method === 'GET') {
        const all=actor.role==='ADMIN'&&url.searchParams.get('all')==='1';
        if(url.searchParams.has('sort')||hasCollectionFilters(url)||url.searchParams.get('include')==='guest-uploads')return json(res,200,await listSortedShares(catalogDb,url,actor,user.id,all,false));
        const result=page(db,{table:'shares',where:all?'1=1':'owner=?',params:all?[]:[user.id],url,scope:'shares:'+actor.id+':'+user.id+':'+all,direction:'DESC',columns:'id,entry_id,album_id,owner,expires,created,allow_download,password_hash IS NOT NULL AS protected'});
        return json(res,200,{shares:result.items.map(s=>({...s,...db.prepare('SELECT display_name owner_display_name,username owner_username FROM users WHERE id=?').get(s.owner),...(s.entry_id?db.prepare('SELECT name,size,kind FROM entries WHERE id=?').get(s.entry_id):{name:db.prepare('SELECT title FROM albums WHERE id=?').get(s.album_id)?.title,size:0,kind:'album'})})),nextCursor:result.nextCursor});
      }
      if (path === '/api/shares' && method === 'POST') {
        const data = await body(req);
        // Album links have one creation path and one rule set, whichever endpoint asks.
        if(data.albumId!==undefined){const album=typeof data.albumId==='string'&&db.prepare('SELECT * FROM albums WHERE id=?').get(data.albumId);if(!album)throw error(404,'Album not found.');users.active(user.id);return json(res,201,await albums.createLink(req,actor,album,data));}
        const entry=getEntry(data.entryId, user.id);
        storage.assertConnector(entry.connector_id,actor.id);
        users.active(user.id);
        authorize({actor,space:user.id,entry,action:'share'});
        const minutes=linkMinutes(data),password=linkPassword(data),allowDownload=linkDownloads(data);
        if(authBusy>=4)throw error(429,'Server is busy. Try again shortly.');
        let protectedPassword=null;authBusy++;try{protectedPassword=password?await passwordHash(password):null;}finally{authBusy--;}
        const latestActor=session(req);if(!latestActor)throw error(401,'Sign in again.');authorize({actor:latestActor,space:user.id,entry:getEntry(entry.id,user.id),action:'share'});storage.assertConnector(entry.connector_id,latestActor.id);
        const id = randomUUID(), token = randomBytes(32).toString('base64url'), expires = linkExpires(minutes,now());
        const digest=hash(token);
        db.transaction(()=>{
          db.prepare('INSERT INTO shares(id,token_hash,entry_id,owner,expires,created,password_hash,allow_download) VALUES(?,?,?,?,?,?,?,?)').run(id,digest,entry.id,user.id,expires,now(),protectedPassword,allowDownload?1:0);
          db.prepare(saveAddressSQL).run(digest,storage.shareVault.seal(token,id),id,digest);
        })();
        return json(res, 201, { id, path: `/s/${token}`, expires });
      }
      const managedLink=/^\/api\/shares\/((?:guest-upload:)?[a-f0-9-]{36})\/(address|files)$/.exec(path);
      if(managedLink?.[2]==='address'&&!managedLink[1].startsWith('guest-upload:')&&method==='POST')return json(res,200,await copyShareAddress(catalogDb,actor,managedLink[1],false,storage.shareVault));
      if(managedLink?.[2]==='files'&&method==='GET')return json(res,200,await sharedFiles(catalogDb,actor,managedLink[1],url,false));
      const shareMatch = /^\/api\/shares\/([a-f0-9-]{36})$/.exec(path);
      if (shareMatch && method === 'DELETE') { db.prepare('DELETE FROM shares WHERE id=? AND (owner=? OR ?=1)').run(shareMatch[1], user.id,actor.role==='ADMIN'?1:0); return json(res, 200, { ok: true }); }
      throw error(404, 'Endpoint not found.');
    }
    if (!['GET', 'HEAD'].includes(method)) throw error(405, 'Method not allowed.');
    let decoded;
    try { decoded = decodeURIComponent(path); } catch { throw error(400, 'Invalid path.'); }
    let file = resolve(BUILD, '.' + decoded);
    if (file !== BUILD && !file.startsWith(BUILD + '/')) throw error(403, 'Invalid path.');
    if (!existsSync(file) || !statSync(file).isFile()) file = join(BUILD, 'index.html');
    if (!existsSync(file)) throw error(503, 'Build the frontend with bun run build first.');
    const albumPage=file===shellPath&&ALBUM_LINK_PATH.exec(path);
    if(albumPage){
      // An album link previews its title and cover only when the owner chose to; every failure reads the same.
      let facts=null;try{const found=await albumLinkPreview(albumLinkDeps(),albumPage[1]);facts=found&&{title:found.title,cover:!!publicSharing.cover(found.albumId)};}catch{}
      const html=withSharePreview(readFileSync(shellPath,'utf8'),albumLinkPreviewTags(facts,PUBLIC_ORIGIN||null,albumPage[1]));
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Length':Buffer.byteLength(html)});
      return res.end(method==='HEAD'?undefined:html);
    }
    const sharePage=file===shellPath&&SHARE_PAGE_PATH.exec(path);
    if(sharePage){
      // A shared link's first response carries its preview for chat apps. Every failure looks like an unknown
      // link, so the page never reveals whether a link was valid.
      let facts=null;try{facts=publicSharing.preview(sharePage[1]);}catch{}
      const html=withSharePreview(readFileSync(shellPath,'utf8'),sharePreviewTags(facts,PUBLIC_ORIGIN||null,sharePage[1]));
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Length':Buffer.byteLength(html)});
      return res.end(method==='HEAD'?undefined:html);
    }
    const mime = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/vnd.microsoft.icon', '.webmanifest':'application/manifest+json', '.txt':'text/plain; charset=utf-8', '.json':'application/json', '.woff2':'font/woff2' }[extname(file)] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': file.includes('/_app/immutable/') ? 'public,max-age=31536000,immutable' : 'no-cache' });
    if (method === 'HEAD') return res.end();
    const stream = createReadStream(file); stream.on('error', () => res.destroy()); stream.pipe(res);
  } catch (err) {
    if (res.headersSent || res.destroyed) return;
    const conflict = /UNIQUE constraint/.test(err.message);
    if (!err.status && !conflict) console.error(JSON.stringify({event:'request_error',requestId,correlationId,message:err.name||'Error'}));
    const requestIdHeader=res.getHeader('X-Request-ID')||requestId;
    json(res, conflict ? 409 : err.status || 500, { error: conflict ? 'This name is already in use.' : err.status ? err.message : 'Something went wrong. Please try again.', ...(err.details||{}), requestId:requestIdHeader });
  }
}
const server = http.createServer(handleRequest);
// Same handler; marking the request lets the origin, cookie and proof rules know it came in at home.
// It answers only clients on a private network that asked for a listed home address and didn't come through a
// proxy, so a DNS-rebinding page, a tailnet device or a public proxy or tunnel pointed at this port by mistake
// can't use it to obtain route proofs. Refusals are marked so apps resend the request to the public address.
const homeServer = HOME ? http.createServer((req, res) => {
  const refuse = (status, message) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', [ROUTE_HEADER]: 'refused', Connection: 'close' }); res.end(JSON.stringify({ error: message })); };
  if (!isHomeNetworkClient(req.socket.remoteAddress)) return refuse(403, 'The home address only answers devices on the home network.');
  if (proxiedRequest(req.headers)) return refuse(403, 'The home address never answers through a proxy or tunnel.');
  if (!matchLocalOrigin(HOME.origins, req.headers.host)) return refuse(421, 'Use an address listed in LOCAL_ORIGINS.');
  homeRequests.add(req); return handleRequest(req, res);
}) : null;
for (const listener of [server, homeServer]) if (listener) { listener.requestTimeout = 3600000; listener.headersTimeout = 60000; }
server.listen(PORT, HOST, () => {
  // This process exclusively owns the data directory. Resume personal copies
  // even if the contributor closed their browser before the server restarted.
  db.prepare("UPDATE batch_items SET status='pending',updated=? WHERE status='processing' AND batch_id IN (SELECT id FROM batch_operations WHERE source_album_id IS NOT NULL AND status IN ('pending','running'))").run(now());
  const unfinished=db.prepare("SELECT id FROM batch_operations WHERE source_album_id IS NOT NULL AND status IN ('pending','running') ORDER BY created").all();
  void (async()=>{for(const row of unfinished)await runBatch(row.id);})().catch(cause=>console.error('Album copy recovery failed',cause));
  console.log(`OpenBacky listening on ${HOST}:${server.address().port}`);
  if (homeServer) homeServer.listen(HOME.port, HOST, () => console.log(`OpenBacky home network listener on ${HOST}:${homeServer.address().port} for ${HOME.origins.join(', ')}`));
  if (!userCount()) console.log(setupKeyProblem() || (setupKeyUsed() ? usedKeyProblem : 'Create the owner account with your SETUP_TOKEN. It works once.'));
  else if (!resetKeyProblem()) console.log('SETUP_TOKEN is set and unused, so the sign-in page can reset an administrator password with it once.');
  else if (setupKeyUsed()) console.log('SETUP_TOKEN has already been used, so you can remove it. To reset an administrator password, set a new one.');
});
// Both listeners finish their requests before uploads, storage and the database close.
function shutdown() { Promise.all([server, homeServer].filter(Boolean).map(listener => new Promise(resolve => listener.close(() => resolve())))).then(async () => { await albumVideos.close(); await uploads.close(); trash.close(); await video.close(); await media.close(); await storage.close(); db.close(); process.exit(0); }); setTimeout(() => process.exit(1), 10000).unref(); }
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
setInterval(() => { for (const [key, value] of failures) if (value.until < now()) failures.delete(key); }, 60000).unref();

// A failed check keeps the last answer; the next one runs on schedule.
async function checkForUpdate(){try{latestRelease=await fetchLatestRelease(RELEASES_URL);}catch(error){console.warn('Update check failed:',error instanceof Error?error.message:'unknown error');}}
if(UPDATE_CHECK){void checkForUpdate();setInterval(()=>void checkForUpdate(),RELEASE_CHECK_INTERVAL).unref();}

let pushRunning=false;setInterval(()=>{if(pushRunning)return;pushRunning=true;void deliverPush(catalogDb,process.env).then(()=>deliverDevicePush(catalogDb,process.env)).catch(()=>{}).finally(()=>pushRunning=false);},60000).unref();
