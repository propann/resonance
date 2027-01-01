/**
 * Transfert d'un pack de données vers la machine OP-1.
 *
 * Un pack (`*.pack.json` dans 03_HARDWARE/OP-1_DRUM_PATCHES) ne contient que
 * des références de sons de la bibliothèque. À l'envoi, on le **matérialise** :
 * lecture des sources, composite 12 s, encodage `.aif` — puis copie sur le
 * disque de l'OP-1 (`drum/user` + `conventions/`) via le pont desktop.
 */

import {createVerifiedPackReader} from './verifiedPackReview';
import { audioEngine } from './audioEngine';
import { desktopFS, isDesktop } from './desktopBridge';
import { op1Bridge } from './op1Machine';

import { useOp1Store } from '../stores/op1Store';
import {
  coverFileName,
  materializePack,
  requireReadyPack,
  PACK_COVERS_DIR,
  isValidPackSource,
  packConventionTable,
  packFileName,
  packFromAiff,
  packSafeName,
  validatePack,
  type Op1PackFile,
} from './op1Pack';
import { readOp1PatchMeta } from './hardware/op1og';
import { OP1_MAX_DRUM_SEC } from './hardware/op1og';

export const PACKS_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';

/** Liste les packs de données présents dans la bibliothèque. */
export async function listPackFiles(): Promise<string[]> {
  if (!isDesktop()) return [];
  try {
    const fs = desktopFS();
    const entries = await fs.readDir(PACKS_DIR, { stats: false });
    const packs = entries.filter((e) => e.isFile && e.name.endsWith('.pack.json')).map((e) => e.name);
    // Les kits .aif sans pack, y compris ceux copiés depuis la machine.
    const named = new Set(packs.map((name) => name.replace(/\.pack\.json$/, '').toLowerCase()));
    const isAiff = (e: { isFile: boolean; name: string }) => e.isFile && /\.aiff?$/i.test(e.name);
    const found = entries.filter((e) => isAiff(e) && !named.has(e.name.replace(/\.aiff?$/i, '').toLowerCase())).map((e) => e.name);
    for (const dir of entries.filter((e) => !e.isFile && e.name.startsWith('from-machine'))) {
      const inside = await fs.readDir(`${PACKS_DIR}/${dir.name}`, { stats: false }).catch(() => []);
      found.push(...inside.filter(isAiff).map((e) => `${dir.name}/${e.name}`));
    }
    return [...packs, ...found].map((name) => `${PACKS_DIR}/${name}`).sort();
  } catch {
    return [];
  }
}

/** Lit et valide un pack de données. */
export async function readPackFile(rel: string, expectedRoot?: string): Promise<Op1PackFile> {
  if (!isDesktop()) throw new Error('build navigateur : pas de bibliothèque disque');
  const bytes = await desktopFS().readFile(rel, expectedRoot);
  const pack = /\.aiff?$/i.test(rel) ? packFromAiff(rel, bytes) : (JSON.parse(new TextDecoder().decode(bytes)) as Op1PackFile);
  const problems = validatePack(pack, { draft: true });
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));
  return pack;
}

/** Écrit un fichier d'un coup et le relit. */
async function writeChecked(rel: string, text: string, root: string): Promise<void> {
  const fs = desktopFS(), bytes = new TextEncoder().encode(text);
  const ok = fs.writeFileAtomic ? await fs.writeFileAtomic(rel, bytes, root) : await fs.writeFile(rel, bytes, root);
  if (!ok || new TextDecoder().decode(await fs.readFile(rel, root)) !== text) throw new Error(`Écriture non confirmée : ${rel}`);
}

/**
 * Enregistre un kit et sa table de pads ENSEMBLE. Les versions remplacées sont
 * gardées dans `anciens/`, et si la seconde écriture échoue la première est
 * remise comme avant : on ne reste jamais avec une paire dépareillée.
 */
export async function savePackPair(root: string, pack: Op1PackFile, conventionJson: string): Promise<string> {
  const fs = desktopFS();
  const problems = validatePack(pack);
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));
  const packRel = `${PACKS_DIR}/${packFileName(pack.name)}`;
  const conventionRel = `${PACKS_DIR}/${packSafeName(pack.name)}.convention-pads.json`;
  await fs.mkdirp(PACKS_DIR, root);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const before = new Map<string, string | null>();
  for (const rel of [conventionRel, packRel]) {
    if (!(await fs.stat(rel, root)).exists) { before.set(rel, null); continue; }
    const text = new TextDecoder().decode(await fs.readFile(rel, root));
    before.set(rel, text);
    await writeChecked(`${PACKS_DIR}/anciens/${stamp}/${rel.split('/').pop()}`, text, root);
  }
  try {
    await writeChecked(conventionRel, conventionJson, root);
    await writeChecked(packRel, JSON.stringify(pack, null, 2), root);
  } catch (error) {
    for (const [rel, text] of before) {
      if (text === null) await fs.remove(rel, root).catch(() => undefined);
      else await writeChecked(rel, text, root).catch(() => undefined);
    }
    throw new Error(`Kit non enregistré, version précédente conservée : ${error instanceof Error ? error.message : String(error)}`);
  }
  return packRel;
}

/**
 * Attribue une pochette à un pack de données : copie l'image choisie dans
 * `covers/` (via le pont desktop) puis réécrit le champ `cover` du pack.
 */
