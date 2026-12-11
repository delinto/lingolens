import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.delinto.lingolens',
  appName: 'LingoLens',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#0b0e14',
  },
};

export default config;
