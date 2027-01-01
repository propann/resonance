const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const { makeResolveInRoot, makeResolveInDevice, assertExpectedRoot, verifyAndRemoveFile, removeOrdinaryFile, usableLibraryRoot } = require('./fsJail.cjs');
const { makeConfigStore } = require('./configStore.cjs');
const { acquireLibraryLock, releaseLibraryLock, removeOrphanLock, assertNotLockedByOther, readOwner, lockPathFor } = require('./libraryLock.cjs');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const { randomUUID } = require('node:crypto');

// A clean product name (used for the window title, the process name and the
// per-user data folder). The app carries its own in-page menu bar, so the
// native OS menu is removed entirely.
app.setName('Resonance');
Menu.setApplicationMenu(null);

let mainWindow = null;
let currentRoot = null;
let watcher = null;
let mutationLock = null;

const CONFIG_PATH = () => path.join(app.getPath('userData'), 'resonance-config.json');

const config = makeConfigStore(CONFIG_PATH);
const readConfig = config.read;
const writeConfig = config.write;

/** Seule la page principale de NOTRE fenêtre peut demander quelque chose (N65). */
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (mainWindow && (event?.sender !== mainWindow.webContents || event?.senderFrame !== mainWindow.webContents.mainFrame)) {
      throw new Error('Demande refusée : origine inconnue.');
    }
    return fn(event, ...args);
  });
}

/** Le serveur de développement n'est accepté qu'en local et hors version installée. */
function devUrl() {
  if (app.isPackaged || !process.env.RESONANCE_DEV_URL) return null;
  try {
    const url = new URL(process.env.RESONANCE_DEV_URL);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? url.href : null;
  } catch { return null; }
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
  // L'appli ne quitte jamais sa propre page ; un lien web s'ouvre dans le navigateur.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault();
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  const dev = devUrl();
  if (dev) mainWindow.loadURL(dev);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // Show only once painted, to avoid a white flash on launch.
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
    stopWatch();
  });
}

// ---- filesystem IPC (all paths jailed to currentRoot) -----------------------

async function adoptRoot(absPath) {
  const checked = usableLibraryRoot(absPath);
  if (!checked.ok) throw new Error(checked.error);
  currentRoot = checked.root;
  // Le dossier s'ouvre même si le réglage ne peut pas être retenu.
  await writeConfig({ libraryRoot: currentRoot }).catch((err) => console.error('[config] dossier non mémorisé', err));
  return currentRoot;
}
function assertRootCanChange() {
  if (mutationLock || runningTools.size > 0) throw new Error('Rangement en cours : attendez la fin avant de changer de bibliothèque.');
}

handle('fs:pickRoot', async () => {
  assertRootCanChange();
  const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
  if (result.canceled || result.filePaths.length === 0) return null;
  assertRootCanChange();
  return adoptRoot(result.filePaths[0]);
});

handle('fs:setRoot', async (_e, absPath) => {
  if (mutationLock || runningTools.size > 0) assertExpectedRoot(currentRoot, absPath);
  if (typeof absPath !== 'string' || !fsSync.existsSync(absPath)) return null;
  return adoptRoot(absPath);
});

/** Same exclusive lock as the command-line tools. It protects a renderer batch
 * against a second process. An orphan lock is removed only when its owner is
 * proven dead AND the user says yes. */
handle('fs:lockLibraryMutation', async (_e, expectedRoot) => {
  const root = currentRoot;
  assertExpectedRoot(root, expectedRoot);
  if (mutationLock?.releasing) await finishUnlock();
  if (mutationLock) throw new Error('Un rangement ou une écriture est déjà en cours.');
  resolveInRoot('_MANIFEST/.machine-tri.lock');
  // Réservé tout de suite : deux demandes simultanées ne passent pas ensemble.
  const pending = { token: null, root };
  mutationLock = pending;
  try {
    let lock;
    try { lock = await acquireLibraryLock(root, 'Resonance'); }
    catch (err) {
      if (err?.ownerState !== 'dead' || !mainWindow) throw err;
      const answer = await dialog.showMessageBox(mainWindow, {
        type: 'question', buttons: ['Annuler', 'Débloquer'], defaultId: 0, cancelId: 0, title: 'Bibliothèque verrouillée',
        message: err.message, detail: 'Un rangement précédent a été interrompu. Débloquer ne supprime aucun son.',
      });
      if (answer.response !== 1) throw err;
      await removeOrphanLock(root, err.owner.token);
      lock = await acquireLibraryLock(root, 'Resonance');
    }
    try { assertExpectedRoot(currentRoot, root); }
    catch (err) { await releaseLibraryLock(lock); throw err; }
    mutationLock = lock;
    return lock.token;
  } catch (err) { if (mutationLock === pending) mutationLock = null; throw err; }
});
/** Le verrou en mémoire ne tombe que lorsque le fichier est vraiment retiré. */
async function finishUnlock() {
  const lock = mutationLock;
  lock.releasing = true;
  await releaseLibraryLock(lock);
  if (mutationLock === lock) mutationLock = null;
}
handle('fs:unlockLibraryMutation', async (_e, token) => {
  if (!mutationLock || !token || token !== mutationLock.token) throw new Error('Verrou bibliothèque non détenu.');
  await finishUnlock();
  return true;
});

