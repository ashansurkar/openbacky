/** Locked Android native contracts. Later slices must not invent alternate shapes. */

export const ANDROID_NATIVE_CONTRACT_VERSION = 1 as const;

/** Separate UI-only plugin; it never receives browser sessions or backup secrets. */
export type NativeAppLockStatus = {enabled:boolean;available:boolean};
export interface NativeAppLockPlugin {
  getStatus():Promise<NativeAppLockStatus>;
  setEnabled(options:{enabled:boolean}):Promise<NativeAppLockStatus>;
}
export const WEB_APP_LOCK_STATUS:NativeAppLockStatus={enabled:false,available:false};

/**
 * Separate UI-only plugin (additive, version 1): which server the app loads and a way to open the native
 * server picker. It never receives sessions or credentials; switching servers signs the phone out natively.
 */
export const SERVER_CHOICE_PLUGIN_VERSION = 1 as const;
/** `homeRoute`: the verified home-network address in use for a self-hosted server, if any (docs/HOME_NETWORK.md). Older builds omit it. */
export type ServerChoiceStatus = {origin:string;custom:boolean;version:number;homeRoute?:string|null};
export interface ServerChoicePlugin {
  current():Promise<ServerChoiceStatus>;
  open():Promise<void>;
}

export const ANDROID_APP_ID = 'app.openbacky.android';
export const ANDROID_NAMESPACE = 'app.openbacky.android';
export const ANDROID_MIN_SDK = 26;
export const ANDROID_TARGET_SDK = 36;
export const ANDROID_COMPILE_SDK = 36;
export const SQLITE_DEVICE_SESSION_SCHEMA = 26;
export const D1_DEVICE_SESSION_MIGRATION = '0033_device_sessions.sql';
export const D1_DEVICE_SESSION_SCHEMA = 33;
export const ROOM_SCHEMA_VERSION = 8;
export const DEVICE_ENROLLMENT_TTL_MS = 5 * 60_000;
export const DEVICE_LAST_USED_WRITE_INTERVAL_MS = 6 * 60 * 60_000;
export const DEVICE_SESSION_CAP = 10;
export const DEVICE_SECRET_BYTES = 32;
export const DEVICE_LABEL_MAX_CHARS = 80;
export const UPLOAD_PART_SIZE_HINT = 8 * 1024 * 1024;
export const NATIVE_DEEP_LINKS = ['/inbox', '/device-backup', '/device-cleanup'] as const;

export const DEVICE_SCOPES = [
  'device.sync.read',
  'device.upload',
  'device.push',
  'device.inbox.read',
  'device.sessions.self',
] as const;
export type DeviceScope = (typeof DEVICE_SCOPES)[number];

export const NATIVE_ERROR_CODES = [
  'DEVICE_AUTH_REQUIRED',
  'DEVICE_AUTH_INVALID',
  'DEVICE_AUTH_REVOKED',
  'DEVICE_AUTH_EXPIRED',
  'DEVICE_SCOPE_DENIED',
  'DEVICE_ENROLLMENT_INVALID',
  'DEVICE_ENROLLMENT_USED',
  'DEVICE_ENROLLMENT_EXPIRED',
  'DEVICE_ENROLLMENT_MISMATCH',
  'DEVICE_SESSION_LIMIT',
  'DEVICE_ORIGIN_DENIED',
  'DEVICE_CLEARTEXT_DENIED',
  'DEVICE_ACCOUNT_DISABLED',
  'PUSH_UNAVAILABLE',
  'PUSH_TOKEN_INVALID',
  'PUSH_PERMISSION_DENIED',
  'UPLOAD_SESSION_EXPIRED',
  'UPLOAD_OFFSET_CHANGED',
  'UPLOAD_SOURCE_CHANGED',
  'UPLOAD_CHECKSUM_MISMATCH',
  'UPLOAD_QUOTA_EXCEEDED',
  'UPLOAD_LIMIT_EXCEEDED',
  'UPLOAD_INCOMPLETE',
  'UPLOAD_PROVIDER_UNCONFIRMED',
  'DESTINATION_UNAVAILABLE',
  'GRANT_REVOKED',
  'PERMISSION_REQUIRED',
  'MEDIA_UNAVAILABLE',
  'SYNC_PAUSED',
  'SYNC_BLOCKED_AUTH',
  'SYNC_BLOCKED_PERMISSION',
  'SYNC_NEEDS_DESTINATION',
  'SYNC_STOPPED',
] as const;
export type NativeErrorCode = (typeof NATIVE_ERROR_CODES)[number];

