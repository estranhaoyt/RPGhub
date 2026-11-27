const { contextBridge, ipcRenderer } = require('electron');

// O jogador só pode sair da mesa. Não há acesso a pastas nem aos ficheiros do mestre.
contextBridge.exposeInMainWorld('rpgPlayer', {
  leave: () => ipcRenderer.invoke('player:leave'),
  toggleFullscreen: () => ipcRenderer.invoke('rpg:fullscreen'),
});

contextBridge.exposeInMainWorld('rpgPrefs', {
  get: (key) => ipcRenderer.sendSync('prefs:get', key),
  set: (key, value) => ipcRenderer.sendSync('prefs:set', key, value),
});
