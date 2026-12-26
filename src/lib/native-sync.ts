import { Capacitor, registerPlugin, WebPlugin } from '@capacitor/core';
import { setSystemBarsBase, setSystemBarsOverShell } from './system-bars';
import { pageBarsSurface, shellBarsSurface } from './theme';
import { App } from '@capacitor/app';
import { api } from './api';
import { nativeContractSupported, SERVER_NATIVE_CONTRACT } from './server-info';
import {
  DEFAULT_SYNC_SETTINGS,
  DEVICE_LABEL_MAX_CHARS,
  EMPTY_DIAGNOSTICS,
  NATIVE_DEEP_LINKS,
  NATIVE_ERROR_CODES,
  WEB_CAPABILITIES,
  type Capabilities,
  type DeviceMediaQuery,
  type DeviceMediaSelection,
  type DeviceUploadRequest,
  type CollaborationPushResult,
  type CommandResult,
  type DeviceSessionSummary,
  type Enrollment,
  type ExistingMediaQuery,
  type JobPage,
  type JobQuery,
  type JobSelection,
  type MediaAccessRequest,
  type NativeErrorCode,
  type NativeSyncPlugin,
  type PermissionState,
  type PickUploadsRequest,
  type PickUploadsResult,
  type SyncEvent,
  type SyncSettingsPatch,
  type SyncStatus,
} from './native-sync-contract';

const accepted: CommandResult = { status: 'accepted', accepted: 0 };
const permissionNone: PermissionState = { images: 'none', videos: 'none', notifications: 'unknown', limitedAccess: false };
const emptyStatus: SyncStatus = {
  enrolled: false,
  origin: null,
  deviceSessionId: null,
  settings: DEFAULT_SYNC_SETTINGS,
  permission: permissionNone,
  counts: { queued: 0, active: 0, complete: 0, waiting: 0, blocked: 0, failed: 0 },
  lastRunAt: null,
  lastErrorCode: null,
  stopped: false,
};