export const UPLOAD_JOB_STATES = [
  'DISCOVERED',
  'QUEUED',
  'WAITING_CONSTRAINTS',
  'BLOCKED_PERMISSION',
  'BLOCKED_AUTH',
  'NEEDS_DESTINATION',
  'CREATING_SESSION',
  'UPLOADING_PARTS',
  'COMPLETING',
  'COMPLETE',
  'FAILED_RETRYABLE',
  'FAILED_PERMANENT',
  'CANCELLED',
] as const;
export type UploadJobState = (typeof UPLOAD_JOB_STATES)[number];

export const MEDIA_OBSERVED_STATES = [
  'ACCESSIBLE',
  'PENDING',
  'TRASHED',
  'UNAVAILABLE',
  'PERMISSION_LOST',
  'ZERO_BYTE',
  'CLOUD_PLACEHOLDER',
] as const;
export type MediaObservedState = (typeof MEDIA_OBSERVED_STATES)[number];

export type ActorKind = 'browser' | 'device' | 'guest' | 'public';
export type NativePlatform = 'android';
export type PushProvider = 'webpush' | 'fcm';
export const NATIVE_INBOX_KINDS=['contribution','album-access','album-shared','share-access','access-removed','reaction','album-updated','private-share','access-request'] as const;
export type NativeInboxPushPayload={category:'inbox_changed';route:'/inbox';kind?:typeof NATIVE_INBOX_KINDS[number];count?:string;media?:'photos'|'videos'|'items';target?:'album'|'folder'};

export type NativePushAvailability = 'hosted-fcm' | 'self-hosted-disabled' | 'unavailable';
export type BackupConstraint = 'unmetered' | 'charging' | 'battery_not_low' | 'storage_not_low';
export type MediaKind = 'image' | 'video' | 'document';
export type SyncCommandStatus = 'accepted' | 'ignored';

export type ApiErrorBody = {
  error: string;
  code: NativeErrorCode;
  requestId?: string;
};

export type DeviceSessionPrepareRequest = {
  label?: string;
  platform: NativePlatform;
  appVersion: string;
};

export type DeviceEnrollment = {
  id: string;
  token: string;
  expires: number;
  origin: string;
};

export type DeviceSessionActivateRequest = {
  token: string;
  platform: NativePlatform;
  appVersion: string;
  label?: string;
};

export type DeviceSessionSecretResponse = {
  id: string;
  secret: string;
  origin: string;
  scopes: DeviceScope[];
  created: number;
  label: string | null;
  platform: NativePlatform;
  /** The account this device session acts for. The phone keys kept Auto Backup choices to it; older apps ignore it. */
  accountId: string;
};

export type DeviceSessionSummary = {
  id: string;
  label: string | null;
  platform: NativePlatform;
  appVersion: string | null;
  created: number;
  lastUsed: number | null;
  pushRegistered: boolean;
  current: boolean;
  /** Native completeEnrollment only: Auto Backup choices kept at this phone's last plain sign-out came back. */
  backupRestored?: boolean;
};

export type NativePushCapability = {
  available: boolean;
  provider: PushProvider | null;
  mode: NativePushAvailability;
  reason: string | null;
};

export type DeviceSessionListResponse = {
  deviceSessions: DeviceSessionSummary[];
  nativePush: NativePushCapability;
};

export type DevicePushRegistrationRequest = {
  provider: 'fcm';
  token: string;
};

export type UploadCompletionInput = { favourite?: boolean };

export type UploadPartDigest = { offset: number; size: number; digest: string };

