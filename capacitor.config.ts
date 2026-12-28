import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.zhoufeiersi.papermemo',
  appName: '纸笺计划',
  webDir: 'dist',
  android: {
    backgroundColor: '#FAF6ED',
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#2F694C',
    },
  },
};

export default config;
