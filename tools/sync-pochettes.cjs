// Sync des pochettes de kits depuis le dossier Drive (OP-1_DRUM_PATCHES_COVERS)
// vers la bibliothèque (03_HARDWARE/OP-1_DRUM_PATCHES/covers), au format vendeur.
//
//   npx electron tools/sync-pochettes.cjs <libRoot> [srcDir]
//
// srcDir par défaut : $RESONANCE_COVERS_DRIVE, sinon le premier dossier
// « Mon Drive/OP-1_DRUM_PATCHES_COVERS » trouvé sur G:/H:/I: ou dans le
// Google Drive / Mon Drive du profil. Depuis l'app, le bouton OUTILS
// « Synchroniser les pochettes » lance exactement cette commande.
//
// Chaque image nommée AZ_<KIT>.jpg/.png est convertie :
//   - web    : JPG, 1500 px maximum, <= 300 Ko
//   - master : PNG, 3000 px maximum, <= 5 Mo
// Jamais agrandie, jamais déformée : les proportions de la source sont gardées.
// Une pochette remplacée n'est pas perdue : l'ancienne va dans covers/anciennes/.
// Les pochettes dont le nom ne correspond à aucun pack existant sont
// installées quand même mais signalées « SANS KIT » (à créer dans la fabrique).

const { app, nativeImage } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { acquireLibraryLock, releaseLibraryLock } = require('../desktop/libraryLock.cjs');
const os = require('node:os');

const COVERS_REL = path.join('03_HARDWARE', 'OP-1_DRUM_PATCHES', 'covers');
const NAME_RE = /^AZ_[A-Z0-9_]+_KIT$/i;
const WEB_SIZE = 1500;
const WEB_MAX = 300 * 1024;
const MASTER_MAX = 3000;
const PNG_MAX = 5 * 1024 * 1024;

