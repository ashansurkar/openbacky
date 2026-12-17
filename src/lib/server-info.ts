import {ANDROID_NATIVE_CONTRACT_VERSION} from './native-sync-contract';

// Public, unauthenticated description of a server, so apps can connect to hosted openBacky or any
// self-hosted version and negotiate features instead of failing at runtime. Never add secrets,
// account data or anything an anonymous visitor should not see.
export type ServerEdition='hosted'|'self-hosted';
export type ServerFeatures={
  /** The server implements the native device-backup API for the contract range below. */
  deviceBackup:boolean;
  /** The server can deliver native push notifications to the Android app. */
  nativePush:boolean;
  passkeys:boolean;
  emailSignIn:boolean;
  googleSignIn:boolean;
  /** A home-network listener is configured, so apps can upload and stream over the local network. Self-hosted only. */
  homeRoutes:boolean;
};
export type ServerInfo={
  product:'openBacky';
  edition:ServerEdition;
  version:string;
  revision:string|null;
  /** The exact origin the server uses for sign-in checks and device enrollment. */
  origin:string|null;
  nativeContract:{min:number;max:number};
  features:ServerFeatures;
};

export const SERVER_INFO_PATH='/api/server-info';
export const SERVER_NATIVE_CONTRACT={min:ANDROID_NATIVE_CONTRACT_VERSION,max:ANDROID_NATIVE_CONTRACT_VERSION} as const;

export function serverInfo(input:{edition:ServerEdition;version:string;revision?:string|null;origin:string|null;features:ServerFeatures}):ServerInfo{
  return {product:'openBacky',edition:input.edition,version:input.version,revision:input.revision??null,origin:input.origin,
    nativeContract:{...SERVER_NATIVE_CONTRACT},features:{...input.features}};
}

/** True when an app speaking `appContract` can use the server's native features at all. */
export function nativeContractSupported(info:Pick<ServerInfo,'nativeContract'>,appContract:number){
  return Number.isInteger(appContract)&&appContract>=info.nativeContract.min&&appContract<=info.nativeContract.max;
}
