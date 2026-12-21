// Bridge for the toolbar of a browser tab in its own window. It reaches
// only that window's tab; the page below has no bridge at all.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('prgBrowserWindow', {
  getState: () => ipcRenderer.invoke('browserwin:getState'),
  navigate: (text) => ipcRenderer.invoke('browserwin:navigate', String(text || '')),
  action: (name) => ipcRenderer.invoke('browserwin:action', String(name || '')),
  setViewport: (rect) => ipcRenderer.invoke('browserwin:setViewport', rect),
  attach: () => ipcRenderer.invoke('browserwin:attach'),
  pin: (on) => ipcRenderer.invoke('browserwin:pin', on === true),
  windowAction: (name) => ipcRenderer.invoke('browserwin:window', String(name || '')),
  onState: (callback) => ipcRenderer.on('browserwin:state', (_, state) => callback(state)),
  onCommand: (callback) => ipcRenderer.on('browserwin:command', (_, command) => callback(command)),
})
