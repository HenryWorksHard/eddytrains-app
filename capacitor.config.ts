import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.eddytrains.app',
  appName: 'CMPD Fitness',
  webDir: 'out',
  server: {
    // Load from live URL in production
    url: 'https://app.cmpdcollective.com',
    cleartext: false
  },
  ios: {
    contentInset: 'automatic',
    backgroundColor: '#000000'
  },
  android: {
    backgroundColor: '#000000'
  },
  plugins: {
    SplashScreen: {
      // A backstop, not a delay. NativeShell calls SplashScreen.hide() the
      // moment the web app mounts, which fades the splash out early; this
      // timer then finds nothing to hide. It only decides what a slow load
      // looks like: 2s left a black screen between the splash and the live
      // site on a cold start (up to 35s on a fresh simulator), which on slow
      // review Wi-Fi reads as a broken app. 15s covers the slow tail and
      // still lets go if the site is genuinely unreachable.
      launchShowDuration: 15000,
      launchAutoHide: true,
      backgroundColor: '#000000',
      showSpinner: false
    },
    StatusBar: {
      style: 'dark',
      backgroundColor: '#000000'
    }
  }
};

export default config;
