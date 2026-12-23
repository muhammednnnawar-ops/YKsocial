import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novelallin.social',
  appName: 'Novel Social',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F6F3ED',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#F6F3ED',
    },
  },
};

export default config;
