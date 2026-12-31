const { app, BrowserWindow, Menu, dialog, ipcMain } = require('electron');
const path = require('node:path');
const { makeResolveInRoot, makeResolveInDevice } = require('./fsJail.cjs');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');

// A clean product name (used for the window title, the process name and the
// per-user data folder). The app carries its own in-page menu bar, so the
// native OS menu is removed entirely.
app.setName('Resonance');
Menu.setApplicationMenu(null);

let mainWindow = null;
let currentRoot = null;
let watcher = null;

const CONFIG_PATH = () => path.join(app.getPath('userData'), 'resonance-config.json');

/**
 * Read the config. A missing file is a normal first run ({}). A parse/read
 * failure falls back to the last-known-good backup so a transient error never
 * makes a caller think the config is empty (which a later merge-write would
 * then persist, wiping libraryRoot).
 */
async function readConfig() {
  for (const candidate of [CONFIG_PATH(), CONFIG_PATH() + '.bak']) {
    try {
      return JSON.parse(await fs.readFile(candidate, 'utf8'));
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      // parse error / transient read failure — try the next candidate
    }
  }
  return {};
}

// All writes go through one queue so concurrent cfg:set / fs:setRoot calls
// can't read-modify-write over each other.
let configWriteQueue = Promise.resolve();
function writeConfig(patch) {
  configWriteQueue = configWriteQueue
    .catch(() => {})
    .then(async () => {
      const p = CONFIG_PATH();
      const current = await readConfig();
      const next = JSON.stringify({ ...current, ...patch }, null, 2);
      // back up the previous good file, then write via a temp + rename swap
      try {
        await fs.copyFile(p, p + '.bak');
      } catch {
        /* no prior file yet */
      }
      const tmp = p + '.tmp';
      await fs.writeFile(tmp, next, 'utf8');
      // Windows rename can hit EPERM/EBUSY if the target is momentarily open
      // (a concurrent read). Retry a few times, then fall back to a plain
      // in-place write so the value is never silently dropped.
      let renamed = false;
      for (let attempt = 0; attempt < 5 && !renamed; attempt++) {
        try {
          await fs.rename(tmp, p);
          renamed = true;
        } catch (err) {
          if (attempt === 4) {
            console.error('[config] rename failed, writing in place', err);
            await fs.writeFile(p, next, 'utf8');
            await fs.rm(tmp, { force: true }).catch(() => {});
            renamed = true;
          } else {
            await new Promise((r) => setTimeout(r, 40));
          }
        }
      }
    })
    .catch((err) => console.error('[config] write failed', err));
  return configWriteQueue;
}

/** Resolve a path relative to the chosen root and refuse anything outside it. */
const resolveInRoot = makeResolveInRoot(() => currentRoot);

function stopWatch() {
  if (watcher) {
    watcher.close();
    watcher = null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    title: 'Resonance',
    backgroundColor: '#060609',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (process.env.RESONANCE_DEV_URL) mainWindow.loadURL(process.env.RESONANCE_DEV_URL);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // Show only once painted, to avoid a white flash on launch.
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
    stopWatch();
  });
}

// ---- filesystem IPC (all paths jailed to currentRoot) -----------------------

ipcMain.handle('fs:pickRoot', async () => {
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || result.filePaths.length === 0) return null;
  currentRoot = result.filePaths[0];
  await writeConfig({ libraryRoot: currentRoot });
  return currentRoot;
});

ipcMain.handle('fs:setRoot', async (_e, absPath) => {
  if (typeof absPath !== 'string' || !fsSync.existsSync(absPath)) return null;
  currentRoot = path.resolve(absPath);
  await writeConfig({ libraryRoot: currentRoot });
  return currentRoot;
});

ipcMain.handle('fs:stat', async (_e, rel) => {
  try {
    const st = await fs.stat(resolveInRoot(rel));
    return { exists: true, isDir: st.isDirectory(), isFile: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, isDir: false, isFile: false, size: 0, mtimeMs: 0 };
  }
});