export type UploadSession = {
  alsoSaveToMyStorage?: boolean;
  id: string;
  name: string;
  size: number;
  parent: string | null;
  connectorId: string | null;
  albumId: string | null;
  albumShareId: string | null;
  folderShareId: string | null;
  offset: number;
  expires: number;
  status: 'pending' | 'complete';
  replacing: boolean;
  partSize: number;
  transport: 'direct' | 'relay';
  parts: UploadPartDigest[];
};

export type DirectPartGrant = {
  url: string;
  partNumber: number;
  expires: number;
};

export type DirectPartReplay = {
  replay: true;
  session: UploadSession;
};

export type DeviceAuthHeaders = {
  Authorization: string;
  'X-Openbacky': '1';
  Origin: string;
};

export type Capabilities = {
  nativeSync: boolean;
  pluginVersion: number;
  platform: NativePlatform | 'web';
  androidSdk: number | null;
  minSdk: number;
  selectedMediaAccess: boolean;
  userInitiatedTransfer: boolean;
  pickedUpload: boolean;
  /** Absent on older Android builds, which would ignore album targets and upload to the Library instead. */
  albumUpload?: boolean;
  albumPersonalCopy?: boolean;
  /** The ShareSheet plugin is safe to call. Absent on 0.4.32 and older, whose sheet crashed the app. */
  shareSheet?: boolean;
  folderBackup: boolean;
  instantFolderBackup?: boolean;
  folderUploadCounts?: boolean;
  backgroundMatching?: boolean;
  documentBackup?: boolean;
  /** Absent on older Android builds. */
  downloadTracking?: boolean;
  deviceCleanup?: boolean;
  deviceLibrary?: boolean;
  devicePhotoOriginal?: boolean;
  deviceVideoPlayback?: boolean;
  deviceMediaSort?: boolean;
  deviceContentDates?: boolean;
  deviceStatusCache?: boolean;
  deviceTrash?: boolean;
  nativePush: NativePushCapability;
  cleartextAllowed: boolean;
};

export type PermissionAccess = 'none' | 'selected' | 'full';
export type PermissionState = {
  images: PermissionAccess;
  videos: PermissionAccess;
  notifications: 'denied' | 'granted' | 'unknown';
  limitedAccess: boolean;
};

export type MediaAccessRequest = {
  images: boolean;
  videos: boolean;
};

export type SyncDestination = {
  connectorId: string | null;
  parentId: string | null;
};

export type DeviceSyncDestination = {
  id: string;
  name: string;
  kind: 'managed' | 'connector';
  connectorId: string | null;
  writable: boolean;
};

export type DeviceSyncFolder = {
  id: string;
  name: string;
  parentId: string | null;
  connectorId: string | null;
};

export type DeviceSyncDestinationsResponse = {
  destinations: DeviceSyncDestination[];
  folders: DeviceSyncFolder[];
  nextCursor: string | null;
};

export type SyncSettings = {
  enabled: boolean;
  paused: boolean;
  mediaTypes: MediaKind[];
  destination: SyncDestination | null;
  constraints: BackupConstraint[];
  baselineAt: number | null;
  includeExisting: boolean;
  sourceFolders: string[] | null;
  preserveFolders: boolean;
  createAlbums: boolean;
};

export type DeviceCleanupSettings = {retentionMonths:number;reminders:boolean};
export type DeviceCleanupRequest = {items:DeviceMediaSelection[];deviceSessionId:string;retentionMonths:number};

