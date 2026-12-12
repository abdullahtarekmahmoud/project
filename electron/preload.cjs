const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fresnelSecureStore', Object.freeze({
  getGeminiKey: () => ipcRenderer.invoke('fresnel:gemini-key:get'),
  setGeminiKey: (key) => ipcRenderer.invoke('fresnel:gemini-key:set', key),
  deleteGeminiKey: () => ipcRenderer.invoke('fresnel:gemini-key:delete')
}));