// `stats: false` skips the per-file stat. Listing a folder of 40 000 samples
// costs one stat per entry otherwise, which is what made the reception scan
// and the empty-folder cleanup crawl.
ipcMain.handle('fs:readDir', async (_e, rel, options) => {
  const dir = resolveInRoot(rel);
  const withStats = !options || options.stats !== false;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  // Les stat par fichier partent en parallèle : à 74 000 fichiers, la boucle
  // séquentielle faisait du scan disque une attente de plusieurs minutes.
  const out = await Promise.all(
    entries.map(async (entry) => {
      let size = 0;
      let mtimeMs = 0;
      if (withStats && entry.isFile()) {
        try {
          const st = await fs.stat(path.join(dir, entry.name));
          size = st.size;
          mtimeMs = st.mtimeMs;
        } catch {
          /* ignore */
        }
      }
      return { name: entry.name, isDir: entry.isDirectory(), isFile: entry.isFile(), size, mtimeMs };
    })
  );
  return out;
});

/** Cheap emptiness test: reads one entry instead of the whole directory. */
ipcMain.handle('fs:isDirEmpty', async (_e, rel) => {
  let dir;
  try {
    dir = await fsSync.promises.opendir(resolveInRoot(rel));
  } catch {
    return false;
  }
  try {
    return (await dir.read()) === null;
  } finally {
    await dir.close().catch(() => undefined);
  }
});

