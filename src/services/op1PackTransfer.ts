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
  packConventionTable,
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
    const entries = await desktopFS().readDir(PACKS_DIR, { stats: false });
    return entries.filter((e) => e.isFile && e.name.endsWith('.pack.json')).map((e) => `${PACKS_DIR}/${e.name}`).sort();
  } catch {
    return [];
  }
}

/** Lit et valide un pack de données. */
export async function readPackFile(rel: string, expectedRoot?: string): Promise<Op1PackFile> {
  if (!isDesktop()) throw new Error('build navigateur : pas de bibliothèque disque');
  const text = new TextDecoder().decode(await desktopFS().readFile(rel, expectedRoot));
  const pack = JSON.parse(text) as Op1PackFile;
  const problems = validatePack(pack);
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));
  return pack;
}

/**
 * Attribue une pochette à un pack de données : copie l'image choisie dans
 * `covers/` (via le pont desktop) puis réécrit le champ `cover` du pack.
 */
export async function setPackCover(packRel: string, kitName: string): Promise<{ ok: boolean; cover?: string; error?: string }> {
  if (!isDesktop()) return { ok: false, error: 'build navigateur : pas de bibliothèque disque' };
  const fs = desktopFS();
  const prior=await readPackFile(packRel);
  if(prior.reviewOnly)return {ok:false,error:'Pack en revue : modification de pochette suspendue.'};
  const imported = await fs.importAsset(PACK_COVERS_DIR, coverFileName(kitName, '').replace(/\.$/, ''));
  if (!imported.ok || !imported.rel) return { ok: false, error: imported.error ?? 'import annulé' };
  const pack = await readPackFile(packRel);
  pack.cover = imported.rel;
  const problems = validatePack(pack);
  if (problems.length) return { ok: false, error: 'pack invalide : ' + problems.join('; ') };
  await fs.writeFile(packRel, new TextEncoder().encode(JSON.stringify(pack, null, 2)));
  return { ok: true, cover: imported.rel };
}

/** URL blob de la pochette d'un kit, si le fichier existe (sinon null). */
export async function packCoverUrl(kitName: string): Promise<string | null> {
  if (!isDesktop()) return null;
  try {
    const fs = desktopFS();
    const rel = `${PACK_COVERS_DIR}/${coverFileName(kitName)}`;
    const st = await fs.stat(rel);
    if (!st.exists || !st.isFile) return null;
    const buf = await fs.readFile(rel);
    return URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' }));
  } catch {
    return null;
  }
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
