import {Capacitor,registerPlugin} from '@capacitor/core';
import type {NativeAppLockPlugin} from './native-sync-contract';

export const NativeAppLock=registerPlugin<NativeAppLockPlugin>('AppLock');
export function isAppLockAvailable(){return Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('AppLock');}