export async function setPackCover(packRel: string, kitName: string, root: string): Promise<{ ok: boolean; cover?: string; error?: string }> {
  if (!isDesktop()) return { ok: false, error: 'build navigateur : pas de bibliothèque disque' };
  if (!packRel.endsWith('.pack.json')) return { ok: false, error: 'Enregistrez d’abord ce kit dans la bibliothèque.' };
  const fs = desktopFS();
  try {
    const prior = await readPackFile(packRel, root);
    if (prior.reviewOnly) return { ok: false, error: 'Pack en revue : modification de pochette suspendue.' };
    const imported = await fs.importAsset(PACK_COVERS_DIR, coverFileName(kitName, '').replace(/\.$/, ''), root);
    if (!imported.ok || !imported.rel) return { ok: false, error: imported.error ?? 'import annulé' };
    const pack = { ...(await readPackFile(packRel, root)), cover: imported.rel };
    const problems = validatePack(pack, { draft: true });
    if (problems.length) return { ok: false, error: 'pack invalide : ' + problems.join('; ') };
    await writeChecked(packRel, JSON.stringify(pack, null, 2), root);
    return { ok: true, cover: imported.rel };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

const COVER_MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** URL blob de la pochette d'un kit : celle que le kit désigne, sinon celle
 * qui porte son nom. Null si aucune n'existe. */
export async function packCoverUrl(packRel: string, root?: string): Promise<string | null> {
  if (!isDesktop()) return null;
  const fs = desktopFS();
  const kitName = packRel.split('/').pop()!.replace(/\.pack\.json$/, '');
  const chosen = await readPackFile(packRel, root).then((pack) => pack.cover, () => undefined);
  for (const rel of [chosen, ...['jpg', 'png', 'webp'].map((ext) => `${PACK_COVERS_DIR}/${coverFileName(kitName, ext)}`)]) {
    if (!rel || !isValidPackSource(rel)) continue;
    try {
      if (!(await fs.stat(rel, root)).isFile) continue;
      const type = COVER_MIME[rel.split('.').pop()!.toLowerCase()];
      if (type) return URL.createObjectURL(new Blob([await fs.readFile(rel, root)], { type }));
    } catch { /* image illisible : on essaie la suivante */ }
  }
  return null;
}

/**
 * Matérialise un pack **en mémoire**, sans l'envoyer, pour l'écouter dans
 * l'app avant de le pousser sur la machine. Le composite rendu est
 * exactement celui qui serait encodé dans le .aif (mêmes sources, même punch).
 */
export async function previewPackFile(rel: string,expectedRoot?:string): Promise<{
  pack: Op1PackFile;
  composite: AudioBuffer;
  slices: import('./op1Composite').Op1DrumSlice[];
  missing: string[];
}> {
  if (!isDesktop()) throw new Error('build navigateur : pas de bibliothèque disque');
  const pack = await readPackFile(rel,expectedRoot);
  const fs = desktopFS();
  const create=(channels:number,length:number,sampleRate:number)=>audioEngine.getAudioContext().createBuffer(channels,length,sampleRate);
  const verified=pack.pads.some(p=>p.sourceSha256)?createVerifiedPackReader(expectedRoot??'',fs,create):undefined;
  const mat = await materializePack(pack,async(source)=>audioEngine.decodeAudioData(await fs.readFile(source,expectedRoot)),create,verified);
  requireReadyPack(mat);
  return { pack, composite: mat.composite, slices: mat.slices, missing: mat.missing };
}

/**
 * Matérialise un pack et l'envoie sur la machine détectée.
 * Retourne le détail ; lève une erreur si aucune OP-1 n'est connectée.
 */
export async function sendPackFileToMachine(rel: string,expectedRoot?:string): Promise<{
  pack: Op1PackFile;
  aifBytes: number;
  durationSec: number;
  missing: string[];
  sentTo: string | null;
}> {
  const bridge = op1Bridge();
  if (!bridge || !isDesktop()) throw new Error('Envoi machine : réservé au build desktop.');
  const pack=await readPackFile(rel,expectedRoot);
  if(pack.reviewOnly)throw new Error('Pack en revue : transfert OP-1 suspendu.');
  const status = await useOp1Store.getState().refresh();
  if (!status.root) throw new Error('Aucune OP-1 détectée (mode disque : SHIFT+COM → DISK).');

  // Nom de machine en minuscules, comme le système de fichiers de l'OP-1.
  const machinePack = { ...pack, name: pack.name.toLowerCase() };
  const fs = desktopFS();
  const create=(channels:number,length:number,sampleRate:number)=>audioEngine.getAudioContext().createBuffer(channels,length,sampleRate);
  const verified=pack.pads.some(p=>p.sourceSha256)?createVerifiedPackReader(expectedRoot??'',fs,create):undefined;
  const mat=await materializePack(machinePack,async source=>audioEngine.decodeAudioData(await fs.readFile(source,expectedRoot)),create,verified);

  requireReadyPack(mat);
  const aifBytes = new Uint8Array(await mat.aif.arrayBuffer());
  const meta = readOp1PatchMeta(aifBytes.buffer as ArrayBuffer);
  if (!meta.conforms || meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) {
    throw new Error(`pack matérialisé non conforme (${meta.sampleRate} Hz, ${meta.bits} bits, ${meta.durationSec.toFixed(2)} s)`);
  }

  const conventionJson = packConventionTable(machinePack, mat.convention);
  const result = await bridge.sendPack({
      target: 'op-1-original', expectedRoot: status.root,
    fileName: `${machinePack.name}.aif`,
    aif: aifBytes.buffer as ArrayBuffer,
    conventionName: `${machinePack.name}.convention-pads.json`,
    conventionJson,
  });
  if (!result.ok) throw new Error(result.error ?? 'envoi refusé');
  void useOp1Store.getState().refresh();

  return {
    pack,
    aifBytes: aifBytes.byteLength,
    durationSec: meta.durationSec,
    missing: mat.missing,
    sentTo: status.root,
  };
}
