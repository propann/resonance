'use strict';
// Last-line IPC validation for the only supported target: original OP-1.
// Keep this independent of renderer state; tests compare the real TS encoder.
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const OG_MAX_FRAMES = 44100 * 6;
const OG_DRUM_MAX_FRAMES = 44100 * 12;
const RATE_44100 = Buffer.from('400eac44000000000000', 'hex');

function parseOriginalPcm(payload, maxFrames) {
  if (!payload || payload.target !== 'op-1-original') throw new Error('Choisir explicitement OP-1 original.');
  const raw = payload.aif;
  if (!raw || Object.prototype.toString.call(raw) !== '[object ArrayBuffer]' || raw.byteLength < 12 || raw.byteLength > maxFrames * 2 + 65536) {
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
    throw new Error('Chunks requis du patch original absents ou invalides.');
  }
  const frames = b.readUInt32BE(comm.start + 2);
  if (b.readUInt16BE(comm.start) !== 1 || b.readUInt16BE(comm.start + 6) !== 16 ||
    !b.subarray(comm.start + 8, comm.start + 18).equals(RATE_44100) ||
    !frames || frames > maxFrames) throw new Error('PCM OG attendu : mono, 16 bits, 44,1 kHz, durée dans le budget.');
  const dataOffset = b.readUInt32BE(ssnd.start);
  const blockSize = b.readUInt32BE(ssnd.start + 4);
  if (dataOffset !== 0 || blockSize !== 0 || ssnd.size !== 8 + frames * 2) throw new Error('Longueur de données PCM OG incohérente.');
  if (b.toString('ascii', appl.start, appl.start + 4) !== 'op-1') throw new Error('Signature op-1 absente.');
  let meta;
  try { meta = JSON.parse(b.toString('utf8', appl.start + 4, appl.end).replace(/\0+$/, '').trim()); }
  catch { throw new Error('Métadonnées OP-1 invalides.'); }
  return { b, meta, frames, pcmStart: ssnd.start + 8 };
}

