const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('powervoltDesktop', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('powervolt:get-app-info'),
  getUpdateState: () => ipcRenderer.invoke('powervolt:get-update-state'),
  checkForUpdates: () => ipcRenderer.invoke('powervolt:check-updates'),
  downloadUpdate: () => ipcRenderer.invoke('powervolt:download-update'),
  installUpdate: () => ipcRenderer.invoke('powervolt:install-update'),
  openBackupsFolder: () => ipcRenderer.invoke('powervolt:open-backups-folder'),
  onUpdateStatus: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('powervolt:update-status', handler);
    return () => ipcRenderer.removeListener('powervolt:update-status', handler);
  },
});