function defaultSrcDir() {
  if (process.env.RESONANCE_COVERS_DRIVE) return process.env.RESONANCE_COVERS_DRIVE;
  const candidates = [];
  for (const d of ['G:', 'H:', 'I:']) candidates.push(path.join(d, 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Google Drive', 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  candidates.push(path.join(os.homedir(), 'Mon Drive', 'OP-1_DRUM_PATCHES_COVERS'));
  return candidates.find((c) => fs.existsSync(c)) || candidates[0];
}

/** Noms de kits connus = packs existants dans la bibliothèque. */
async function knownKits(libRoot) {
  const dir = path.join(libRoot, '03_HARDWARE', 'OP-1_DRUM_PATCHES');
  const names = new Set();
  try {
    for (const f of await fsp.readdir(dir)) {
      if (f.endsWith('.pack.json')) names.add(f.replace(/\.pack\.json$/, '').toUpperCase());
    }
  } catch { /* dossier absent */ }
  return names;
}

/** Réduit à `max` pixels sur le grand côté, sans déformer ni agrandir. */
function fitInside(img, max) {
  const { width, height } = img.getSize();
  const scale = Math.min(1, max / Math.max(width, height));
  if (scale === 1) return img;
  return img.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' });
}

/** Essaie les tailles et qualités de la plus belle à la plus légère. */
function encodeUnder(img, maxPixels, maxBytes, encoders) {
  for (let pixels = maxPixels; pixels >= 300; pixels = Math.round(pixels * 0.85)) {
    const sized = fitInside(img, pixels);
    for (const encode of encoders) {
      const bytes = encode(sized);
      if (bytes.length <= maxBytes) return { bytes, size: sized.getSize() };
    }
  }
  return null;
}

/** Écrit la nouvelle version ; l'ancienne, si elle diffère, est rangée à côté. */
async function publishCover(coversDir, name, bytes) {
  const target = path.join(coversDir, name);
  const previous = await fsp.readFile(target).catch((err) => { if (err.code === 'ENOENT') return null; throw err; });
  if (previous && previous.equals(bytes)) return false;
  const temp = `${target}.${process.pid}.part`;
  await fsp.writeFile(temp, bytes, { flag: 'wx' });
  try {
    if (previous) {
      const sha = createHash('sha256').update(previous).digest('hex').slice(0, 8);
      const kept = path.join(coversDir, 'anciennes', `${path.parse(name).name}_${sha}${path.extname(name)}`);
      await fsp.mkdir(path.dirname(kept), { recursive: true });
      await fsp.copyFile(target, kept, fs.constants.COPYFILE_EXCL).catch((err) => { if (err.code !== 'EEXIST') throw err; });
    }
    await fsp.rename(temp, target);
  } finally { await fsp.rm(temp, { force: true }); }
  return true;
}

async function syncOne(srcFile, coversDir, known) {
  // Drive ajoute parfois « (1) » aux doublons de téléchargement : on le retire.
  const base = path.basename(srcFile).replace(/\.(jpe?g|png)$/i, '').replace(/ \(\d+\)$/, '');
  if (!NAME_RE.test(base)) return { status: `ignoré (nom non conforme) : ${path.basename(srcFile)}`, done: false };
  const img = nativeImage.createFromPath(srcFile);
  if (img.isEmpty()) return { status: `ignoré (image illisible) : ${path.basename(srcFile)}`, done: false };
  const size = img.getSize();
  const name = base.toUpperCase();

  const web = encodeUnder(img, WEB_SIZE, WEB_MAX, [90, 85, 80, 75, 70].map((q) => (i) => i.toJPEG(q)));
  const master = encodeUnder(img, MASTER_MAX, PNG_MAX, [(i) => i.toPNG()]);
  if (!web || !master) return { status: `ignoré (impossible à alléger sans l'abîmer) : ${path.basename(srcFile)}`, done: false };

  await fsp.mkdir(coversDir, { recursive: true });
  const changed = [await publishCover(coversDir, `${name}.jpg`, web.bytes), await publishCover(coversDir, `${name}.png`, master.bytes)].some(Boolean);
  const kit = known.has(name) ? 'kit connu' : '⚠ SANS KIT correspondant';
  const square = size.width === size.height ? '' : ' ⚠ image non carrée (proportions gardées)';
  const show = (o) => `${o.size.width}x${o.size.height} ${(o.bytes.length / 1024).toFixed(0)} Ko`;
  return {
    status: `${name} ← ${path.basename(srcFile)} : ${changed ? `jpg ${show(web)}, png ${show(master)}` : 'déjà à jour'} — ${kit}${square}`,
    done: true,
    orphan: !known.has(name),
  };
}

async function main() {
  const libRoot = path.resolve(process.argv[2] || '');
  const srcDir = path.resolve(process.argv[3] || defaultSrcDir());
  if (!libRoot || !fs.existsSync(libRoot)) {
    console.error('usage: npx electron tools/sync-pochettes.cjs <libRoot> [srcDir]');
    process.exitCode = 2;
    return;
  }
  console.log(`sync pochettes : ${srcDir}`);
  console.log(`  -> ${path.join(libRoot, COVERS_REL)}`);
  if (!fs.existsSync(srcDir)) {
    console.error(`dossier source introuvable : ${srcDir} (définir RESONANCE_COVERS_DRIVE)`);
    process.exitCode = 2;
    return;
  }
  const coversDir = path.join(libRoot, COVERS_REL);
  const known = await knownKits(libRoot);
  console.log(`  ${known.size} kits connus dans la bibliothèque`);
  const files = (await fsp.readdir(srcDir)).filter((f) => /\.(jpe?g|png)$/i.test(f)).sort();
  let done = 0;
  let skipped = 0;
  let orphans = 0;
  const lock = await acquireLibraryLock(libRoot, 'Récupérer les pochettes');
  try {
  for (const f of files) {
    const r = await syncOne(path.join(srcDir, f), coversDir, known);
    console.log(`  ${r.status}`);
    if (r.done) {
      done++;
      if (r.orphan) orphans++;
    } else skipped++;
  }
  } finally { await releaseLibraryLock(lock); }
  console.log(`terminé : ${done} synchronisées (${orphans} sans kit), ${skipped} ignorées.`);
  console.log(`ensuite : OUTILS → « Fabriquer + vérifier les packs batterie » pour mettre à jour les champs cover.`);
}

app.whenReady().then(async () => {
  try {
    await main();
  } catch (e) {
    console.error((e && e.stack) || e);
    process.exitCode = 1;
  }
  app.exit(process.exitCode || 0);
});
