const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fresnelSecureStore', Object.freeze({
  getGeminiKey: () => ipcRenderer.invoke('fresnel:gemini-key:get'),
  setGeminiKey: (key) => ipcRenderer.invoke('fresnel:gemini-key:set', key),
  deleteGeminiKey: () => ipcRenderer.invoke('fresnel:gemini-key:delete'),
  getProviderKey: (provider) => ipcRenderer.invoke('fresnel:provider-key:get', provider),
  setProviderKey: (provider, key) => ipcRenderer.invoke('fresnel:provider-key:set', provider, key),
  deleteProviderKey: (provider) => ipcRenderer.invoke('fresnel:provider-key:delete', provider)
}));
