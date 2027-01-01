'use strict';
// Last-line IPC validation for the only supported target: original OP-1.
// Keep this independent of renderer state; tests compare the real TS encoder.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const OG_MAX_FRAMES = 44100 * 6;
const OG_MAX_BYTES = OG_MAX_FRAMES * 2 + 65536;
const RATE_44100 = Buffer.from('400eac44000000000000', 'hex');

function validateOriginalSampler(payload) {
  if (!payload || payload.target !== 'op-1-original') throw new Error('Choisir explicitement OP-1 original.');
  const raw = payload.aif;
  if (!raw || Object.prototype.toString.call(raw) !== '[object ArrayBuffer]' || raw.byteLength < 12 || raw.byteLength > OG_MAX_BYTES) {
    throw new Error('Taille de patch OP-1 original invalide.');
  }
  const b = Buffer.from(raw);
  if (b.toString('ascii', 0, 4) !== 'FORM' || b.toString('ascii', 8, 12) !== 'AIFF' || b.readUInt32BE(4) !== b.length - 8) {
    throw new Error('OP-1 original : AIFF PCM mono uniquement (pas AIFC Field).');
  }
  let offset = 12;
  const chunks = new Map();
  while (offset < b.length) {
    if (offset + 8 > b.length) throw new Error('En-tête AIFF tronqué.');
    const id = b.toString('ascii', offset, offset + 4);
    const size = b.readUInt32BE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    const next = end + (size % 2);
    if (next > b.length || chunks.has(id)) throw new Error('Chunk AIFF invalide ou dupliqué.');
    chunks.set(id, {start, end, size});
    offset = next;
  }
  const comm = chunks.get('COMM'), appl = chunks.get('APPL'), ssnd = chunks.get('SSND');
  if (!comm || comm.size !== 18 || !appl || appl.size < 5 || appl.size > 32768 || !ssnd || ssnd.size < 10 || appl.start > ssnd.start) {
    throw new Error('Chunks requis du sampler original absents ou invalides.');
  }
  const frames = b.readUInt32BE(comm.start + 2);
  if (b.readUInt16BE(comm.start) !== 1 || b.readUInt16BE(comm.start + 6) !== 16 ||
    !b.subarray(comm.start + 8, comm.start + 18).equals(RATE_44100) ||
    !frames || frames > OG_MAX_FRAMES) throw new Error('Sampler OG attendu : mono, 16 bits, 44,1 kHz, 0 < durée ≤ 6 s.');
  const dataOffset = b.readUInt32BE(ssnd.start);
  const blockSize = b.readUInt32BE(ssnd.start + 4);
  if (dataOffset !== 0 || blockSize !== 0 || ssnd.size !== 8 + frames * 2) throw new Error('Longueur de données PCM OG incohérente.');
  if (b.toString('ascii', appl.start, appl.start + 4) !== 'op-1') throw new Error('Signature op-1 absente.');
  let meta;
  try { meta = JSON.parse(b.toString('utf8', appl.start + 4, appl.end).replace(/\0+$/, '').trim()); }
  catch { throw new Error('Métadonnées sampler invalides.'); }
  if (!meta || meta.type !== 'sampler' || meta.synth_version !== 1 || meta.stereo === true ||
      typeof meta.base_freq !== 'number' || !Number.isFinite(meta.base_freq) || meta.base_freq <= 0 ||
      typeof meta.name !== 'string' || !meta.name.trim() || meta.name.length > 24) {
    throw new Error('Métadonnées OP-1 original attendues (sampler v1).');
  }
  for (const key of ['adsr','knobs','fx_params','lfo_params']) {
    if (!Array.isArray(meta[key]) || meta[key].length !== 8 || meta[key].some(n => !Number.isInteger(n) || n < 0 || n > 32767)) {
      throw new Error('Table de paramètres OG invalide : ' + key);
    }
  }
  return b;
}

/** Stage and verify on the same volume before an exclusive copy. Never replace
 * a pre-existing user file. FAT may not support hard links / atomic no-replace
 * rename. A sudden unplug during copy can leave a new partial file; it is not
 * reported successful and recovery must be explicit, never auto-overwrite. */
async function publishNewSampler(destination, bytes, recheck) {
  const temp = path.join(path.dirname(destination), '.resonance-' + randomUUID() + '.part');
  const handle = await fs.open(temp, 'wx');
  try {
    try { await handle.writeFile(bytes); await handle.sync(); }
    finally { await handle.close(); }
    if (!(await fs.readFile(temp)).equals(bytes)) throw new Error('Vérification fichier temporaire échouée.');
    await recheck();
    await fs.copyFile(temp, destination, constants.COPYFILE_EXCL);
    const target = await fs.open(destination, 'r+');
    try { await target.sync(); }
    finally { await target.close(); }
    if (!(await fs.readFile(destination)).equals(bytes)) throw new Error('Vérification des octets transférés échouée.');
  } finally { await fs.unlink(temp).catch(() => {}); }
}

module.exports = { validateOriginalSampler, publishNewSampler };
