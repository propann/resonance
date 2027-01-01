'use strict';
// Réglages de l'appli. Deux promesses : la dernière version saine n'est jamais
// écrasée par une version abîmée, et un échec d'écriture est dit, pas avalé.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

async function readJson(file) {
  try {
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? { state: 'ok', value } : { state: 'damaged' };
  } catch (err) {
    return { state: err?.code === 'ENOENT' ? 'absent' : 'damaged' };
  }
}

/** @param {() => string} getPath emplacement du fichier principal */
function makeConfigStore(getPath) {
  let queue = Promise.resolve();

  async function read() {
    for (const file of [getPath(), getPath() + '.bak']) {
      const found = await readJson(file);
      if (found.state === 'ok') return found.value;
    }
    return {};
  }

  async function replace(file, text) {
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      const handle = await fs.open(temp, 'wx');
      try { await handle.writeFile(text, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      // Windows refuse parfois le renommage si le fichier est lu au même instant.
      for (let attempt = 0; ; attempt++) {
        try { await fs.rename(temp, file); return; }
        catch (err) {
          if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err?.code)) throw err;
          await new Promise((resolve) => setTimeout(resolve, 40 * (attempt + 1)));
        }
      }
    } finally { await fs.rm(temp, { force: true }).catch(() => undefined); }
  }

  async function apply(patch) {
    const file = getPath();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const main = await readJson(file);
    const current = main.state === 'ok' ? main.value : await read();
    if (main.state === 'ok') await replace(file + '.bak', JSON.stringify(main.value, null, 2));
    // Un fichier abîmé est gardé à côté : il reste récupérable à la main.
    else if (main.state === 'damaged') await fs.copyFile(file, `${file}.illisible-${Date.now()}`).catch(() => undefined);
    await replace(file, JSON.stringify({ ...current, ...patch }, null, 2));
  }

  /** Les écritures passent une par une ; un échec n'empêche pas la suivante. */
  function write(patch) {
    const result = queue.then(() => apply(patch));
    queue = result.catch(() => undefined);
    return result;
  }

  return { read, write };
}

module.exports = { makeConfigStore };
