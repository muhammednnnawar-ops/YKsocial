import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yksocial.studio',
  appName: 'YKsocial',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F7F6F2',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#F7F6F2',
    },
  },
};

export default config;