class NativeSyncWeb extends WebPlugin implements NativeSyncPlugin {
  getCapabilities() { return Promise.resolve(WEB_CAPABILITIES); }
  viewerNetwork() { return Promise.resolve({unmetered:false}); }
  getPermissionState() { return Promise.resolve(permissionNone); }
  requestMediaAccess(_options: MediaAccessRequest) { return Promise.resolve(permissionNone); }
  openMediaAccessSettings() { return Promise.resolve(permissionNone); }
  listMediaFolders(_query?:import('./native-sync-contract').LocalMediaFolderQuery) { return Promise.resolve({folders:[],limitedAccess:false}); }
  checkDeviceBackups(_input:{deviceSessionId:string}) { return Promise.resolve({status:'ignored' as const,accepted:0}); }
  chooseDocumentFolder() { return Promise.resolve({status:'ignored' as const,accepted:0}); }
  previewFolderUpload(_input:import('./native-sync-contract').FolderUploadQuery) { return Promise.resolve({count:0,size:0,revision:''}); }
  uploadFolder(_input:import('./native-sync-contract').FolderUploadQuery&import('./native-sync-contract').FolderUploadPreview&{destination:import('./native-sync-contract').SyncDestination;preserveFolders:boolean;createAlbums:boolean;deviceSessionId:string}) { return Promise.resolve({status:'ignored' as const,accepted:0}); }
  listDeviceMedia(_query:DeviceMediaQuery) { return Promise.resolve({items:[],total:0,nextCursor:null,limitedAccess:false,deviceSessionId:null,origin:null}); }
  cacheDeviceMediaStatus(_input:import('./native-sync-contract').DeviceStatusCacheRequest) { return Promise.resolve(accepted); }
  deviceThumbnail(_input:import('./native-sync-contract').DeviceThumbnailRequest) { return Promise.resolve({data:null}); }
  openDeviceMedia(_input:{items:DeviceMediaSelection[]}) { return Promise.resolve(accepted); }
  prepareDevicePhoto(_input:{items:DeviceMediaSelection[]}) { return Promise.resolve({ticket:null}); }
  prepareDeviceVideo(_input:{items:DeviceMediaSelection[]}|{path:string}) { return Promise.resolve({ticket:null}); }
  async releaseDeviceVideo(_input:{ticket:string}) {}
  uploadDeviceMedia(_input:DeviceUploadRequest) { return Promise.resolve({jobs:[],skipped:0}); }
  getDeviceCleanupSettings() { return Promise.resolve({retentionMonths:24,reminders:false}); }
  updateDeviceCleanupSettings(_input:import('./native-sync-contract').DeviceCleanupSettings) { return this.getDeviceCleanupSettings(); }
  snoozeDeviceCleanup() { return Promise.resolve(accepted); }
  cleanupDeviceMedia(_input:import('./native-sync-contract').DeviceCleanupRequest) { return Promise.resolve(accepted); }
  trashDeviceMedia(_input:{items:DeviceMediaSelection[]}) { return Promise.resolve(accepted); }
  verifyDeviceCopy(_input:{items:DeviceMediaSelection[];entryId:string;destination:import('./native-sync-contract').SyncDestination;deviceSessionId:string;digests:string[]}) { return Promise.resolve({verified:false}); }
  getSettings() { return Promise.resolve(DEFAULT_SYNC_SETTINGS); }
  updateSettings(_patch: SyncSettingsPatch) { return Promise.resolve(DEFAULT_SYNC_SETTINGS); }
  getStatus() { return Promise.resolve(emptyStatus); }
  listJobs(_query: JobQuery): Promise<JobPage> { return Promise.resolve({ jobs: [], nextCursor: null }); }
  listDownloads() { return Promise.resolve({downloads:[]}); }
  cancelDownload(_input:{id:string}) { return Promise.resolve({status:'ignored' as const,accepted:0}); }
  openDownload(_input:{id:string}) { return Promise.resolve({status:'ignored' as const,accepted:0}); }
  scanNow() { return Promise.resolve(accepted); }
  enqueueExisting(_query: ExistingMediaQuery) { return Promise.resolve(accepted); }
  pickUploads(_request: PickUploadsRequest): Promise<PickUploadsResult> {
    return Promise.resolve({ status: 'ignored', accepted: 0, skipped: 0 });
  }
  pause() { return Promise.resolve(accepted); }
  resume() { return Promise.resolve(accepted); }
  retryJobs(_input: JobSelection) { return Promise.resolve(accepted); }
  cancelJobs(_input: JobSelection) { return Promise.resolve(accepted); }
  completeEnrollment(input: Enrollment): Promise<DeviceSessionSummary> {
    return Promise.resolve({
      id: input.id,
      label: null,
      platform: 'android',
      appVersion: null,
      created: Date.now(),
      lastUsed: null,
      pushRegistered: false,
      current: false,
    });
  }
  signOut() { return Promise.resolve(accepted); }
  enableCollaborationPush(): Promise<CollaborationPushResult> {
    return Promise.resolve({ ok: false, pushRegistered: false, code: 'PUSH_UNAVAILABLE', nativePush: WEB_CAPABILITIES.nativePush });
  }
  disableCollaborationPush(): Promise<CollaborationPushResult> {
    return Promise.resolve({ ok: true, pushRegistered: false, nativePush: WEB_CAPABILITIES.nativePush });
  }
  exportDiagnostics() { return Promise.resolve(EMPTY_DIAGNOSTICS); }
}

export const NativeSync = registerPlugin<NativeSyncPlugin>('NativeSync', {
  web: () => new NativeSyncWeb(),
});