export type DeviceMediaSelection = {id:string;revision:string};
/** Optional pixel edge; older bridges ignore it. Android bounds requests to 256–1024. */
export type DeviceThumbnailRequest = {items:DeviceMediaSelection[];size?:number};
export type DeviceMediaBackup = {jobId:string;state:UploadJobState;entryId:string|null;destination:SyncDestination|null};
export type DeviceCachedStatus = {state:'backed-up'|'not-backed-up';entryId:string|null;checkedAt:number};
export type DeviceStatusCacheRequest = {accountId:string;origin:string;deviceSessionId:string;items:(DeviceMediaSelection&Pick<DeviceCachedStatus,'state'|'entryId'>)[]};
export type DeviceMedia = DeviceMediaSelection & {name:string;kind:MediaKind;mime?:string|null;size:number;addedAt:number;takenAt?:number|null;modifiedAt:number;folderId:string;folderPath:string;backups:DeviceMediaBackup[];cachedStatus?:DeviceCachedStatus};
export type DeviceMediaPage = {items:DeviceMedia[];total:number;deviceTotal?:number;snapshot?:string;nextCursor:string|null;limitedAccess:boolean;deviceSessionId:string|null;origin:string|null};
export type DeviceMediaSort = 'newest'|'largest'|'smallest';
export type DeviceMediaQuery = {ids?:string[];cursor?:string|null;limit?:number;folder?:string;search?:string;cacheAccountId?:string;sort?:DeviceMediaSort|'content';takenFromMs?:number;takenUntilMs?:number};
export type DeviceUploadRequest = {items:DeviceMediaSelection[];destination:SyncDestination;preserveFolders:boolean;createAlbums:boolean;deviceSessionId:string};
export type DeviceUploadResult = {jobs:{id:string;state:UploadJobState}[];skipped:number};

export type LocalMediaFolder = {id:string;name:string;path:string;images:number;videos:number;documents?:number;uploaded?:{images:number;videos:number;documents:number}};
/** A cache account requests fresh positive display counts for accessible photos and videos. */
export type LocalMediaFolderQuery = {destination?:SyncDestination;deviceSessionId:string;matchAccountId?:string;cacheAccountId?:string};
export type LocalMediaFolders = {folders:LocalMediaFolder[];limitedAccess:boolean};

export type SyncSettingsPatch = Partial<Omit<SyncSettings, 'baselineAt' | 'includeExisting'>> & {
  /** Suppress the immediate scan when enqueueExisting follows; periodic recovery stays enabled. */
  scanAfterSave?: boolean;
  destination?: SyncDestination | null;
};

export type SyncCounts = {
  queued: number;
  active: number;
  complete: number;
  waiting: number;
  blocked: number;
  failed: number;
};

/** Totals for one persisted upload batch, including its completed files. */
export type UploadProgress = {counts:SyncCounts;totalFiles:number;confirmedBytes:number;totalBytes:number};
export type UploadProgressGroup = UploadProgress & {source:'picked'|'media';sourceFolder:{id:string;name:string}|null;destination:PickedUploadDestination|null};
export type UploadBatchProgress = UploadProgress & {batchId:string|null;groups:UploadProgressGroup[]};

export type SyncStatus = {
  enrolled: boolean;
  origin: string | null;
  deviceSessionId: string | null;
  settings: SyncSettings;
  permission: PermissionState;
  counts: SyncCounts;
  /** Total file size in bytes for the jobs counted in counts.queued. */
  queuedBytes?: number;
  uploadProgress?: UploadBatchProgress;
  /** Automatic media jobs only; older apps expose combined counts. */
  backupCounts?: SyncCounts;
  /** Native matching is independent of automatic uploads and survives closing the screen. */
  matching?: BackupMatchingStatus;
  lastRunAt: number | null;
  lastErrorCode: NativeErrorCode | null;
  stopped: boolean;
};

/** Scoped remote metadata only. These matching hints never authorize local cleanup. */
export type BackupCopySummary={id:string;size:number;connectorId:string|null;parentId:string|null;revision:string};
export type BackupMatchCatalog={accountId:string;entries:BackupCopySummary[];nextCursor:string|null;revision?:string|null;unchanged?:boolean;bulk?:boolean};
export type BackupMatchCheck={id:string;size:number}&({entryId:string;revision:string}|{fingerprint:string;firstDigest:string});
export type BackupMatchCheckResponse={accountId:string;results:{id:string;entry:BackupCopySummary|null}[]};