ipcMain.handle('fs:readFile', async (_e, rel) => {
  const buf = await fs.readFile(resolveInRoot(rel));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

/**
 * Read a slice of a file. Used to fingerprint a library of 200 000 samples
 * without reading every byte of every one of them.
 */
ipcMain.handle('fs:readFilePart', async (_e, rel, offset, length) => {
  const handle = await fs.open(resolveInRoot(rel), 'r');
  try {
    const buf = Buffer.alloc(Math.max(0, length));
    const { bytesRead } = await handle.read(buf, 0, buf.length, Math.max(0, offset));
    const slice = buf.subarray(0, bytesRead);
    return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
  } finally {
    await handle.close().catch(() => undefined);
  }
});

ipcMain.handle('fs:writeFile', async (_e, rel, data) => {
  const abs = resolveInRoot(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, Buffer.from(data));
  return true;
});

/** Append bytes to a file, creating it if needed. */
ipcMain.handle('fs:appendFile', async (_e, rel, data) => {
  const abs = resolveInRoot(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.appendFile(abs, Buffer.from(data));
  return true;
});

ipcMain.handle('fs:mkdirp', async (_e, rel) => {
  await fs.mkdir(resolveInRoot(rel), { recursive: true });
  return true;
});

/**
 * Import an asset (cover image) from anywhere on the PC into the jailed work
 * folder. The destination is sanitized and stays inside the jail.
 */
ipcMain.handle('fs:importAsset', async (_e, relDir, baseName) => {
  if (!mainWindow) return { ok: false, error: 'pas de fenêtre' };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choisir une image de pochette',
    filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: false, error: 'annulé' };
  const src = result.filePaths[0];
  const ext = (path.extname(src).match(/^\.(png|jpe?g|webp)$/i) || ['.jpg'])[0].toLowerCase().replace('jpeg', 'jpg');
  const safeBase = path.basename(String(baseName || 'pochette')).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '') || 'pochette';
  const destName = `${safeBase}${ext}`;
  try {
    const destAbs = resolveInRoot(path.join(relDir, destName).split(path.sep).join('/'));
    await fs.mkdir(path.dirname(destAbs), { recursive: true });
    await fs.copyFile(src, destAbs);
    const st = await fs.stat(destAbs);
    return { ok: true, rel: `${relDir}/${destName}`.split(path.sep).join('/'), bytes: st.size };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

ipcMain.handle('fs:remove', async (_e, rel) => {
  await fs.rm(resolveInRoot(rel), { recursive: true, force: true });
  return true;
});

ipcMain.handle('fs:rename', async (_e, relFrom, relTo) => {
  const to = resolveInRoot(relTo);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(resolveInRoot(relFrom), to);
  return true;
});

ipcMain.handle('fs:watchStart', async () => {
  stopWatch();
  if (!currentRoot) return false;
  let chokidar;
  try {
    chokidar = require('chokidar');
  } catch {
    // Not bundled — the renderer falls back to its periodic scan.
    return false;
  }
  let timer = null;
  // Watch only where the user drops sounds: the root and the first level of
  // 00_RECEPTION. Watching the whole tree meant watching every sample in the
  // library plus every file of a drop folder — on a 110 000-file folder that
  // pinned the main process (1 000 s of CPU, ~900 Mo) and starved every fs
  // call the ingestion needed. Anything deeper is picked up by the periodic
  // scan instead.
  watcher = chokidar.watch(currentRoot, {
    ignoreInitial: true,
    depth: 1,
    ignored: (target) => /[\\/](01_ONE_SHOTS|02_LOOPS|03_HARDWARE|_MANIFEST)([\\/]|$)/.test(target),
    awaitWriteFinish: { stabilityThreshold: 400, pollInterval: 100 },
  });
  const ping = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('fs:change');
    }, 250);
  };
  watcher.on('add', ping).on('unlink', ping).on('addDir', ping).on('unlinkDir', ping);
  return true;
});

ipcMain.handle('fs:watchStop', async () => {
  stopWatch();
  return true;
});

// ---- OP-1 machine detection & pack transfer --------------------------------
//
// In disk mode (OP-1 on, USB cable, SHIFT+COM -> DISK) the OP-1 mounts as a
// removable disk whose root holds drum/, synth/, tape/, album/. We detect it
// by that shape — never by drive letter — and only ever write into
// drum/user (the .aif packs) and conventions/ (the pads tables), through the
// device jail below.

let op1Root = null;
const resolveInOp1 = makeResolveInDevice(() => op1Root);

/** Candidate roots to probe, per platform. */
function op1CandidateRoots() {
  const out = [];
  if (process.platform === 'win32') {
    for (let c = 65; c <= 90; c++) out.push(String.fromCharCode(c) + ':' + String.fromCharCode(92));
  } else if (process.platform === 'darwin') {
    try { for (const v of fsSync.readdirSync('/Volumes')) out.push(path.join('/Volumes', v)); } catch { /* none */ }
  } else {
    for (const base of ['/media', '/mnt', '/run/media']) {
      try {
        for (const user of fsSync.readdirSync(base)) {
          const ub = path.join(base, user);
          try { for (const v of fsSync.readdirSync(ub)) out.push(path.join(ub, v)); } catch { /* none */ }
        }
      } catch { /* none */ }
    }
  }
  return out;
}

/** A root is an OP-1 disk when it has drum/user plus at least one other OP-1 folder. */
function looksLikeOp1(root) {
  try {
    if (!fsSync.statSync(path.join(root, 'drum', 'user')).isDirectory()) return false;
    return ['synth', 'tape', 'album'].some((d) => {
      try { return fsSync.statSync(path.join(root, d)).isDirectory(); } catch { return false; }
    });
  } catch {
    return false;
  }
}

async function op1PacksOnDevice() {
  if (!op1Root) return [];
  try {
    const dir = resolveInOp1('drum/user');
    const entries = await fs.readdir(dir);
    return entries.filter((n) => /\.aif$/i.test(n)).sort();
  } catch {
    return [];
  }
}

async function detectOp1() {
  const found = op1CandidateRoots().find(looksLikeOp1) || null;
  if (found) op1Root = found;
  // A previously detected machine that disappeared is forgotten.
  else if (op1Root && !fsSync.existsSync(op1Root)) op1Root = null;
  if (!op1Root) return { root: null, packs: [] };
  return { root: op1Root, packs: await op1PacksOnDevice() };
}

ipcMain.handle('op1:detect', async () => detectOp1());

/** Sizes of the packs sitting in drum/user — what actually takes space. */
async function op1PackSizes() {
  if (!op1Root) return [];
  try {
    const dir = resolveInOp1('drum/user');
    const entries = await fs.readdir(dir);
    const packs = entries.filter((n) => /\.aif$/i.test(n)).sort();
    const out = [];
    for (const name of packs) {
      try {
        const st = await fs.stat(path.join(dir, name));
        out.push({ name, bytes: st.size });
      } catch {
        out.push({ name, bytes: null });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Simple storage view: disk usage of the detected machine + pack sizes. */
async function op1Storage() {
  if (!op1Root || !looksLikeOp1(op1Root)) {
    return { root: null, totalBytes: null, freeBytes: null, packs: [] };
  }
  try {
    const stats = await fs.statfs(op1Root);
    const totalBytes = Number(stats.blocks) * Number(stats.bsize);
    const freeBytes = Number(stats.bavail) * Number(stats.bsize);
    return { root: op1Root, totalBytes, freeBytes, packs: await op1PackSizes() };
  } catch {
    return { root: op1Root, totalBytes: null, freeBytes: null, packs: await op1PackSizes() };
  }
}

ipcMain.handle('op1:storage', async () => op1Storage());

/** Sanitize a file name coming from the renderer: basename only, small charset. */
function safeDeviceFileName(name) {
  const base = path.basename(String(name || ''));
  if (!/^[A-Za-z0-9._-]+$/.test(base) || base === '.' || base === '..') return null;
  return base;
}

/**
 * Copy one pack onto the machine: the .aif into drum/user, its convention
 * table into conventions/. Both paths go through the device jail, and the
 * written file is re-read and size-checked before answering.
 */
ipcMain.handle('op1:sendPack', async (_e, payload) => {
  if (!op1Root || !looksLikeOp1(op1Root)) {
    return { ok: false, error: 'Aucune OP-1 détectée (mode disque : SHIFT+COM puis DISK).' };
  }
  const aifName = safeDeviceFileName(payload && payload.fileName);
  const jsonName = safeDeviceFileName(payload && payload.conventionName);
  if (!aifName || !/\.aif$/i.test(aifName)) return { ok: false, error: 'nom de fichier .aif invalide' };
  if (!jsonName || !/\.json$/i.test(jsonName)) return { ok: false, error: 'nom de fichier .json invalide' };
  try {
    const aifRel = path.join('drum', 'user', aifName).split(path.sep).join('/');
    const jsonRel = path.join('conventions', jsonName).split(path.sep).join('/');
    const aifAbs = resolveInOp1(aifRel);
    const jsonAbs = resolveInOp1(jsonRel);
    await fs.mkdir(path.dirname(aifAbs), { recursive: true });
    await fs.mkdir(path.dirname(jsonAbs), { recursive: true });
    const aifBuf = Buffer.from(payload.aif);
    const jsonBuf = Buffer.from(String(payload.conventionJson ?? ''), 'utf8');
    await fs.writeFile(aifAbs, aifBuf);
    await fs.writeFile(jsonAbs, jsonBuf);
    const reread = await fs.stat(aifAbs);
    if (reread.size !== aifBuf.length) throw new Error('taille relue différente après écriture');
    return { ok: true, aif: aifRel, convention: jsonRel, bytes: aifBuf.length, packs: await op1PacksOnDevice() };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

// ---- offline tools, run as background children from the UI ---------------
// One entry point for the CLI tools: the app runs the very same scripts
// (tools/*.mts) with node --import tsx, so what runs from the UI is exactly
// what runs from the terminal. One tool at a time (single-pass rule).

const { spawn } = require('child_process');

// Dossier Drive où arrivent les pochettes renommées (AZ_<KIT>.jpg).
function coversDriveDir() {
  if (process.env.RESONANCE_COVERS_DRIVE) return process.env.RESONANCE_COVERS_DRIVE;
  const os = require('node:os');
  const fsSync = require('node:fs');
  const candidates = [];
  for (const d of ['G:', 'H:', 'I:']) candidates.push(path.join(d, 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Google Drive', 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  return candidates.find((c) => fsSync.existsSync(c)) || candidates[0];
}

const TOOLS = {
  tri: {
    label: 'Trier la bibliothèque (hors-ligne)',
    script: 'tools/machine-tri.mts',
    args: (root) => [root, '--apply'],
  },
  pochettes: {
    label: 'Synchroniser les pochettes (Drive → bibliothèque)',
    script: 'tools/sync-pochettes.cjs',
    electron: true, // natif (nativeImage) : pas de ELECTRON_RUN_AS_NODE
    args: (root) => [root, coversDriveDir()],
  },
  reception: {
    label: 'Réceptionner les téléchargements (décompresser → 00_RECEPTION)',
    script: 'tools/reception-downloads.mts',
    args: (root) => [root],
  },
  nettoyage: {
    label: 'Nettoyer (archives reçues → D:, vider la réception)',
    script: 'tools/reception-downloads.mts',
    args: (root) => [root, '--clean-only'],
  },
  decoupe: {
    label: 'Découper les loops batterie en one-shots (00_RECEPTION/LOOP_SLICES)',
    script: 'tools/decoupe-loops.mts',
    args: (root) => [root, '--apply', '--limit', '800'],
  },
  auditBoucles: {
    label: 'Auditer les boucles mal rangées (BPM) et déplacer',
    script: 'tools/audit-boucles.mts',
    args: (root) => [root, '--apply'],
  },
  verifier: {
    label: 'Vérifier le tri (lecture seule)',
    script: 'tools/verifier-tri.mts',
    args: (root) => [root],
  },
  fabrique: {
    label: 'Fabriquer + vérifier les packs batterie',
    script: 'tools/fabrique-pack-batterie.mts',
    args: (root) => [root, '--apply', '--check'],
  },
  auditKits: {
    label: 'Auditer les kits un par un (24 pads, zones, rôles, pochettes)',
    script: 'tools/audit-kits-zones.mts',
    args: (root) => [root],
  },
  analyse: {
    label: 'Analyser la machine OP-1 + conventions',
    script: 'tools/analyse-machine-op1.mts',
    args: (root) => [op1Root || 'F:', '--out', path.join(root, '03_HARDWARE', 'OP-1_DRUM_PATCHES'), '--write-conventions'],
  },
  remplacer: {
    label: 'Remplacer les kits de la machine (purge anciens + envoi AZ)',
    script: 'tools/fabrique-pack-batterie.mts',
    args: (root) => [root, '--machine', op1Root || 'F:', '--purge-machine'],
  },
};
const runningTools = new Map(); // id -> child

ipcMain.handle('tools:list', () => Object.entries(TOOLS).map(([id, t]) => ({ id, label: t.label })));

ipcMain.handle('tools:run', (_e, id) => {
  const t = TOOLS[id];
  if (!t) return { ok: false, error: 'outil inconnu' };
  if (runningTools.size > 0) return { ok: false, error: `« ${TOOLS[runningTools.keys().next().value].label} » tourne déjà — un seul outil à la fois.` };
  const root = currentRoot;
  if (!root) return { ok: false, error: 'pas de dossier de travail choisi' };
  if ((id === 'analyse' || id === 'remplacer') && !op1Root) return { ok: false, error: 'Aucune OP-1 détectée (SHIFT+COM → DISK).' };
  const repoRoot = path.join(__dirname, '..');
  // process.execPath is electron here: ELECTRON_RUN_AS_NODE=1 makes it a plain node.
  // Les outils marqués `electron` (ex. sync-pochettes.cjs) ont besoin de
  // nativeImage : on les lance comme vrai process main electron, sans le flag.
  const child = t.electron
    ? spawn(process.execPath, [path.join(repoRoot, t.script), ...t.args(root)], { cwd: repoRoot, env: process.env })
    : spawn(
        process.execPath,
        ['--import', 'tsx', path.join(repoRoot, t.script), ...t.args(root)],
        { cwd: repoRoot, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }
      );
  runningTools.set(id, child);
  const send = (line) => { if (mainWindow) mainWindow.webContents.send('tools:output', { id, line }); };
  child.stdout.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(send));
  child.stderr.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach(send));
  child.on('error', (err) => send(`erreur: ${err.message}`));
  child.on('close', (code) => {
    runningTools.delete(id);
    if (mainWindow) mainWindow.webContents.send('tools:done', { id, code });
  });
  return { ok: true };
});

ipcMain.handle('tools:stop', () => {
  for (const [, child] of runningTools) child.kill();
  runningTools.clear();
  return true;
});

ipcMain.handle('tools:status', () => [...runningTools.keys()]);

// ---- config ----------------------------------------------------------------

ipcMain.handle('cfg:get', async (_e, key) => (await readConfig())[key] ?? null);
ipcMain.handle('cfg:set', async (_e, key, value) => {
  await writeConfig({ [key]: value });
  return true;
});

// ---- app lifecycle -------------------------------------------------------------

app.whenReady().then(async () => {
  const cfg = await readConfig();
  void detectOp1();
  if (cfg.libraryRoot && fsSync.existsSync(cfg.libraryRoot)) currentRoot = cfg.libraryRoot;
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on('window-all-closed', () => {
  stopWatch();
  if (process.platform !== 'darwin') app.quit();
});
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  dialog.showMessageBox({ type: 'info', title: 'Resonance', message: `Fichier reçu : ${filePath}` });
});
