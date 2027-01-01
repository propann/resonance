// Geôle de chemins partagée par le processus principal et son banc d'essai.
//
// Le contrôle historique comparait des chaînes : `path.resolve(root, rel)` puis
// un `startsWith`. Suffisant contre `..` et les chemins absolus, insuffisant
// contre les liens : une jonction Windows placée DANS le dossier de travail
// pointait ailleurs, et le préfixe restait valide. Vérifié sur la machine :
// lecture de `C:\Windows\win.ini` acceptée à travers une jonction.
//
// D'où la règle ici : on compare les chemins réels, pas les chaînes.

const fsSync = require('node:fs');
const path = require('node:path');
const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');

const EST_WINDOWS = process.platform === 'win32';

/**
 * Chemin réel d'un chemin qui peut ne pas exister encore : on remonte au plus
 * proche ancêtre existant, puis on recolle la fin. Un lien est ainsi résolu
 * même quand la cible finale est encore à créer (writeFile d'un fichier neuf).
 */
function realPathOf(cible) {
  let courant = cible;
  const reste = [];
  for (let garde = 0; garde < 256; garde++) {
    try {
      const reel = resoudreExistant(courant);
      return reste.length ? path.resolve(reel, ...reste.reverse()) : reel;
    } catch (err) {
      if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) {
        throw new Error('Chemin impossible à vérifier : accès refusé par sécurité.');
      }
      // « Introuvable » peut cacher un lien dont la cible n'existe pas encore :
      // écrire au travers créerait un fichier ailleurs (N55).
      if (estUnLien(courant)) throw new Error('Lien suspendu : accès refusé par sécurité.');
      reste.push(path.basename(courant));
      const parent = path.dirname(courant);
      if (parent === courant) throw new Error('Volume introuvable.');
      courant = parent;
    }
  }
  throw new Error('Chemin trop profond.');
}

function resoudreExistant(p) {
  try {
    return fsSync.realpathSync.native(p);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) throw err;
    // Certains volumes (clés, disques virtuels) refusent l'appel natif.
    return fsSync.realpathSync(p);
  }
}

function estUnLien(p) {
  try {
    return fsSync.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

const normalise = (p) => (EST_WINDOWS ? p.toLowerCase() : p);

/** A read started from the renderer must not follow a different active root.
 * Optional for existing IPC callers. This assertion never adopts a path. */
function assertExpectedRoot(current, expected) {
  if (expected === undefined) return;
  if (typeof expected !== 'string' || !expected || !current ||
      normalise(path.resolve(expected)) !== normalise(path.resolve(current))) {
    throw new Error('Dossier de bibliothèque changé.');
  }
}


/**
 * Construit la fonction de résolution pour une racine mobile.
 * @param {() => string | null} lireRacine renvoie la racine courante (ou null)
 * @param {string} label nom de la racine dans les messages d'erreur
 */
function makeJail(lireRacine, label = 'dossier de travail') {
  let racineMemorisee = null;
  let racineReelle = null;

  return function resolveInRoot(rel) {
    const racineBrute = lireRacine();
    if (!racineBrute) throw new Error(`Aucun(e) ${label} sélectionné(e).`);
    // la racine peut arriver avec des / ou un séparateur final (F:\) :
    // on normalise, et on retire le séparateur final pour comparer des préfixes
    let racine = path.resolve(racineBrute);
    if (racine.length > 1 && racine.endsWith(path.sep)) racine = racine.slice(0, -1);
    if (racine !== racineMemorisee) {
      racineMemorisee = racine;
      racineReelle = normalise(realPathOf(racine));
      if (racineReelle.length > 1 && racineReelle.endsWith(path.sep)) racineReelle = racineReelle.slice(0, -1);
    }

    const abs = path.resolve(racine, rel || '.');
    if (abs !== racine && !abs.startsWith(racine + path.sep)) {
      throw new Error(`Chemin hors du ${label}.`);
    }

    const cible = normalise(realPathOf(abs));
    if (cible !== racineReelle && !cible.startsWith(racineReelle + path.sep)) {
      throw new Error(`Chemin hors du ${label} (lien sortant).`);
    }
    return abs;
  };
}

/** Retire uniquement le fichier ordinaire qui a réellement été traité.
 * Appelé sous le verrou du lot : si le contenu, l’identité ou la racine
 * ont changé, la source reste en réception. Pas de suppression récursive. */
async function verifyAndRemoveFile(abs, expectedSha, assertCurrent = () => {}) {
  if (typeof expectedSha !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedSha)) return false;
  assertCurrent();
  const before = await fs.lstat(abs);
  if (!before.isFile() || before.isSymbolicLink()) return false;
  const actual = createHash('sha256').update(await fs.readFile(abs)).digest('hex');
  if (actual !== expectedSha.toLowerCase()) return false;
  const after = await fs.lstat(abs);
  if (!after.isFile() || after.isSymbolicLink() ||
      before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) return false;
  assertCurrent();
  await fs.unlink(abs);
  return true;
}

/** Retire UN fichier ordinaire. Un dossier ou un lien est refusé : le contenu
 * d'une cible remplacée entre-temps ne part jamais avec elle (N48, N56).
 * Renvoie true si, à la fin, le fichier n'est plus là. */
async function removeOrdinaryFile(abs, assertCurrent = () => {}) {
  let st;
  try { st = await fs.lstat(abs); }
  catch (err) { if (err?.code === 'ENOENT') return true; throw err; }
  if (!st.isFile() || st.isSymbolicLink()) throw new Error('Suppression refusée : seul un fichier ordinaire peut être retiré.');
  assertCurrent();
  await fs.unlink(abs);
  return true;
}

/** Une bibliothèque est un vrai dossier, jamais un fichier ni un dossier système (N47). */
function usableLibraryRoot(absPath) {
  if (typeof absPath !== 'string' || !absPath || !path.isAbsolute(absPath)) return { ok: false, error: 'Dossier invalide.' };
  const abs = path.resolve(absPath);
  let st;
  try { st = fsSync.statSync(abs); } catch { return { ok: false, error: 'Dossier introuvable.' }; }
  if (!st.isDirectory()) return { ok: false, error: 'Ce n’est pas un dossier.' };
  const real = normalise(resoudreExistant(abs));
  const system = (EST_WINDOWS
    ? [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData]
    : ['/bin', '/boot', '/dev', '/etc', '/lib', '/proc', '/sbin', '/sys', '/usr']).filter(Boolean).map((p) => normalise(path.resolve(p)));
  const systemDrive = EST_WINDOWS ? normalise(path.parse(process.env.SystemRoot || 'C:\\').root) : '/';
  if (real === systemDrive || system.some((p) => real === p || real.startsWith(p + path.sep))) {
    return { ok: false, error: 'Dossier système : choisissez un dossier réservé à vos sons.' };
  }
  return { ok: true, root: abs };
}

const makeResolveInRoot = (lireRacine) => makeJail(lireRacine, 'dossier de travail');
/** Geôle pour la racine d'un périphérique détecté (ex. le disque de l'OP-1). */
const makeResolveInDevice = (lireRacine) => makeJail(lireRacine, 'périphérique');

module.exports = { makeResolveInRoot, makeResolveInDevice, makeJail, realPathOf, assertExpectedRoot, verifyAndRemoveFile, removeOrdinaryFile, usableLibraryRoot };