export type BackupMatchingStatus = {
  metrics?:Partial<Record<'elapsedMs'|'sessionMs'|'catalogMs'|'localMetadataMs'|'cacheReadMs'|'hashMs'|'remoteCheckMs'|'persistMs'|'sessionChecks'|'receiptCheckMs'|'receiptCheckCalls'|'hashCheckMs'|'hashCheckCalls'|'fingerprintMs'|'fingerprintCalls'|'availableMs'|'availableCalls'|'recordCopyMs'|'prefixHashMs'|'prefixCheckMs'|'prefixCheckCalls'|'prefixRuledOut',number>>;
  state:'idle'|'queued'|'running'|'complete'|'waiting'|'unavailable'|'unsupported';
  accountId:string|null;
  deviceSessionId:string|null;
  origin:string|null;
  total:number;
  checked:number;
  matched:number;
  reused:number;
  updatedAt:number;
  completedAt:number|null;
  errorCode:NativeErrorCode|null;
};

export type DiagnosticExport = {
  contractVersion: typeof ANDROID_NATIVE_CONTRACT_VERSION;
  generatedAt: number;
  enrolled: boolean;
  enabled: boolean;
  paused: boolean;
  stopped: boolean;
  lastRunAt: number | null;
  lastErrorCode: NativeErrorCode | null;
  counts: SyncCounts;
  discovered: number;
  confirmedBytes: number;
  retriesByCategory: Record<string, number>;
  blockedByState: Record<string, number>;
  lastReconciliationAt: number | null;
  pushMode: NativePushAvailability | null;
  pushRegistered: boolean | null;
  requestIds: string[];
};

export type JobQuery = {
  states?: UploadJobState[];
  cursor?: string | null;
  limit?: number;
  /** Incremental completion history; ignored by older Android apps. */
  updatedAfter?: number;
};

export type NativeDownload = {
  id:string; name:string; state:'queued'|'running'|'waiting'|'complete'|'failed';
  received:number; total:number; createdAt:number;
};

export type UploadJobSummary = {
  source?: 'media'|'picked';
  /** Display-only local folder provenance; absent on older Android apps and system-picked files. */
  sourceFolder?: {id:string;name:string} | null;
  updatedAt?: number;
  name?: string | null;
  id: string;
  state: UploadJobState;
  mediaKey: string;
  mime: string | null;
  size: number;
  confirmedOffset: number;
  attempts: number;
  nextAttemptAt: number | null;
  errorCode: NativeErrorCode | null;
  destination: PickedUploadDestination | null;
  entryId: string | null;
};

export type JobPage = {
  jobs: UploadJobSummary[];
  nextCursor: string | null;
};

export type FolderUploadQuery = {folderId:string;mediaTypes:MediaKind[]};
export type FolderUploadPreview = {count:number;size:number;revision:string};

export type ExistingMediaQuery = {
  images: boolean;
  videos: boolean;
  documents?: boolean;
  limit?: number;
};

export type JobSelection = { ids: string[] } | { allFailed: true } | { allUnfinished: true };

/**
 * An own-space folder, or one album the user may contribute to: `albumId` for owned and household
 * albums, `albumShareId` for an album shared with this account. Album targets need `albumUpload`
 * and leave `connectorId`/`parentId` null; the server picks the album's destination folder.
 * Shared folders and guest uploads stay in the WebView uploader.
 */
export type PickedUploadDestination = SyncDestination & {
  albumId?: string | null;
  albumShareId?: string | null;
};

export type PickUploadsRequest = {
  destination: PickedUploadDestination;
  mimeTypes?: string[];
  picker?: 'files' | 'photos';
  alsoSaveToMyStorage?: boolean;
};

/** Incoming Android shares expose only opaque batch/session identity; source URIs stay native. */
export type SharedImportPending = {batchId:string;count:number;deviceSessionId:string|null;origin:string|null};
export type SharedImportPlugin = {
  getPending():Promise<{pending:SharedImportPending|null}>;
  upload(input:{batchId:string;deviceSessionId:string;destination:PickedUploadDestination;alsoSaveToMyStorage?:boolean}):Promise<PickUploadsResult>;
  cancel(input:{batchId:string}):Promise<CommandResult>;
};

export type PickUploadsResult = CommandResult & { skipped: number };

