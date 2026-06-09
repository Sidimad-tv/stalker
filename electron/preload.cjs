const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  // Player controls
  play: (options) => ipcRenderer.invoke('player:play', options),
  stop: (options) => ipcRenderer.invoke('player:stop', options),
  stopAll: () => ipcRenderer.invoke('player:stopAll'),
  pause: (options) => ipcRenderer.invoke('player:pause', options),
  setVolume: (options) => ipcRenderer.invoke('player:volume', options),
  getStatus: (options) => ipcRenderer.invoke('player:status', options),

  // Dialogs
  openPlayerDialog: () => ipcRenderer.invoke('dialog:openPlayer'),

  // Auto-detect players on system
  detectPlayers: () => ipcRenderer.invoke('player:detect'),
});
