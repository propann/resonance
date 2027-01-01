/**
 * Transfert des patches synth OP-1 original. Les patches Field (format aeoner,
 * docs/PACKS-OFFICIELS-OP1.md) ne sont que listés et écoutés. Ici : lister la bibliothèque de patches, écouter,
 * enregistrer une fabrication et l'envoyer sur la machine (`synth/`).
 *
 * Le dossier de rangement est 03_HARDWARE/OP-1_SYNTH_PATCHES — les packs de
 * référence (ex. aeoner/) y vivent en sous-dossiers, les fabrications maison
 * à la racine du dossier.
 */

import { readOp1PatchMeta, OP1_MAX_SAMPLER_SEC } from './hardware/op1og';
import { audioEngine } from './audioEngine';
import { desktopFS, isDesktop } from './desktopBridge';
import { op1Bridge } from './op1Machine';
import { useOp1Store } from '../stores/op1Store';
import {
  decodeSynthPatchAudio,
  readOp1SynthPatchInfo,
  type Op1SynthPatchInfo,
} from './op1SynthPatch';

export const SYNTH_PATCHES_DIR = '03_HARDWARE/OP-1_SYNTH_PATCHES';

/** Nom affiché d'un patch : le nom de fichier sans extension. */
export const synthPatchNameOf = (rel: string): string =>
  rel.split('/').pop()!.replace(/\.aif$/i, '');

/**
 * Liste les patches synth de la bibliothèque, un niveau de sous-dossiers
 * inclus (aeoner/ et voisins), triés par nom.
 */
export async function listSynthPatches(): Promise<string[]> {
  if (!isDesktop()) return [];
  const out: string[] = [];
  try {
    const entries = await desktopFS().readDir(SYNTH_PATCHES_DIR, { stats: false });
    for (const e of entries) {
      if (e.isFile && /\.aif$/i.test(e.name)) {
        out.push(`${SYNTH_PATCHES_DIR}/${e.name}`);
      } else if (e.isDir) {
        try {
          const sub = await desktopFS().readDir(`${SYNTH_PATCHES_DIR}/${e.name}`, { stats: false });
          for (const s of sub) {
            if (s.isFile && /\.aif$/i.test(s.name)) {
              out.push(`${SYNTH_PATCHES_DIR}/${e.name}/${s.name}`);
            }
          }
        } catch {
          /* sous-dossier illisible : on passe */
        }
      }
    }
  } catch {
    return [];
  }
  return out.sort((a, b) => synthPatchNameOf(a).localeCompare(synthPatchNameOf(b)));
}

/** Lit l'en-tête d'un patch (JSON APPL « op-1 » + COMM), sans l'audio. */
export async function readSynthPatchInfo(rel: string): Promise<Op1SynthPatchInfo | null> {
  if (!isDesktop()) return null;
  try {
    return readOp1SynthPatchInfo(new Uint8Array(await desktopFS().readFile(rel)));
  } catch {
    return null;
  }
}

/**
 * Écoute un patch de la bibliothèque : décodage complet (sowt) puis lecture
 * via le moteur audio. Retourne l'AudioBuffer pour arrêt éventuel.
 */
export async function playSynthPatch(rel: string): Promise<AudioBuffer | null> {
  if (!isDesktop()) return null;
  const bytes = await desktopFS().readFile(rel);
  const decoded = decodeSynthPatchAudio(new Uint8Array(bytes));
  if (!decoded) return null;
  const ctx = audioEngine.getAudioContext();
  const buffer = ctx.createBuffer(2, decoded.frames, decoded.sampleRate || 44100);
  buffer.copyToChannel(decoded.left, 0);
  buffer.copyToChannel(decoded.right, 1);
  audioEngine.play(buffer, `synth-preview:${rel}`);
  return buffer;
}

/** Enregistre une fabrication dans la bibliothèque (racine du dossier). */
export async function saveSynthPatchToLibrary(
  fileName: string,
  aif: ArrayBuffer,
  root?: string
): Promise<{ ok: boolean; rel?: string; error?: string }> {
  if (!isDesktop()) return { ok: false, error: 'build navigateur : pas de bibliothèque disque' };
  try {
    requireOriginalSampler(aif);
    await desktopFS().mkdirp(SYNTH_PATCHES_DIR, root);
    const rel = `${SYNTH_PATCHES_DIR}/${fileName}`;
    if((await desktopFS().stat(rel, root)).exists)return {ok:false,error:"Nom déjà utilisé : renommez le patch pour conserver l’original."};
    const fs = desktopFS();
    const ok = fs.writeFileExclusive ? await fs.writeFileExclusive(rel, aif, root) : await fs.writeFile(rel, aif, root);
    return ok ? { ok: true, rel } : { ok: false, error: 'écriture refusée' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Only original OP-1 sampler patches may be edited/sent by this studio. */
export function requireOriginalSampler(bytes: ArrayBuffer) {
  const header=readOp1PatchMeta(bytes);
  if(!header.conforms || header.formType!=='AIFF' || header.durationSec<=0 || header.durationSec>OP1_MAX_SAMPLER_SEC || !header.json || header.json.type!=='sampler' || header.json.synth_version!==1 || typeof header.json.base_freq!=='number' || !Number.isFinite(header.json.base_freq) || header.json.base_freq<=0 || ['root','start','end','loop_start','loop_end'].some(k=>k in header.json!)) throw new Error('Patch incompatible OP-1 Original : conservé dans la bibliothèque, aucun envoi ni conversion.');
  const decoded=decodeSynthPatchAudio(new Uint8Array(bytes));if(!decoded||decoded.frames!==header.frames)throw new Error('PCM du patch invalide.');
  return {header,decoded};
}

/** Copie un patch de la bibliothèque sur la machine (synth/). */
export async function sendSynthPatchToMachine(
  rel: string
): Promise<{ ok: boolean; aif?: string; bytes?: number; error?: string }> {
  const bridge = op1Bridge();
  if (!bridge) return { ok: false, error: 'pont machine indisponible (build navigateur)' };
  try {
    const status = await useOp1Store.getState().refresh();
    if (!status.root) throw new Error('Volume OP-1 ambigu ou absent.');
    const aif = await desktopFS().readFile(rel);
    requireOriginalSampler(aif);
    const fileName = synthPatchNameOf(rel) + '.aif';
    const result = await bridge.sendSynthPatch({ target:'op-1-original', expectedRoot:status.root, fileName, aif });
    void useOp1Store.getState().refresh();
    return result;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