export function isNativeSyncAvailable() {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function applyNativeSystemBars() {
  setNativeSystemBars('light');
}

/**
 * The page's base system bar style: light icons over the shell header in the
 * signed-in app; elsewhere icons that read on the theme's page (dark on the light
 * themes, light on the dark one). Full-screen layers request their own style on
 * top through `requestSystemBars`.
 */
export function setNativeSystemBars(surface: 'shell' | 'light') {
  if (surface === 'shell') setSystemBarsOverShell(shellBarsSurface());
  else setSystemBarsBase(pageBarsSurface());
}

const deepLinks = new Set<string>(NATIVE_DEEP_LINKS);

export function nativeDeepLinkPath(url: string) {
  try {
    const parsed = new URL(url, 'https://localhost');
    const paths = [
      parsed.pathname.replace(/\/$/, '') || '/',
      `/${parsed.host}`,
      `/${parsed.host}${parsed.pathname}`.replace(/\/+$/, '') || '/',
    ];
    return paths.find((path) => deepLinks.has(path)) ?? null;
  } catch {
    return null;
  }
}

export function listenNativeDeepLinks(onPath: (path: string) => void) {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | undefined;
  const emit = (url: string) => {
    const path = nativeDeepLinkPath(url);
    if (path) onPath(path);
  };
  void App.getLaunchUrl().then((launch) => {
    if (!removed && launch?.url) emit(launch.url);
  });
  void App.addListener('appUrlOpen', (event) => emit(event.url)).then((listener) => {
    if (removed) void listener.remove();
    else handle = listener;
  });
  return () => {
    removed = true;
    if (handle) void handle.remove();
  };
}

export const NATIVE_PLUGIN_MISSING = 'Device backup is available in the Android app.';
export const NATIVE_CONTRACT_UNSUPPORTED = 'Update openBacky on this phone to back it up to this server.';

/** This page came from the server, so its contract range is the server's. Outside it, the app still works but phone backup is off. */
export function nativeContractCompatible(pluginVersion: number) {
  return nativeContractSupported({ nativeContract: SERVER_NATIVE_CONTRACT }, pluginVersion);
}

export function nativeErrorCode(error: unknown): NativeErrorCode | null {
  if (!error || typeof error !== 'object') return null;
  const code = 'code' in error ? String((error as { code?: unknown }).code || '') : '';
  return (NATIVE_ERROR_CODES as readonly string[]).includes(code) ? code as NativeErrorCode : null;
}

export function nativeErrorMessage(code: NativeErrorCode | null | undefined, fallback = 'Something went wrong with device backup.') {
  switch (code) {
    case 'PERMISSION_REQUIRED':
    case 'SYNC_BLOCKED_PERMISSION':
      return 'Allow access to photos and videos to continue backup.';
    case 'DEVICE_AUTH_REQUIRED':
    case 'DEVICE_AUTH_INVALID':
    case 'DEVICE_AUTH_EXPIRED':
      return 'Connect this device again from Device backup.';
    case 'DEVICE_AUTH_REVOKED':
      return 'This device is no longer connected.';
    case 'DEVICE_ACCOUNT_DISABLED':
      return 'This account is disabled.';
    case 'DEVICE_SCOPE_DENIED':
      return 'This device can back up files, not change account settings.';
    case 'DEVICE_ENROLLMENT_INVALID':
      return 'That device connection code is not valid.';
    case 'DEVICE_ENROLLMENT_USED':
      return 'That device connection code was already used.';
    case 'DEVICE_ENROLLMENT_EXPIRED':
      return 'That device connection code expired.';
    case 'DEVICE_ENROLLMENT_MISMATCH':
      return 'This device connection belongs to another account.';
    case 'DEVICE_SESSION_LIMIT':
      return 'Your account has reached its device limit. Open Your account, go to Devices, and choose Revoke for a device you no longer use. Then return to Device backup and try again.';
    case 'DEVICE_ORIGIN_DENIED':
      return 'This app cannot reach that openBacky address.';
    case 'DEVICE_CLEARTEXT_DENIED':
      return 'Device backup requires HTTPS.';
    case 'UPLOAD_QUOTA_EXCEEDED':
      return 'This backup stopped because the storage allowance is full.';
    case 'UPLOAD_LIMIT_EXCEEDED':
      return 'A file is larger than the allowed upload size.';
    case 'DESTINATION_UNAVAILABLE':
    case 'SYNC_NEEDS_DESTINATION':
      return 'Choose a folder that still exists. Backup will not pick another location on its own.';
    case 'GRANT_REVOKED':
      return 'This device no longer has access to the chosen storage.';
    case 'UPLOAD_SOURCE_CHANGED':
    case 'MEDIA_UNAVAILABLE':
      return 'A photo or video changed or is no longer available. Confirmed backups stay in openBacky.';
    case 'UPLOAD_PROVIDER_UNCONFIRMED':
    case 'UPLOAD_INCOMPLETE':
    case 'UPLOAD_OFFSET_CHANGED':
    case 'UPLOAD_SESSION_EXPIRED':
    case 'UPLOAD_CHECKSUM_MISMATCH':
      return 'Storage did not confirm that file. Retry the failed items.';
    case 'SYNC_PAUSED':
      return 'Device backup is paused.';
    case 'SYNC_STOPPED':
      return 'Device backup stopped on this phone. Photos and videos were not deleted, and unconfirmed uploads were not marked complete.';
    case 'PUSH_UNAVAILABLE':
      return 'Native collaboration notifications are not available on this installation.';
    case 'PUSH_PERMISSION_DENIED':
      return 'Notifications are blocked in system settings. The inbox still works.';
    case 'PUSH_TOKEN_INVALID':
      return 'Collaboration notifications need to be registered again.';
    default:
      return fallback;
  }
}

export function nativeCaughtMessage(error: unknown, fallback?: string) {
  return nativeErrorMessage(nativeErrorCode(error), error instanceof Error ? error.message : fallback);
}

const AUTO_CONNECT_OPT_OUT_KEY = 'openbacky.device-auto-connect';

function deviceLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** True when the user deliberately disconnected this phone, so auto-connect must not undo it. */
export function deviceAutoConnectOptedOut(storage: Storage | null = deviceLocalStorage()): boolean {
  try {
    return storage?.getItem(AUTO_CONNECT_OPT_OUT_KEY) === 'off';
  } catch {
    return false;
  }
}

export function setDeviceAutoConnectOptOut(optedOut: boolean, storage: Storage | null = deviceLocalStorage()) {
  try {
    if (optedOut) storage?.setItem(AUTO_CONNECT_OPT_OUT_KEY, 'off');
    else storage?.removeItem(AUTO_CONNECT_OPT_OUT_KEY);
  } catch {
    // Storage unavailable: auto-connect simply stays allowed.
  }
}

/** Auto-connect only when the picked-upload capability is present, the phone is neither connected nor stopped, and the user has not disconnected on purpose. */
export function shouldAutoConnect(
  capabilities: Pick<Capabilities, 'pickedUpload' | 'pluginVersion'>,
  status: Pick<SyncStatus, 'enrolled' | 'stopped'>,
  optedOut: boolean,
): boolean {
  return capabilities.pickedUpload === true && nativeContractCompatible(capabilities.pluginVersion) && !status.enrolled && !status.stopped && !optedOut;
}

let enrollmentInFlight: Promise<DeviceSessionSummary> | null = null;

/** The phone brings back the Auto Backup choices kept at its last plain sign-out if the server names the same account; the Device backup screen passes `restoreBackup` false because it saves fresh choices. */
export function enrollNativeDevice(label?: string, restoreBackup = true): Promise<DeviceSessionSummary> {
  if (enrollmentInFlight) return enrollmentInFlight;
  enrollmentInFlight = runEnrollment(label, restoreBackup).finally(() => {
    enrollmentInFlight = null;
  });
  return enrollmentInFlight;
}

async function runEnrollment(label?: string, restoreBackup = true): Promise<DeviceSessionSummary> {
  if (!isNativeSyncAvailable()) throw Object.assign(new Error(NATIVE_PLUGIN_MISSING), { code: 'unavailable' });
  const { pluginVersion } = await NativeSync.getCapabilities();
  if (!nativeContractCompatible(pluginVersion)) throw Object.assign(new Error(NATIVE_CONTRACT_UNSUPPORTED), { code: 'unavailable' });
  const prepared = await api('/device-sessions/prepare', 'POST', {
    ...(label ? { label: label.slice(0, DEVICE_LABEL_MAX_CHARS) } : {}),
    platform: 'android',
    appVersion: '0.3.0',
  }) as { enrollment: Enrollment };
  try {
    const summary = await NativeSync.completeEnrollment({
      id: prepared.enrollment.id,
      token: prepared.enrollment.token,
      origin: prepared.enrollment.origin,
      ...(restoreBackup ? {} : { restoreBackup: false }),
    });
    setDeviceAutoConnectOptOut(false);
    return summary;
  } catch (error) {
    throw Object.assign(new Error(nativeCaughtMessage(error, 'Could not connect this device.')), { code: nativeErrorCode(error) });
  }
}

/** Connect the phone on app open when it is signed in but not connected, unless the user chose to disconnect. Returns the new session (its `backupRestored` says whether kept Auto Backup choices came back), or null. */
export async function ensureNativeConnection(label?: string): Promise<DeviceSessionSummary | null> {
  if (!isNativeSyncAvailable()) return null;
  try {
    const [capabilities, status] = await Promise.all([NativeSync.getCapabilities(), NativeSync.getStatus()]);
    if (!shouldAutoConnect(capabilities, status, deviceAutoConnectOptedOut())) return null;
    return await enrollNativeDevice(label);
  } catch {
    return null;
  }
}

/** A revoke (`forget`) records the disconnect so auto-connect will not silently reconnect this phone, and forgets its Auto Backup choices. Any other sign-out revokes this phone's server session first, so a later auto-connect starts a fresh session instead of accumulating device sessions; with `keepBackup` the phone keeps the Auto Backup choices for the account its session acts for. */
export async function signOutNativeDevice(options: { forget?: boolean; keepBackup?: boolean } = {}) {
  if (options.forget) setDeviceAutoConnectOptOut(true);
  if (!isNativeSyncAvailable()) return accepted;
  const sessionId = await NativeSync.getStatus().then((status) => status.deviceSessionId).catch(() => null);
  if (sessionId) {
    try {
      await api('/device-sessions/' + encodeURIComponent(sessionId), 'DELETE');
    } catch {
      // Best effort: the local sign-out below still clears this phone either way.
    }
  }
  try {
    return await (options.forget || !options.keepBackup ? NativeSync.signOut() : NativeSync.signOut({ keepBackup: true }));
  } catch {
    return accepted;
  }
}

/** Native picked uploads need a connected device; otherwise the browser uploader stays in charge. */
export async function nativePickedUploadReady() {
  if (!isNativeSyncAvailable()) return false;
  try {
    const [capabilities, status] = await Promise.all([NativeSync.getCapabilities(), NativeSync.getStatus()]);
    return capabilities.pickedUpload === true && status.enrolled && !status.stopped;
  } catch {
    return false;
  }
}

/** Album targets need a build that understands them; older builds would upload to Library instead. */
export async function nativeAlbumUploadCapabilities() {
  if (!isNativeSyncAvailable()) return null;
  try {
    const [capabilities, status] = await Promise.all([NativeSync.getCapabilities(), NativeSync.getStatus()]);
    return capabilities.pickedUpload === true && capabilities.albumUpload === true && status.enrolled && !status.stopped ? capabilities : null;
  } catch {
    return null;
  }
}

export function pickedUploadMessage(result: PickUploadsResult) {
  const plural = (count: number) => `${count} file${count === 1 ? '' : 's'}`;
  const parts: string[] = [];
  if (result.accepted) {
    parts.push(`${plural(result.accepted)} queued. Uploads continue in the background, even if you leave the app.`);
    if (result.code === 'SYNC_PAUSED') parts.push('Device backup is paused, so they start when you resume it.');
  }
  if (result.skipped) parts.push(`${plural(result.skipped)} could not be queued. Choose ${result.skipped === 1 ? 'it' : 'them'} again.`);
  if (!parts.length && result.code) return nativeErrorMessage(result.code);
  return parts.join(' ');
}

export function listenNativeSyncStatus(onStatus: (status: SyncStatus) => void) {
  let removed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  let handle: { remove: () => Promise<void> } | undefined;
  const latest: { value: SyncStatus | null } = { value: null };
  let primed = false;
  const flush = () => {
    timer = undefined;
    if (!removed && latest.value) onStatus(latest.value);
  };
  const receive = (status: SyncStatus) => {
    latest.value = status;
    if (!primed) {
      primed = true;
      onStatus(status);
      return;
    }
    if (timer) return;
    timer = setTimeout(flush, 250);
  };
  const pull = () => {
    void NativeSync.getStatus().then((status) => {
      if (!removed) receive(status);
    }).catch(() => {});
  };
  pull();
  if (isNativeSyncAvailable()) {
    void NativeSync.addListener('syncStateChanged', (event: SyncEvent) => receive(event.status)).then((listener) => {
      if (removed) void listener.remove();
      else handle = listener;
    }).catch(() => {});
    const onVisible = () => {
      if (document.visibilityState === 'visible') pull();
    };
    document.addEventListener('visibilitychange', onVisible);
    poll = setInterval(() => {
      if (document.visibilityState === 'visible') pull();
    }, 4000);
    return () => {
      removed = true;
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
      if (handle) void handle.remove();
    };
  }
  return () => {
    removed = true;
    clearTimeout(timer);
  };
}
