import {Capacitor,registerPlugin} from '@capacitor/core';
import type {NativeGoogleSignInPlugin} from './native-sync-contract';
export const googleSignIn=registerPlugin<NativeGoogleSignInPlugin>('GoogleSignIn');
export async function clearGoogleCredentialState(){
 if(Capacitor.isNativePlatform()&&Capacitor.isPluginAvailable('GoogleSignIn'))try{await googleSignIn.signOut();}catch{/* The server session is already revoked; account selection remains explicit. */}
 else if(typeof window!=='undefined')(window as any).google?.accounts?.id?.disableAutoSelect();
}
