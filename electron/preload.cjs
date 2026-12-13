const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fresnelDesktop', {
  getVersion: () => ipcRenderer.invoke('fresnel:get-version'),
  checkForUpdates: () => ipcRenderer.invoke('fresnel:check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('fresnel:install-update'),
  onUpdateStatus: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('fresnel:update-status', listener);
    return () => ipcRenderer.removeListener('fresnel:update-status', listener);
  }
});
