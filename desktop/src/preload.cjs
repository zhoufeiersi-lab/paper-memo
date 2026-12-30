const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('paperMemoDesktop', {
  isDesktop: true,
  platform: process.platform,
  showReminderNotification: (payload) => ipcRenderer.invoke('desktop:notify', payload),
  onSyncNow: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('desktop:sync-now', listener);
    return () => {
      ipcRenderer.removeListener('desktop:sync-now', listener);
    };
  },
});
