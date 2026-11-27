const { contextBridge, ipcRenderer } = require('electron');

// Ponte mínima e explícita: só estas quatro ações chegam à interface.
contextBridge.exposeInMainWorld('rpgDesktop', {
  version: process.versions.electron,
  openFolder: () => ipcRenderer.invoke('rpg:openFolder'),
  changeFolder: () => ipcRenderer.invoke('rpg:changeFolder'),
  toggleFullscreen: () => ipcRenderer.invoke('rpg:fullscreen'),
  quit: () => ipcRenderer.invoke('rpg:quit'),
});

contextBridge.exposeInMainWorld('rpgPrefs', {
  get: (key) => ipcRenderer.sendSync('prefs:get', key),
  set: (key, value) => ipcRenderer.sendSync('prefs:set', key, value),
});

contextBridge.exposeInMainWorld('rpgUpdate', {
  check: () => ipcRenderer.invoke('update:check'),
  install: () => ipcRenderer.invoke('update:install'),
  openPage: () => ipcRenderer.invoke('update:openPage'),
  onProgress: (callback) => ipcRenderer.on('update:progress', (_event, pct) => callback(Number(pct))),
});
