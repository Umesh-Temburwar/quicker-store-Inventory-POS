import type { CapacitorConfig } from '@capacitor/cli';

const isProdBuild = process.env.NODE_ENV === 'production';

const config: CapacitorConfig = {
  appId: 'com.yogeshwari.dairyinventory',
  appName: 'Quicker Store',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: !isProdBuild,
  },
  android: {
    allowMixedContent: !isProdBuild,
    captureInput: true,
    webContentsDebuggingEnabled: !isProdBuild,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#FFFDF9',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#B45309',
    },
    Keyboard: {
      resize: 'body',
      style: 'DARK',
      resizeOnFullScreen: true,
    },
  },
};

export default config;
