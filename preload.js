const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('browser', {
  act: (name, arg) => ipcRenderer.send('act', name, arg),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onFocus: (fn) => ipcRenderer.on('focus', fn)
});
