const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('resonanceFS', {
  // working folder — all fs.* paths are relative to the chosen root and jailed to it
  pickRoot: () => ipcRenderer.invoke('fs:pickRoot'),
  setRoot: (absPath) => ipcRenderer.invoke('fs:setRoot', absPath),
  lockLibraryMutation: (expectedRoot) => ipcRenderer.invoke('fs:lockLibraryMutation', expectedRoot),
  unlockLibraryMutation: (token) => ipcRenderer.invoke('fs:unlockLibraryMutation', token),
  stat: (rel, expectedRoot) => ipcRenderer.invoke('fs:stat', rel, expectedRoot),
  readDir: (rel, options) => ipcRenderer.invoke('fs:readDir', rel, options),
  isDirEmpty: (rel) => ipcRenderer.invoke('fs:isDirEmpty', rel),
  readAudioBounded: (rel,expectedRoot) => ipcRenderer.invoke('fs:readAudioBounded',rel,expectedRoot),
  readFile: (rel, expectedRoot) => ipcRenderer.invoke('fs:readFile', rel, expectedRoot),
  readFilePart: (rel, offset, length, expectedRoot) => ipcRenderer.invoke('fs:readFilePart', rel, offset, length, expectedRoot),
  writeFile: (rel, data, expectedRoot) => ipcRenderer.invoke('fs:writeFile', rel, data, expectedRoot),
  writeFileExclusive: (rel, data, expectedRoot) => ipcRenderer.invoke('fs:writeFileExclusive', rel, data, expectedRoot),
  writeFileAtomic: (rel, data, expectedRoot) => ipcRenderer.invoke('fs:writeFileAtomic', rel, data, expectedRoot),
  appendFile: (rel, data, expectedRoot) => ipcRenderer.invoke('fs:appendFile', rel, data, expectedRoot),
  mkdirp: (rel, expectedRoot) => ipcRenderer.invoke('fs:mkdirp', rel, expectedRoot),
  remove: (rel, expectedRoot) => ipcRenderer.invoke('fs:remove', rel, expectedRoot),
  importAsset: (relDir, baseName, expectedRoot) => ipcRenderer.invoke('fs:importAsset', relDir, baseName, expectedRoot),
  removeFileIfSha256: (rel, sha, expectedRoot) => ipcRenderer.invoke('fs:removeFileIfSha256', rel, sha, expectedRoot),
  removeEmptyDir: (rel, expectedRoot) => ipcRenderer.invoke('fs:removeEmptyDir', rel, expectedRoot),
  moveFileExclusive: (relFrom, relTo, expectedRoot) => ipcRenderer.invoke('fs:moveFileExclusive', relFrom, relTo, expectedRoot),
  rename: (relFrom, relTo, expectedRoot) => ipcRenderer.invoke('fs:rename', relFrom, relTo, expectedRoot),

  watchStart: () => ipcRenderer.invoke('fs:watchStart'),
  watchStop: () => ipcRenderer.invoke('fs:watchStop'),
  onChange: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('fs:change', handler);
    return () => ipcRenderer.removeListener('fs:change', handler);
  },

  getSetting: (key) => ipcRenderer.invoke('cfg:get', key),
  setSetting: (key, value) => ipcRenderer.invoke('cfg:set', key, value),
});

// OP-1 machine bridge: detect the connected OP-1 disk and push packs onto it.
// Writes only ever land in drum/user, conventions/ and synth/ of the detected
// device (enforced main-side by the device path jail).
contextBridge.exposeInMainWorld('resonanceOP1', {
  detect: () => ipcRenderer.invoke('op1:detect'),
  storage: () => ipcRenderer.invoke('op1:storage'),
  setReserve: (seconds) => ipcRenderer.invoke('op1:setReserve', seconds),
  sendPack: (payload) => ipcRenderer.invoke('op1:sendPack', payload),
  sendSynthPatch: (payload) => ipcRenderer.invoke('op1:sendSynthPatch', payload),
});

contextBridge.exposeInMainWorld('resonanceTools', {
  list: () => ipcRenderer.invoke('tools:list'),
  run: (id, opts) => ipcRenderer.invoke('tools:run', id, opts),
  stop: () => ipcRenderer.invoke('tools:stop'),
  status: () => ipcRenderer.invoke('tools:status'),
  onOutput: (cb) => {
    const handler = (_e, p) => cb(p);
    ipcRenderer.on('tools:output', handler);
    return () => ipcRenderer.removeListener('tools:output', handler);
  },
  onDone: (cb) => {
    const handler = (_e, p) => cb(p);
    ipcRenderer.on('tools:done', handler);
    return () => ipcRenderer.removeListener('tools:done', handler);
  },
});