/** Android's share sheet for a link: plain text only, never files or URI grants. Older apps lack it; callers fall back. */
export type ShareSheetPlugin = {
  sendText(input:{text:string;title?:string}):Promise<Record<string,never>>;
};

export type CommandResult = {
  status: SyncCommandStatus;
  accepted: number;
  code?: NativeErrorCode;
};

export type Enrollment = {
  id: string;
  token: string;
  origin: string;
};

export type SyncEvent = {
  kind: 'syncStateChanged';
  status: SyncStatus;
};

export type CollaborationPushResult = {
  ok: boolean;
  pushRegistered: boolean;
  code?: NativeErrorCode;
  nativePush?: NativePushCapability;
};

export type NativeSyncPlugin = {
  getCapabilities(): Promise<Capabilities>;
  viewerNetwork(): Promise<{unmetered:boolean}>;
  getPermissionState(): Promise<PermissionState>;
  requestMediaAccess(options: MediaAccessRequest): Promise<PermissionState>;
  openMediaAccessSettings(): Promise<PermissionState>;
  listMediaFolders(query?:LocalMediaFolderQuery): Promise<LocalMediaFolders>;
  checkDeviceBackups(input:{deviceSessionId:string}): Promise<CommandResult>;
  chooseDocumentFolder(): Promise<CommandResult>;
  previewFolderUpload(input:FolderUploadQuery): Promise<FolderUploadPreview>;
  uploadFolder(input:FolderUploadQuery&FolderUploadPreview&{destination:SyncDestination;preserveFolders:boolean;createAlbums:boolean;deviceSessionId:string}): Promise<CommandResult>;
  listDeviceMedia(query:DeviceMediaQuery): Promise<DeviceMediaPage>;
  cacheDeviceMediaStatus(input:DeviceStatusCacheRequest): Promise<CommandResult>;
  deviceThumbnail(input:DeviceThumbnailRequest): Promise<{data:string|null}>;
  prepareDevicePhoto(input:{items:DeviceMediaSelection[]}): Promise<{ticket:string|null}>;
  prepareDeviceVideo(input:{items:DeviceMediaSelection[]}|{path:string}): Promise<{ticket:string|null}>;
  releaseDeviceVideo(input:{ticket:string}): Promise<void>;
  openDeviceMedia(input:{items:DeviceMediaSelection[]}): Promise<CommandResult>;
  uploadDeviceMedia(input:DeviceUploadRequest): Promise<DeviceUploadResult>;
  getDeviceCleanupSettings(): Promise<DeviceCleanupSettings>;
  updateDeviceCleanupSettings(input:DeviceCleanupSettings): Promise<DeviceCleanupSettings>;
  snoozeDeviceCleanup(): Promise<CommandResult>;
  cleanupDeviceMedia(input:DeviceCleanupRequest): Promise<CommandResult>;
  trashDeviceMedia(input:{items:DeviceMediaSelection[]}): Promise<CommandResult>;
  verifyDeviceCopy(input:{items:DeviceMediaSelection[];entryId:string;destination:SyncDestination;deviceSessionId:string;digests:string[]}): Promise<{verified:boolean}>;
  getSettings(): Promise<SyncSettings>;
  updateSettings(patch: SyncSettingsPatch): Promise<SyncSettings>;
  getStatus(): Promise<SyncStatus>;
  listJobs(query: JobQuery): Promise<JobPage>;
  listDownloads(): Promise<{downloads:NativeDownload[]}>;
  cancelDownload(input:{id:string}): Promise<CommandResult>;
  openDownload(input:{id:string}): Promise<CommandResult>;
  scanNow(): Promise<CommandResult>;
  enqueueExisting(query: ExistingMediaQuery): Promise<CommandResult>;
  pickUploads(request: PickUploadsRequest): Promise<PickUploadsResult>;
  pause(): Promise<CommandResult>;
  resume(): Promise<CommandResult>;
  retryJobs(input: JobSelection): Promise<CommandResult>;
  cancelJobs(input: JobSelection): Promise<CommandResult>;
  /** Auto Backup choices kept at this phone's last plain sign-out come back when the server names the same account
   *  at activation; `restoreBackup: false` (the Device backup screen's own connect, which saves fresh choices) uses
   *  them up instead. Older apps ignore it. */
  completeEnrollment(input: Enrollment & { restoreBackup?: boolean }): Promise<DeviceSessionSummary>;
  /** `keepBackup` (a plain sign-out) keeps the Auto Backup choices for the account this session acts for; without it they are forgotten. */
  signOut(options?: { keepBackup?: boolean }): Promise<CommandResult>;
  enableCollaborationPush(): Promise<CollaborationPushResult>;
  disableCollaborationPush(): Promise<CollaborationPushResult>;
  exportDiagnostics(): Promise<DiagnosticExport>;
  addListener(event: 'syncStateChanged', listener: (event: SyncEvent) => void): Promise<{ remove: () => Promise<void> }>;
};

