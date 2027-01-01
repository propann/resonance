'use strict';
// Verrou unique de la bibliothèque, commun à l'appli et aux outils en ligne de
// commande : un seul programme à la fois déplace ou écrit des sons.
// Le fichier dit QUI le tient, pour qu'un verrou orphelin soit reconnaissable (N51).
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const LOCK_REL = path.join('_MANIFEST', '.machine-tri.lock');
const lockPathFor = (root) => path.join(root, LOCK_REL);

async function readOwner(lockPath) {
  try {
    const owner = JSON.parse(await fs.readFile(lockPath, 'utf8'));
    return owner && typeof owner === 'object' ? owner : null;
  } catch { return null; }
}

/** 'alive' | 'dead' | 'unknown' — jamais « mort » sans preuve. */
function ownerState(owner) {
  if (!owner || !Number.isInteger(owner.pid) || owner.pid <= 0 || owner.host !== os.hostname()) return 'unknown';
  try { process.kill(owner.pid, 0); return 'alive'; }
  catch (err) { return err?.code === 'ESRCH' ? 'dead' : 'alive'; }
}

function lockedError(owner) {
  const state = ownerState(owner);
  const who = owner?.label ? `« ${owner.label} »` : 'un programme inconnu';
  const err = new Error(state === 'dead'
    ? `Bibliothèque verrouillée par ${who}, qui s’est arrêté sans la libérer.`
    : `Bibliothèque verrouillée par ${who} : attendez la fin avant de réessayer.`);
  err.code = 'ELIBRARYLOCKED';
  err.owner = owner;
  err.ownerState = state;
  return err;
}

/** Prend le verrou ou refuse. Rend l'objet à passer à `release`. */
async function acquireLibraryLock(root, label) {
  const lockPath = lockPathFor(root);
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  let handle;
  try { handle = await fs.open(lockPath, 'wx'); }
  catch (err) {
    if (err?.code === 'EEXIST') throw lockedError(await readOwner(lockPath));
    throw err;
  }
  const token = randomUUID();
  try {
    await handle.writeFile(JSON.stringify({ token, label, pid: process.pid, host: os.hostname(), startedAt: new Date().toISOString() }));
    await handle.sync();
  } catch (err) { await handle.close().catch(() => undefined); await fs.unlink(lockPath).catch(() => undefined); throw err; }
  await handle.close();
  return { token, root, lockPath };
}

/** Libère NOTRE verrou ; celui d'un autre n'est jamais touché. Peut être rappelé
 * après un échec : rien n'est oublié tant que le fichier est encore là (N57). */
async function releaseLibraryLock(lock) {
  const owner = await readOwner(lock.lockPath);
  if (!owner && !fsSync.existsSync(lock.lockPath)) return;
  if (owner?.token !== lock.token) return;
  await fs.unlink(lock.lockPath);
}

/** Retire un verrou dont le propriétaire est PROUVÉ arrêté, après accord de
 * l'utilisateur. Le jeton lu avant la question doit être encore en place. */
async function removeOrphanLock(root, token) {
  const lockPath = lockPathFor(root);
  const owner = await readOwner(lockPath);
  if (!owner || owner.token !== token || ownerState(owner) !== 'dead') throw new Error('Le verrou a changé : rien n’a été retiré.');
  await fs.unlink(lockPath);
}

/** Refuse une écriture pendant qu'un AUTRE programme tient la bibliothèque (N49). */
async function assertNotLockedByOther(root, ownLock) {
  if (ownLock?.root === root) return;
  const lockPath = lockPathFor(root);
  if (fsSync.existsSync(lockPath)) throw lockedError(await readOwner(lockPath));
}

module.exports = { acquireLibraryLock, releaseLibraryLock, removeOrphanLock, assertNotLockedByOther, ownerState, readOwner, lockPathFor };
