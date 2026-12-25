import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novelallin.social',
  appName: 'Novel Social',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#111317',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#111317',
    },
  },
};

export default config;
