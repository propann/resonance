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
//   - web    : JPG 1500x1500, q90 (abaissé jusqu'à q70), <= 300 Ko
//   - master : PNG carré, résolution NATIVE de la source (jamais d'upscale),
//              ramené à 3000 px max, <= 5 Mo
// Les pochettes dont le nom ne correspond à aucun pack existant sont
// installées quand même mais signalées « SANS KIT » (à créer dans la fabrique).

const { app, nativeImage } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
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

async function syncOne(srcFile, coversDir, known) {
  // Drive ajoute parfois « (1) » aux doublons de téléchargement : on le retire.
  const base = path.basename(srcFile).replace(/\.(jpe?g|png)$/i, '').replace(/ \(\d+\)$/, '');
  if (!NAME_RE.test(base)) return { status: `ignoré (nom non conforme) : ${path.basename(srcFile)}`, done: false };
  const img = nativeImage.createFromPath(srcFile);
  if (img.isEmpty()) return { status: `ignoré (image illisible) : ${path.basename(srcFile)}`, done: false };
  const size = img.getSize();
  const name = base.toUpperCase();

  // Web : JPG 1500x1500, q90 abaissé si > 300 Ko.
  const web = img.resize({ width: WEB_SIZE, height: WEB_SIZE, quality: 'best' });
  let q = 90;
  let jpgBuf = web.toJPEG(q);
  while (jpgBuf.length > WEB_MAX && q > 70) {
    q -= 5;
    jpgBuf = web.toJPEG(q);
  }

  // Master : PNG à la résolution native (pas d'upscale), 3000 px max.
  const master = size.width > MASTER_MAX || size.height > MASTER_MAX
    ? img.resize({ width: MASTER_MAX, height: MASTER_MAX, quality: 'best' })
    : img;
  const pngBuf = master.toPNG();

  await fsp.mkdir(coversDir, { recursive: true });
  await fsp.writeFile(path.join(coversDir, `${name}.jpg`), jpgBuf);
  await fsp.writeFile(path.join(coversDir, `${name}.png`), pngBuf);
  const kit = known.has(name) ? 'kit connu' : '⚠ SANS KIT correspondant';
  const pngNote = pngBuf.length > PNG_MAX ? ' ⚠ PNG > 5 Mo' : '';
  return {
    status: `${name} ← ${path.basename(srcFile)} (${size.width}x${size.height}) : jpg 1500 q${q} ${(jpgBuf.length / 1024).toFixed(0)} Ko, png ${(pngBuf.length / 1048576).toFixed(2)} Mo — ${kit}${pngNote}`,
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
  for (const f of files) {
    const r = await syncOne(path.join(srcDir, f), coversDir, known);
    console.log(`  ${r.status}`);
    if (r.done) {
      done++;
      if (r.orphan) orphans++;
    } else skipped++;
  }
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
  app.quit();
});
