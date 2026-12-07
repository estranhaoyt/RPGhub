const { contextBridge, ipcRenderer } = require('electron');

// Só o ecrã inicial: escolher o papel. Nada daqui chega às janelas da mesa.
contextBridge.exposeInMainWorld('rpgStart', {
  recent: () => ipcRenderer.invoke('start:recent'),
  host: () => ipcRenderer.invoke('start:host'),
  discover: () => ipcRenderer.invoke('start:discover'),
  paste: () => ipcRenderer.invoke('start:paste'),
  join: (address, code) => ipcRenderer.invoke('start:join', address, code),
  quit: () => ipcRenderer.invoke('rpg:quit'),
  onKey: (callback) => ipcRenderer.on('start:key', (_event, key) => callback(String(key))),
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
