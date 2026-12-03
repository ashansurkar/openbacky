import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export type MagicClient = 'android';
export type MagicSurface = 'native-android' | 'android-browser' | 'other';
export type MagicHandoff = { token: string; client: MagicClient | null };

export function magicClient(value: unknown): MagicClient | null {
  return value === 'android' ? 'android' : null;
}

export function parseMagicHandoff(hashOrUrl: string): MagicHandoff | null {
  let hash = hashOrUrl;
  try {
    if (/^[a-z][a-z0-9+.-]*:/i.test(hashOrUrl)) {
      const url = new URL(hashOrUrl);
      hash = url.hash || (url.protocol === 'openbacky:' && url.hostname === 'app' && url.pathname === '/login' ? url.search : '');
    }
  } catch {
    return null;
  }
  const params = new URLSearchParams(hash.startsWith('#') || hash.startsWith('?') ? hash.slice(1) : hash);
  const token = params.get('magic') || '';
  if (!tokenPattern.test(token)) return null;
  return { token, client: magicClient(params.get('client')) };
}

export function magicSurface(): MagicSurface {
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') return 'native-android';
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) return 'android-browser';
  return 'other';
}

export function shouldHandoffMagic(handoff: MagicHandoff, surface = magicSurface()): boolean {
  return handoff.client === 'android' && surface !== 'native-android';
}

export function androidAppMagicUrl(handoff: MagicHandoff): string {
  return `intent://app/login?magic=${handoff.token}&client=android#Intent;scheme=openbacky;package=app.openbacky.android;end`;
}

export function listenMagicHandoff(onHandoff: (handoff: MagicHandoff) => void) {
  if (!Capacitor.isNativePlatform()) return () => {};
  let removed = false;
  let handle: { remove: () => Promise<void> } | undefined;
  const emit = (url: string) => {
    if (removed) return;
    const handoff = parseMagicHandoff(url);
    if (handoff) onHandoff(handoff);
  };
  // MainActivity.loadUrl can be a same-document navigation when /login is
  // already open. No mount or appUrlOpen runs for that fragment-only change.
  // Route/popstate handling may already have cleaned location by this point.
  const hashChange = (event: HashChangeEvent) => emit(event.newURL);
  window.addEventListener('hashchange', hashChange);
  void App.getLaunchUrl().then((launch) => {
    if (!removed && launch?.url) emit(launch.url);
  });
  void App.addListener('appUrlOpen', (event) => emit(event.url)).then((listener) => {
    if (removed) void listener.remove();
    else handle = listener;
  });
  return () => {
    removed = true;
    window.removeEventListener('hashchange', hashChange);
    if (handle) void handle.remove();
  };
}
