const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resonanceDesktop', {
  platform: process.platform,
  version: process.versions.electron,
  nativeEngines: false,
});

contextBridge.exposeInMainWorld('resonanceFS', {
  // working folder — all fs.* paths are relative to the chosen root and jailed to it
  pickRoot: () => ipcRenderer.invoke('fs:pickRoot'),
  setRoot: (absPath) => ipcRenderer.invoke('fs:setRoot', absPath),
  stat: (rel) => ipcRenderer.invoke('fs:stat', rel),
  readDir: (rel) => ipcRenderer.invoke('fs:readDir', rel),
  isDirEmpty: (rel) => ipcRenderer.invoke('fs:isDirEmpty', rel),
  readFile: (rel) => ipcRenderer.invoke('fs:readFile', rel),
  readFilePart: (rel, offset, length) => ipcRenderer.invoke('fs:readFilePart', rel, offset, length),
  writeFile: (rel, data) => ipcRenderer.invoke('fs:writeFile', rel, data),
  appendFile: (rel, data) => ipcRenderer.invoke('fs:appendFile', rel, data),
  mkdirp: (rel) => ipcRenderer.invoke('fs:mkdirp', rel),
  remove: (rel) => ipcRenderer.invoke('fs:remove', rel),
  importAsset: (relDir, baseName) => ipcRenderer.invoke('fs:importAsset', relDir, baseName),
  rename: (relFrom, relTo) => ipcRenderer.invoke('fs:rename', relFrom, relTo),

  watchStart: () => ipcRenderer.invoke('fs:watchStart'),
  watchStop: () => ipcRenderer.invoke('fs:watchStop'),
  onChange: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('fs:change', handler);
    return () => ipcRenderer.removeListener('fs:change', handler);
  },

  getSetting: (key) => ipcRenderer.invoke('cfg:get', key),
  setSetting: (key, value) => ipcRenderer.invoke('cfg:set', key, value),
  getSecret: (key) => ipcRenderer.invoke('secret:get', key),
  setSecret: (key, value) => ipcRenderer.invoke('secret:set', key, value),
});

// OP-1 machine bridge: detect the connected OP-1 disk and push packs onto it.
// Writes only ever land in drum/user and conventions/ of the detected device
// (enforced main-side by the device path jail).
contextBridge.exposeInMainWorld('resonanceOP1', {
  detect: () => ipcRenderer.invoke('op1:detect'),
  rescan: () => ipcRenderer.invoke('op1:rescan'),
  listPacks: () => ipcRenderer.invoke('op1:listPacks'),
  sendPack: (payload) => ipcRenderer.invoke('op1:sendPack', payload),
});

contextBridge.exposeInMainWorld('resonanceTools', {
  list: () => ipcRenderer.invoke('tools:list'),
  run: (id) => ipcRenderer.invoke('tools:run', id),
  stop: () => ipcRenderer.invoke('tools:stop'),
  status: () => ipcRenderer.invoke('tools:status'),
  onOutput: (cb) => ipcRenderer.on('tools:output', (_e, p) => cb(p)),
  onDone: (cb) => ipcRenderer.on('tools:done', (_e, p) => cb(p)),
});