/** À appeler avant toute écriture : bonne bibliothèque, et personne d'autre dessus. */
async function beginWrite(expectedRoot) {
  const root = currentRoot;
  assertExpectedRoot(root, expectedRoot);
  if (root) await assertNotLockedByOther(root, mutationLock);
  assertExpectedRoot(currentRoot, root ?? undefined);
  return root;
}

handle('fs:stat', async (_e, rel, expectedRoot) => {
  assertExpectedRoot(currentRoot, expectedRoot);
  try {
    const st = await fs.stat(resolveInRoot(rel));
    assertExpectedRoot(currentRoot, expectedRoot);
    return { exists: true, isDir: st.isDirectory(), isFile: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch (error) {
    // Strict readers must distinguish a genuinely absent file from an I/O
    // failure or a different active root; otherwise a manifest can be erased.
    if (expectedRoot !== undefined && error?.code !== 'ENOENT') throw error;
    return { exists: false, isDir: false, isFile: false, size: 0, mtimeMs: 0 };
  }
});

// `stats: false` skips the per-file stat. Listing a folder of 40 000 samples
// costs one stat per entry otherwise, which is what made the reception scan
// and the empty-folder cleanup crawl.
handle('fs:readDir', async (_e, rel, options) => {
  const root = currentRoot;
  assertExpectedRoot(root, options?.expectedRoot);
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
  // Un parcours commencé dans A ne doit jamais rendre le contenu de B (N52).
  assertExpectedRoot(currentRoot, root);
  return out;
});

/** Cheap emptiness test: reads one entry instead of the whole directory. */
handle('fs:isDirEmpty', async (_e, rel) => {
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

handle('fs:readFile', async (_e, rel, expectedRoot) => {
  assertExpectedRoot(currentRoot, expectedRoot);
  const buf = await fs.readFile(resolveInRoot(rel));
  assertExpectedRoot(currentRoot, expectedRoot);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

// Assistant review: strictly bounded native WAV, one source read, pinned root.
const {readBoundedAudio}=require('./readAudioBounded.cjs');
handle('fs:readAudioBounded', async (_e,rel,expectedRoot) => {
  if(typeof expectedRoot!=='string' || !expectedRoot)throw new Error('Bibliothèque attendue requise.');
  assertExpectedRoot(currentRoot,expectedRoot);
  return readBoundedAudio(currentRoot,rel,()=>assertExpectedRoot(currentRoot,expectedRoot));
});

/**
 * Read a slice of a file. Used to fingerprint a library of 200 000 samples
 * without reading every byte of every one of them.
 */
handle('fs:readFilePart', async (_e, rel, offset, length, expectedRoot) => {
  const root = currentRoot;
  assertExpectedRoot(root, expectedRoot);
  const handle = await fs.open(resolveInRoot(rel), 'r');
  try {
    const buf = Buffer.alloc(Math.max(0, length));
    const { bytesRead } = await handle.read(buf, 0, buf.length, Math.max(0, offset));
    assertExpectedRoot(currentRoot, root);
    const slice = buf.subarray(0, bytesRead);
    return slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength);
  } finally {
    await handle.close().catch(() => undefined);
  }
});

handle('fs:writeFile', async (_e, rel, data, expectedRoot) => replaceFileAtomic(rel, data, expectedRoot));

/** Reserve and write a NEW audio file exclusively: a stale name reservation
 * can never overwrite an existing sample. Keep the source if the write fails. */
handle('fs:writeFileExclusive', async (_e, rel, data, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  const abs = resolveInRoot(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  assertExpectedRoot(currentRoot, root);
  const handle = await fs.open(abs, 'wx');
  try { await handle.writeFile(Buffer.from(data)); await handle.sync(); }
  catch (error) { await handle.close(); await fs.unlink(abs).catch(() => undefined); throw error; }
  await handle.close();
  return true;
});

/** Publish a new manifest snapshot in one rename, never truncate the old file
 * if the new snapshot cannot be fully written. */
handle('fs:writeFileAtomic', async (_e, rel, data, expectedRoot) => replaceFileAtomic(rel, data, expectedRoot));
async function replaceFileAtomic(rel, data, expectedRoot) {
  const root = await beginWrite(expectedRoot);
  const abs = resolveInRoot(rel);
  const dir = path.dirname(abs);
  await fs.mkdir(dir, { recursive: true });
  assertExpectedRoot(currentRoot, root);
  const temp = path.join(dir, `.${path.basename(abs)}.${randomUUID()}.part`);
  let created = false;
  try {
    const handle = await fs.open(temp, 'wx');
    created = true;
    try { await handle.writeFile(Buffer.from(data)); await handle.sync(); } finally { await handle.close(); }
    assertExpectedRoot(currentRoot, root);
    await fs.rename(temp, abs);
    // Best-effort directory sync; Windows may not support directory handles.
    if (process.platform !== 'win32') {
      try { const dh = await fs.open(dir, 'r'); try { await dh.sync(); } finally { await dh.close(); } } catch { /* platform dependent */ }
    }
    return true;
  } finally { if (created) await fs.unlink(temp).catch(() => undefined); }
}

/** Append and flush bytes before callers may remove original reception files. */
handle('fs:appendFile', async (_e, rel, data, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  const abs = resolveInRoot(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  assertExpectedRoot(currentRoot, root);
  const handle = await fs.open(abs, 'a');
  try { await handle.writeFile(Buffer.from(data)); await handle.sync(); } finally { await handle.close(); }
  return true;
});

handle('fs:mkdirp', async (_e, rel, expectedRoot) => {
  assertExpectedRoot(currentRoot, expectedRoot);
  await fs.mkdir(resolveInRoot(rel), { recursive: true });
  return true;
});

/**
 * Import an asset (cover image) from anywhere on the PC into the jailed work
 * folder. The destination is sanitized and stays inside the jail.
 */
const COVER_MAX_BYTES = 20 * 1024 * 1024;
function imageExtension(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}
handle('fs:importAsset', async (_e, relDir, baseName, expectedRoot) => {
  if (!mainWindow) return { ok: false, error: 'pas de fenêtre' };
  const root = currentRoot;
  try {
    assertExpectedRoot(root, expectedRoot);
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choisir une image de pochette',
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return { ok: false, error: 'annulé' };
    // La bibliothèque a pu changer pendant que la fenêtre était ouverte (N58).
    assertExpectedRoot(currentRoot, root ?? '');
    await beginWrite(root);
    const src = result.filePaths[0];
    if ((await fs.stat(src)).size > COVER_MAX_BYTES) throw new Error('Image trop lourde (20 Mo maximum).');
    const bytes = await fs.readFile(src);
    const ext = imageExtension(bytes);
    if (!ext) throw new Error('Ce fichier n’est pas une image JPEG, PNG ou WebP.');
    const safeBase = path.basename(String(baseName || 'pochette')).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '') || 'pochette';
    // Une pochette existante n'est jamais écrasée : la nouvelle prend un numéro.
    for (let n = 1; n < 1000; n++) {
      const rel = `${relDir}/${safeBase}${n === 1 ? '' : `_${n}`}${ext}`.split(path.sep).join('/');
      const abs = resolveInRoot(rel);
      await fs.mkdir(path.dirname(abs), { recursive: true });
      assertExpectedRoot(currentRoot, root);
      try { await fs.writeFile(abs, bytes, { flag: 'wx' }); }
      catch (err) { if (err?.code === 'EEXIST') continue; throw err; }
      return { ok: true, rel, bytes: bytes.length };
    }
    throw new Error('Trop de pochettes portent ce nom.');
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
});

handle('fs:remove', async (_e, rel, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  return removeOrdinaryFile(resolveInRoot(rel), () => assertExpectedRoot(currentRoot, root));
});

/** Empty cleanup must never use recursive rm after a stale emptiness check. */
handle('fs:removeFileIfSha256', async (_e, rel, sha, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  return verifyAndRemoveFile(resolveInRoot(rel), sha, () => assertExpectedRoot(currentRoot, root));
});

handle('fs:removeEmptyDir', async (_e, rel, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  const abs = resolveInRoot(rel);
  if (abs === path.resolve(root)) throw new Error('La bibliothèque elle-même ne se supprime pas.');
  try { await fs.rmdir(abs); return true; }
  catch (error) { if (['ENOTEMPTY','EEXIST','ENOENT'].includes(error?.code)) return false; throw error; }
});

/** No-clobber move for normal files. Hardlink publication is atomic; if the
 * filesystem does not support it, leave the original instead of risking it. */
handle('fs:moveFileExclusive', async (_e, relFrom, relTo, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  const from = resolveInRoot(relFrom), to = resolveInRoot(relTo);
  await fs.mkdir(path.dirname(to), { recursive: true });
  assertExpectedRoot(currentRoot, root);
  await fs.link(from, to);
  // On failure or root change the new link is an extra copy, not lost data.
  assertExpectedRoot(currentRoot, root);
  await fs.unlink(from);
  return true;
});

handle('fs:rename', async (_e, relFrom, relTo, expectedRoot) => {
  const root = await beginWrite(expectedRoot);
  const from = resolveInRoot(relFrom);
  const to = resolveInRoot(relTo);
  await fs.mkdir(path.dirname(to), { recursive: true });
  assertExpectedRoot(currentRoot, root);
  // `rename` écrase sans prévenir : la place doit être libre.
  if (fsSync.existsSync(to)) throw new Error('Un fichier porte déjà ce nom : aucun écrasement.');
  await fs.rename(from, to);
  return true;
});

handle('fs:watchStart', async () => {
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

handle('fs:watchStop', async () => {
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
    const entries = await fs.readdir(dir,{withFileTypes:true});
    return entries.filter(e=>e.isFile() && /\.aif$/i.test(e.name)).map(e=>e.name).sort();
  } catch {
    return [];
  }
}

function liveOp1Candidates() {
  return op1CandidateRoots().filter(looksLikeOp1);
}
function hasUniqueOp1Root(root) {
  const candidates = liveOp1Candidates();
  if (!root || candidates.length !== 1) return false;
  try { assertExpectedRoot(root,candidates[0]); return true; } catch { return false; }
}

let op1ScanRevision = 0;
async function detectOp1() {
  const revision = ++op1ScanRevision;
  const candidates = liveOp1Candidates();
  const root = candidates.length === 1 ? candidates[0] : null;
  if (op1Root !== root) invalidateOp1Inventory();
  op1Root = root;
  if (!root) return { root: null, packs: [], ambiguous: candidates.length > 1 };
  const packs = await op1PacksOnDevice();
  if (revision !== op1ScanRevision || op1Root !== root || !hasUniqueOp1Root(root)) {
    return { root: null, packs: [], ambiguous: liveOp1Candidates().length > 1 };
  }
  return { root, packs, ambiguous: false };
}

handle('op1:detect', async () => detectOp1());

/** Sizes of the packs sitting in drum/user — what actually takes space. */
async function op1PackSizes() {
  if (!op1Root) return [];
  try {
    const dir = resolveInOp1('drum/user');
    const entries = await fs.readdir(dir,{withFileTypes:true});
    const packs = entries.filter(e=>e.isFile() && /\.aif$/i.test(e.name)).map(e=>e.name).sort();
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
const { storageBudget, assertRecordingReserve, reservePolicy, validReserveSeconds } = require('./op1StorageBudget.cjs');
const reserveKey = 'op1ReserveSeconds';
async function currentReserveSeconds() {
  return reservePolicy((await readConfig())[reserveKey]).reserveSeconds;
}
let reserveSettingBusy = false;
handle('op1:setReserve', async (_e, seconds) => {
  if (!validReserveSeconds(seconds)) return {ok:false,error:'Réserve : choisir entre 3 et 6 min, par pas de 30 s.'};
  if (op1TransferBusy || reserveSettingBusy) return {ok:false,error:'Attendre la fin du transfert ou du réglage.'};
  reserveSettingBusy = true;
  try {
    await writeConfig({[reserveKey]:seconds});
    if (await currentReserveSeconds() !== seconds) throw new Error('Enregistrement de la réserve non confirmé.');
    return {ok:true,policy:reservePolicy(seconds)};
  } catch (err) { return {ok:false,error:err?.message || String(err)}; }
  finally { reserveSettingBusy=false; }
});
async function checkReserve(root, sizes) {
  return assertRecordingReserve(await fs.statfs(root),sizes,await currentReserveSeconds());
}
const { inspectOp1Inventory } = require('./op1Inventory.cjs');
// Inventory may require opening hundreds of preset headers. Cache and share a
// single scan for 60 s; free-space measurements still refresh every 5 s.
let inventoryCache = null;
let inventoryGeneration = 0;
function invalidateOp1Inventory() { inventoryCache=null; inventoryGeneration++; }
async function currentOp1Inventory(root,base,stat) {
  const identity=base+'|'+stat.dev+'|'+stat.ino;
  if (inventoryCache?.identity===identity && (inventoryCache.pending || Date.now()-inventoryCache.completedAt<60000)) return inventoryCache.promise;
  const generation=inventoryGeneration;
  const entry={identity,pending:true,completedAt:0,promise:null};
  entry.promise=inspectOp1Inventory(root).then(result=>generation===inventoryGeneration ? result : null,()=>null)
    .finally(()=>{entry.pending=false;entry.completedAt=Date.now();});
  inventoryCache=entry;
  return entry.promise;
}
async function op1Storage() {
  const root = op1Root;
  const minutes = await currentReserveSeconds();
  if (!hasUniqueOp1Root(root)) {
    return { root: null, ...storageBudget(null,minutes), measuredAt: null, packs: [] };
  }
  try {
    const base = await fs.realpath(root);
    const before = await fs.stat(base);
    const packs = await op1PackSizes();
    const inventory = op1TransferBusy ? null : await currentOp1Inventory(root,base,before);
    const stats = await fs.statfs(root);
    const after = await fs.stat(base);
    if (op1Root !== root || !hasUniqueOp1Root(root) || await fs.realpath(root) !== base || before.dev !== after.dev || before.ino !== after.ino) return { root: null, ...storageBudget(null,minutes), measuredAt: null, packs: [] };
    const budget = storageBudget(stats,minutes);
    return { root, ...budget, measuredAt: budget.freeBytes === null ? null : Date.now(), packs, inventory };
  } catch {
    return { root: op1Root === root && hasUniqueOp1Root(root) ? root : null, ...storageBudget(null,minutes), measuredAt: null, packs: [] };
  }
}

handle('op1:storage', async () => op1Storage());

/** Sanitize a file name coming from the renderer: basename only, small charset. */
function safeDeviceFileName(name) {
  const base = path.basename(String(name || ''));
  if (!/^[A-Za-z0-9._-]+$/.test(base) || base === '.' || base === '..' || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(base)) return null;
  return base;
}

/**
 * Copy one pack onto the machine: the .aif into drum/user, its convention
 * table into conventions/. Both paths go through the device jail, and the
 * written file is re-read and size-checked before answering.
 */
const { validateOriginalSampler, publishNewSampler, validateOriginalDrum, validateDrumConvention, publishNewDrumPair } = require('./op1OriginalGuard.cjs');
// A directory shape is not hardware identity. Both studios pin the one
// currently visible candidate and require a native confirmation before writes.
async function prepareOp1Destination(root,expectedRoot,dirs,optionalDirs=[]) {
  if (!root || !hasUniqueOp1Root(root)) throw new Error('Volume OP-1 ambigu ou absent : ne conserver qu’un volume détecté.');
  if (typeof expectedRoot !== 'string' || !expectedRoot) throw new Error('Confirmer le volume OP-1 original.');
  assertExpectedRoot(root,expectedRoot);
  const base = await fs.realpath(root);
  const original = await fs.stat(base);
  if ((await fs.lstat(root)).isSymbolicLink()) throw new Error('Racine OP-1 : lien non autorisé.');
  const recheck = async () => {
    assertExpectedRoot(op1Root,root);
    if (!hasUniqueOp1Root(root) || await fs.realpath(root) !== base || (await fs.lstat(root)).isSymbolicLink()) throw new Error('Volume OP-1 changé, ambigu ou absent.');
    const now = await fs.stat(base);
    if (now.dev !== original.dev || now.ino !== original.ino) throw new Error('Volume OP-1 changé.');
    for (const dir of dirs) {
      const abs = path.join(base,dir);
      let st;
      try { st = await fs.lstat(abs); } catch (err) {
        if (optionalDirs.includes(dir) && err?.code==='ENOENT') continue;
        throw err;
      }
      const relative = path.relative(base,await fs.realpath(abs));
      if (!st.isDirectory() || st.isSymbolicLink() || relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) {
        throw new Error('Dossier OP-1 invalide ou lien sortant.');
      }
    }
  };
  await recheck();
  return {base,recheck};
}

async function confirmOp1Transfer(root,name,detail) {
  const options = {
    type:'question',buttons:['Annuler','Envoyer sur cet OP-1 original'],defaultId:0,cancelId:0,
    title:'Confirmer le transfert OP-1 original',
    message:'Confirmer le volume et le modèle de l’instrument',
    detail:root+'\n'+name+'\n'+detail+' Vérifiez le volume et le modèle original (pas Field).'
  };
  const decision = mainWindow ? await dialog.showMessageBox(mainWindow,options) : await dialog.showMessageBox(options);
  if (decision.response !== 1) throw new Error('Transfert annulé.');
}

let op1TransferBusy = false;
handle('op1:sendPack', async (_e, payload) => {
  const root = op1Root;
  if (op1TransferBusy || reserveSettingBusy) return { ok:false, error:'Un transfert OP-1 est déjà en cours.' };
  op1TransferBusy = true;
  try {
    const {base,recheck} = await prepareOp1Destination(root,payload?.expectedRoot,['drum','drum/user','conventions'],['conventions']);
    const aifName = safeDeviceFileName(payload.fileName);
    const jsonName = safeDeviceFileName(payload.conventionName);
    if (!aifName || aifName !== payload.fileName || !/^[A-Za-z0-9_-]+\.aif$/i.test(aifName)) throw new Error('Nom de fichier .aif invalide.');
    if (!jsonName || jsonName !== payload.conventionName ||
        jsonName !== aifName.replace(/\.aif$/i,'.convention-pads.json')) throw new Error('Nom de convention non lié au kit.');
    const aifBuf = validateOriginalDrum(payload);
    const jsonBuf = validateDrumConvention(payload,aifName);
    const aifRel = path.join('drum','user',aifName).split(path.sep).join('/');
    const jsonRel = path.join('conventions',jsonName).split(path.sep).join('/');
    const aifAbs = path.join(base,aifRel), jsonAbs = path.join(base,jsonRel);
    await recheck();
    await checkReserve(root,[aifBuf.length,jsonBuf.length]);
    await confirmOp1Transfer(root,aifName,'Deux nouveaux fichiers, aucun écrasement.');
    await recheck();
    await checkReserve(root,[aifBuf.length,jsonBuf.length]);
    await fs.mkdir(path.dirname(jsonAbs),{recursive:true});
    await recheck();
    await checkReserve(root,[aifBuf.length,jsonBuf.length]);
    invalidateOp1Inventory();
    await publishNewDrumPair(aifAbs,aifBuf,jsonAbs,jsonBuf,recheck);
    return {ok:true,aif:aifRel,convention:jsonRel,bytes:aifBuf.length,packs:await op1PacksOnDevice()};
  } catch (err) {
    return {ok:false,error:err?.message || String(err)};
  } finally { op1TransferBusy=false; invalidateOp1Inventory(); }
});

/**
 * Copy one synth patch onto the machine: the .aif goes into synth/ —
 * the sampler slots. Same device jail and re-read check as sendPack.
 */
handle('op1:sendSynthPatch', async (_e, payload) => {
  const root = op1Root;
  if (op1TransferBusy || reserveSettingBusy) return {ok:false,error:'Un transfert OP-1 est déjà en cours.'};
  op1TransferBusy = true;
  try {
    const {base,recheck} = await prepareOp1Destination(root,payload?.expectedRoot,['synth']);
    const aifName = safeDeviceFileName(payload?.fileName);
    if (!aifName || aifName !== payload.fileName || !/^[A-Za-z0-9_-]+\.aif$/i.test(aifName)) throw new Error('Nom de fichier .aif invalide.');
    const aifBuf = validateOriginalSampler(payload);
    const aifRel = path.join('synth', aifName).split(path.sep).join('/');
    const aifAbs = path.join(base,aifRel);
    await recheck();
    await checkReserve(root,[aifBuf.length]);
    await confirmOp1Transfer(root,aifName,'Un nouveau patch synthèse, aucun écrasement.');
    await recheck();
    await checkReserve(root,[aifBuf.length]);
    invalidateOp1Inventory();
    await publishNewSampler(aifAbs,aifBuf,recheck);
    return {ok:true,aif:aifRel,bytes:aifBuf.length};
  } catch (err) {
    return {ok:false,error:err?.code==='EEXIST'?'Patch déjà présent : choisir un autre nom (aucun écrasement).':err?.message || String(err)};
  } finally { op1TransferBusy=false; invalidateOp1Inventory(); }
});

// ---- offline tools, run as background children from the UI ---------------
// One entry point for the CLI tools: the app runs the very same scripts
// (tools/*.mts) with node --import tsx, so what runs from the UI is exactly
// what runs from the terminal. One tool at a time (single-pass rule).

const { spawn } = require('child_process');
const { StringDecoder } = require('node:string_decoder');

/** Version installée : outils déjà compilés, rangés hors de l'archive (E15).
 * Depuis le dépôt : les sources, lancées par tsx. */
function toolCommand(tool, args) {
  const env = tool.electron ? process.env : { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  if (app.isPackaged) {
    const dir = path.join(process.resourcesPath, 'outils');
    if (tool.electron) return { command: [`--outil=${path.basename(tool.script, '.cjs')}`, ...args], cwd: dir, env };
    return { command: [path.join(dir, path.basename(tool.script).replace(/\.mts$/, '.mjs')), ...args], cwd: dir, env };
  }
  const cwd = path.join(__dirname, '..');
  const script = path.join(cwd, tool.script);
  return { command: tool.electron ? [script, ...args] : ['--import', 'tsx', script, ...args], cwd, env };
}

// Dossier Drive où arrivent les pochettes renommées (AZ_<KIT>.jpg).
function coversDriveDir() {
  if (process.env.RESONANCE_COVERS_DRIVE) return process.env.RESONANCE_COVERS_DRIVE;
  const os = require('node:os');
  const candidates = [];
  for (const d of ['G:', 'H:', 'I:']) candidates.push(path.join(d, 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Google Drive', 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  return candidates.find((c) => fsSync.existsSync(c)) || candidates[0];
}

const TOOLS = {
  tri: {
    label: 'Trier la bibliothèque',
    script: 'tools/machine-tri.mts',
    args: (root, opts) => (opts && opts.dryRun ? [root] : [root, '--apply']),
    destructive: true, // N06 : --apply déplace/renomme des fichiers
  },
  pochettes: {
    label: 'Récupérer les pochettes depuis Google Drive',
    script: 'tools/sync-pochettes.cjs',
    electron: true, // natif (nativeImage) : pas de ELECTRON_RUN_AS_NODE
    args: (root) => [root, coversDriveDir()],
  },
  reception: {
    label: 'Récupérer les sons téléchargés',
    script: 'tools/reception-downloads.mts',
    args: (root) => [root],
  },
  nettoyage: {
    label: 'Nettoyer la réception (archives vers D:)',
    script: 'tools/reception-downloads.mts',
    args: (root) => [root, '--clean-only'],
    destructive: true, // N06/E08 : supprime/déplace des fichiers téléchargés
  },
  decoupe: {
    label: 'Découper les boucles de batterie en sons seuls',
    script: 'tools/decoupe-loops.mts',
    args: (root) => [root, '--apply', '--limit', '800'],
  },
  auditBoucles: {
    label: 'Retrouver et déplacer les boucles mal rangées',
    script: 'tools/audit-boucles.mts',
    args: (root) => [root, '--apply'],
    destructive: true, // déplace ou réécrit des fichiers de la bibliothèque
  },
  verifier: {
    label: 'Vérifier le tri (ne change rien)',
    script: 'tools/verifier-tri.mts',
    args: (root) => [root],
  },
  fabrique: {
    label: 'Fabriquer et vérifier les kits de batterie',
    script: 'tools/fabrique-pack-batterie.mts',
    args: (root) => [root, '--apply', '--check'],
    destructive: true, // déplace ou réécrit des fichiers de la bibliothèque
  },
  auditKits: {
    label: 'Contrôler chaque kit (ne change rien)',
    script: 'tools/audit-kits-zones.mts',
    args: (root) => [root],
  },
  analyse: {
    label: 'Analyser l’OP-1 (ne change rien)',
    script: 'tools/analyse-machine-op1.mts',
    args: () => [op1Root],
  },
  remplacer: {
    label: 'Remplacement des kits en lot (suspendu)',
    disabledReason: 'Transfert en lot non qualifié : utilisez les studios batterie et synthèse, sans purge.',
  },
};
const runningTools = new Map(); // id -> child

handle('tools:list', () => Object.entries(TOOLS).map(([id, t]) => ({ id, label: t.label, disabledReason: t.disabledReason, destructive: !!t.destructive })));

handle('tools:run', (_e, id, opts) => {
  const t = TOOLS[id];
  if (!t) return { ok: false, error: 'outil inconnu' };
  if (t.disabledReason) return {ok:false,error:t.disabledReason};
  // N06 : toute action destructive exige une confirmation explicite de
  // l'opérateur (case cochée dans l'UI → { confirm: true }). Sans confirmation,
  // un outil destructif ne fait que son essai à blanc / simulation.
  if (t.destructive && !(opts && opts.confirm)) {
    return { ok: false, error: `« ${t.label} » est une action destructive : cochez la case de confirmation pour l'exécuter réellement.` };
  }
  if (runningTools.size > 0) return { ok: false, error: `« ${TOOLS[runningTools.keys().next().value].label} » tourne déjà — un seul outil à la fois.` };
  const root = currentRoot;
  if (!root) return { ok: false, error: 'pas de dossier de travail choisi' };
  if (id === 'analyse' && !hasUniqueOp1Root(op1Root)) return {ok:false,error:'Volume OP-1 ambigu ou absent.'};
  if (mutationLock) return { ok: false, error: 'Un rangement est en cours dans l’appli : attendez la fin.' };
  const { command, cwd, env } = toolCommand(t, t.args(root, opts || {}));
  let child;
  try { child = spawn(process.execPath, command, { cwd, env }); }
  catch (err) { return { ok: false, error: `L’outil n’a pas démarré : ${err.message}` }; }
  const send = (line) => { if (mainWindow) mainWindow.webContents.send('tools:output', { id, line }); };
  const run = { child, closed: null };
  // L'outil reste « en cours » jusqu'à sa vraie fin, même après « Arrêter » (N54).
  run.closed = new Promise((resolve) => {
    let ended = false;
    const finish = async (code) => {
      if (ended) return;
      ended = true;
      // Un outil coupé net laisse son verrou. C'est NOTRE enfant, il est fini :
      // on peut le retirer sans risque.
      const owner = await readOwner(lockPathFor(root));
      if (owner && owner.pid === child.pid) await removeOrphanLock(root, owner.token).catch(() => undefined);
      if (runningTools.get(id) === run) runningTools.delete(id);
      if (mainWindow) mainWindow.webContents.send('tools:done', { id, code });
      resolve();
    };
    child.on('close', finish);
    child.on('error', (err) => { send(`erreur: ${err.message}`); if (child.pid === undefined) finish(-1); });
  });
  runningTools.set(id, run);
  for (const stream of [child.stdout, child.stderr]) {
    // Une ligne peut arriver en plusieurs morceaux : on garde le reste.
    const decoder = new StringDecoder('utf8');
    let rest = '';
    stream.on('data', (data) => {
      const lines = (rest + decoder.write(data)).split(/\r?\n/);
      rest = lines.pop();
      for (const line of lines) if (line) send(line);
    });
    stream.on('end', () => { rest += decoder.end(); if (rest) send(rest); rest = ''; });
  }
  return { ok: true };
});

handle('tools:stop', async () => {
  const runs = [...runningTools.values()];
  for (const run of runs) run.child.kill();
  await Promise.race([Promise.all(runs.map((run) => run.closed)), new Promise((resolve) => setTimeout(resolve, 10_000))]);
  return runningTools.size === 0;
});

handle('tools:status', () => [...runningTools.keys()]);

// ---- config ----------------------------------------------------------------

handle('cfg:get', async (_e, key) => (await readConfig())[key] ?? null);
handle('cfg:set', async (_e, key, value) => {
  await writeConfig({ [key]: value });
  return true;
});

// ---- app lifecycle -------------------------------------------------------------

app.whenReady().then(async () => {
  const cfg = await readConfig();
  void detectOp1();
  const saved = usableLibraryRoot(cfg.libraryRoot);
  if (saved.ok) currentRoot = saved.root;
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