function validateOriginalSampler(payload) {
  const { b, meta, frames, pcmStart } = parseOriginalPcm(payload, OG_MAX_FRAMES);
  // Un patch muet ou figé sur une valeur constante n'est pas un son (N78).
  let min = Infinity, max = -Infinity;
  for (let j = 0; j < frames; j++) {
    const n = b.readInt16BE(pcmStart + j * 2);
    if (n < min) min = n;
    if (n > max) max = n;
  }
  if (max - min < 2) throw new Error('Patch sans signal : rien à envoyer.');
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

/** Structural and audible finished kit, produced by the original drum encoder. */
function validateOriginalDrum(payload) {
  const { b, meta, frames, pcmStart } = parseOriginalPcm(payload, OG_DRUM_MAX_FRAMES);
  if (!meta || meta.type !== 'drum' || meta.drum_version !== 2 || meta.stereo === true ||
      typeof meta.name !== 'string' || !meta.name.trim() || meta.name.length > 24) {
    throw new Error('Métadonnées batterie OP-1 original attendues (drum v2).');
  }
  const maxMarker = Math.min(2147483647, Math.round(frames * 2 ** 31 / OG_DRUM_MAX_FRAMES));
  const table = (key, valid) => {
    if (!Array.isArray(meta[key]) || meta[key].length !== 24 ||
        meta[key].some(n => !Number.isInteger(n) || !valid(n))) throw new Error('Table batterie OG invalide : ' + key);
  };
  table('start', n => n >= 0 && n <= maxMarker);
  table('end', n => n >= 0 && n <= maxMarker);
  table('pitch', n => n >= -24 && n <= 24);
  table('playmode', n => [8192,4096,20480].includes(n));
  table('reverse', n => [8192,19968].includes(n));
  table('volume', n => n >= 0 && n <= 32767);
  for (const key of ['dyna_env','fx_params','lfo_params']) {
    if (!Array.isArray(meta[key]) || meta[key].length !== 8 ||
        meta[key].some(n => !Number.isInteger(n) || n < 0 || n > 32767)) {
      throw new Error('Table de paramètres batterie OG invalide : ' + key);
    }
  }
  let last = 0, audible = 0;
  for (let i = 0; i < 24; i++) {
    const start = meta.start[i], end = meta.end[i];
    if (start < last || end <= start) throw new Error('Marqueurs OG non ordonnés ou pad vide : ' + (i+1));
    last = end;
    const frame = n => Math.min(frames, Math.round(n * OG_DRUM_MAX_FRAMES / 2 ** 31));
    let min = Infinity, max = -Infinity;
    for (let j = frame(start); j < frame(end); j++) {
      const n = b.readInt16BE(pcmStart + j*2);
      min = Math.min(min,n); max = Math.max(max,n);
    }
    if (max - min < 2) throw new Error('Pad sans signal alternatif PCM : ' + (i+1));
    if (meta.volume[i] !== 0) audible++;
  }
  if (!audible) throw new Error('Kit entièrement muet.');
  return b;
}

function validateDrumConvention(payload, name) {
  if (typeof payload.conventionJson !== 'string' || Buffer.byteLength(payload.conventionJson) > 262144) throw new Error('Convention de pads invalide.');
  let c;
  try { c = JSON.parse(payload.conventionJson); } catch { throw new Error('Convention de pads illisible.'); }
  if (!c || !Array.isArray(c.kits) || c.kits.length !== 1 || c.kits[0]?.file !== name ||
      !c.kits[0].rows || typeof c.kits[0].rows !== 'object' || Array.isArray(c.kits[0].rows) ||
      !Object.keys(c.kits[0].rows).length ||
      Object.values(c.kits[0].rows).some(n => !Number.isInteger(n) || n < 0 || n > 24)) {
    throw new Error('Convention non liée à ce kit ou positions de pads invalides.');
  }
  return Buffer.from(payload.conventionJson, 'utf8');
}

async function requireAbsent(file) {
  try { await fs.lstat(file); }
  catch (err) { if (err?.code === 'ENOENT') return; throw err; }
  const err = new Error('Fichier déjà présent : aucun écrasement.');
  err.code = 'EEXIST';
  throw err;
}

/** Stage BOTH new files and verify before any publication. Convention first:
 * an interruption may leave a new sidecar, never replace either old file.
 * FAT cannot guarantee atomic publication of two files; report partial state. */
async function publishNewDrumPair(aif, bytes, convention, jsonBytes, recheck) {
  if (aif === convention) throw new Error('Destinations identiques.');
  const staged = [];
  const published = [];
  let attempted = false;
  try {
    await recheck();
    await requireAbsent(aif); await requireAbsent(convention);
    for (const [destination, payload] of [[convention,jsonBytes],[aif,bytes]]) {
      await recheck();
      const temp = path.join(path.dirname(destination), '.resonance-' + randomUUID() + '.part');
      const handle = await fs.open(temp, 'wx');
      staged.push({ destination, payload, temp });
      try { await handle.writeFile(payload); await handle.sync(); }
      finally { await handle.close(); }
      if (!(await fs.readFile(temp)).equals(payload)) throw new Error('Vérification fichier temporaire échouée.');
    }
    await recheck();
    await requireAbsent(aif); await requireAbsent(convention);
    for (const { destination, payload, temp } of staged) {
      await recheck();
      attempted = true;
      await fs.copyFile(temp,destination,constants.COPYFILE_EXCL);
      published.push(path.basename(destination));
      await recheck();
      const handle = await fs.open(destination,'r+');
      try { await handle.sync(); } finally { await handle.close(); }
      await recheck();
      if (!(await fs.readFile(destination)).equals(payload)) throw new Error('Vérification des octets transférés échouée.');
    }
    await recheck();
  } catch (err) {
    if (attempted) {
      throw new Error('Transfert non confirmé ; fichiers nouveaux éventuellement partiels. Aucun fichier existant écrasé. Vérifier la machine avant réessai. ' + (published.length ? 'Publiés : ' + published.join(', ') + '. ' : '') + err.message);
    }
    throw err;
  } finally {
    // Don't remove anything by path if the volume changed since staging.
    try { await recheck(); for (const item of staged) await fs.unlink(item.temp).catch(()=>{}); }
    catch { /* staging left on the disconnected volume, explicit inspection */ }
  }
}

module.exports = { validateOriginalSampler, publishNewSampler, validateOriginalDrum, validateDrumConvention, publishNewDrumPair };
