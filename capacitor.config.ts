import type { CapacitorConfig } from '@capacitor/cli';

const liveUrl = process.env.CAP_SERVER_URL?.replace(/\/$/, '') || 'https://app.openbacky.com';

const config: CapacitorConfig = {
  appId: 'app.openbacky.android',
  appName: 'openBacky',
  webDir: 'build',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: Boolean(process.env.CAP_SERVER_URL),
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      style: 'LIGHT',
    },
  },
  server: {
    androidScheme: 'https',
    url: liveUrl,
    cleartext: liveUrl.startsWith('http://'),
  },
};

export default config;
