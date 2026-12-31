/**
 * Transfert d'un pack de données vers la machine OP-1.
 *
 * Un pack (`*.pack.json` dans 03_HARDWARE/OP-1_DRUM_PATCHES) ne contient que
 * des références de sons de la bibliothèque. À l'envoi, on le **matérialise** :
 * lecture des sources, composite 12 s, encodage `.aif` — puis copie sur le
 * disque de l'OP-1 (`drum/user` + `conventions/`) via le pont desktop.
 */

import { audioEngine } from './audioEngine';
import { desktopFS, isDesktop } from './desktopBridge';
import { op1Bridge } from './op1Machine';
import { useOp1Store } from '../stores/op1Store';
import {
  materializePack,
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
export async function readPackFile(rel: string): Promise<Op1PackFile> {
  if (!isDesktop()) throw new Error('build navigateur : pas de bibliothèque disque');
  const text = new TextDecoder().decode(await desktopFS().readFile(rel));
  const pack = JSON.parse(text) as Op1PackFile;
  const problems = validatePack(pack);
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));
  return pack;
}

/**
 * Matérialise un pack **en mémoire**, sans l'envoyer, pour l'écouter dans
 * l'app avant de le pousser sur la machine. Le composite rendu est
 * exactement celui qui serait encodé dans le .aif (mêmes sources, même punch).
 */
export async function previewPackFile(rel: string): Promise<{
  pack: Op1PackFile;
  composite: AudioBuffer;
  slices: import('./op1Composite').Op1DrumSlice[];
  missing: string[];
}> {
  if (!isDesktop()) throw new Error('build navigateur : pas de bibliothèque disque');
  const pack = await readPackFile(rel);
  const fs = desktopFS();
  const mat = await materializePack(
    pack,
    async (source) => audioEngine.decodeAudioData(await fs.readFile(source)),
    (channels, length, sampleRate) => audioEngine.getAudioContext().createBuffer(channels, length, sampleRate)
  );
  return { pack, composite: mat.composite, slices: mat.slices, missing: mat.missing };
}

/**
 * Matérialise un pack et l'envoie sur la machine détectée.
 * Retourne le détail ; lève une erreur si aucune OP-1 n'est connectée.
 */
export async function sendPackFileToMachine(rel: string): Promise<{
  pack: Op1PackFile;
  aifBytes: number;
  durationSec: number;
  missing: string[];
  sentTo: string | null;
}> {
  const bridge = op1Bridge();
  if (!bridge || !isDesktop()) throw new Error('Envoi machine : réservé au build desktop.');
  const status = await useOp1Store.getState().refresh();
  if (!status.root) throw new Error('Aucune OP-1 détectée (mode disque : SHIFT+COM → DISK).');

  const pack = await readPackFile(rel);
  // Nom de machine en minuscules, comme le système de fichiers de l'OP-1.
  const machinePack = { ...pack, name: pack.name.toLowerCase() };
  const fs = desktopFS();
  const mat = await materializePack(
    machinePack,
    async (source) => audioEngine.decodeAudioData(await fs.readFile(source)),
    (channels, length, sampleRate) => audioEngine.getAudioContext().createBuffer(channels, length, sampleRate)
  );

  const aifBytes = new Uint8Array(await mat.aif.arrayBuffer());
  const meta = readOp1PatchMeta(aifBytes.buffer as ArrayBuffer);
  if (!meta.conforms || meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) {
    throw new Error(`pack matérialisé non conforme (${meta.sampleRate} Hz, ${meta.bits} bits, ${meta.durationSec.toFixed(2)} s)`);
  }

  const conventionJson = packConventionTable(machinePack, mat.convention);
  const result = await bridge.sendPack({
    fileName: `${machinePack.name}.aif`,
    aif: aifBytes.buffer as ArrayBuffer,
    conventionName: `${machinePack.name}.convention-pads.json`,
    conventionJson,
  });
  if (!result.ok) throw new Error(result.error ?? 'envoi refusé');
  if (result.packs) useOp1Store.setState({ packs: result.packs, status: 'connected', root: status.root });

  return {
    pack,
    aifBytes: aifBytes.byteLength,
    durationSec: meta.durationSec,
    missing: mat.missing,
    sentTo: status.root,
  };
}
