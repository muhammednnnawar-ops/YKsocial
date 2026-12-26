import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.novelallin.social',
  appName: 'Novel Social',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#232a4f',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#232a4f',
    },
  },
};

export default config;