export const DEVICE_FORBIDDEN_PATHS = [
  '/api/auth/setup',
  '/api/users',
  '/api/connectors',
  '/api/shares',
  '/api/albums',
  '/api/trash',
  '/api/entries',
] as const;

export const DEVICE_ALLOWED_METHODS = [
  'POST /api/device-sessions/prepare',
  'POST /api/device-sessions/{id}/activate',
  'GET /api/device-sessions',
  'DELETE /api/device-sessions/{id}',
  'PUT /api/device-sessions/{id}/push',
  'DELETE /api/device-sessions/{id}/push',
  'GET /api/device-sync/destinations',
  'GET /api/device-sync/matches',
  'POST /api/device-sync/matches/check',
  'GET /api/device-sync/matches/{id}/status',
  'GET /api/device-sync/matches/{id}/fingerprint',
  'POST /api/device-sync/target',
  'POST /api/device-sync/album-item',
  'GET /api/uploads',
  'POST /api/uploads',
  'GET /api/uploads/{id}',
  'PATCH /api/uploads/{id}',
  'DELETE /api/uploads/{id}',
  'POST /api/uploads/{id}/parts',
  'POST /api/uploads/{id}/parts/{partNumber}',
  'POST /api/uploads/{id}/complete',
  'GET /api/notifications',
  'GET /api/auth/status',
] as const;

export const DEFAULT_SYNC_SETTINGS: SyncSettings = {
  enabled: false,
  paused: false,
  mediaTypes: ['image', 'video'],
  destination: null,
  constraints: ['unmetered'],
  baselineAt: null,
  includeExisting: false,
  sourceFolders: null,
  preserveFolders: false,
  createAlbums: false,
};

export const WEB_CAPABILITIES: Capabilities = {
  nativeSync: false,
  pluginVersion: ANDROID_NATIVE_CONTRACT_VERSION,
  platform: 'web',
  androidSdk: null,
  minSdk: ANDROID_MIN_SDK,
  selectedMediaAccess: false,
  userInitiatedTransfer: false,
  pickedUpload: false,
  albumUpload: false,
  folderBackup: false,
  nativePush: { available: false, provider: null, mode: 'unavailable', reason: 'web' },
  cleartextAllowed: false,
};

export const EMPTY_COUNTS: SyncCounts = {
  queued: 0, active: 0, complete: 0, waiting: 0, blocked: 0, failed: 0,
};

export const EMPTY_DIAGNOSTICS: DiagnosticExport = {
  contractVersion: ANDROID_NATIVE_CONTRACT_VERSION,
  generatedAt: 0,
  enrolled: false,
  enabled: false,
  paused: false,
  stopped: false,
  lastRunAt: null,
  lastErrorCode: null,
  counts: EMPTY_COUNTS,
  discovered: 0,
  confirmedBytes: 0,
  retriesByCategory: {},
  blockedByState: {},
  lastReconciliationAt: null,
  pushMode: null,
  pushRegistered: null,
  requestIds: [],
};

/** Foreground hosted sign-in only. The ID token is transient and never a backup credential. */
export interface NativeGoogleSignInPlugin {
  signIn(options:{clientId:string;nonce:string}):Promise<{credential:string}>;
  signOut():Promise<void>;
}
