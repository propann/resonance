/**
 * Le PACK DE DONNÉES OP-1 — un kit de batterie stocké comme fichier de données,
 * pas comme audio.
 *
 * Un `.aif` de kit fait ~1 Mo de son pour 24 pads ; le pack, lui, ne contient
 * que la décision : quel son de la bibliothèque va sur quel pad, avec quel
 * gain — quelques ko de JSON. Le son n'est fabriqué qu'au moment du transfert :
 * `materializePack` relit les sources, reconstruit le composite 12 s et encode
 * le `.aif` à la volée, prêt à être envoyé sur la machine.
 *
 * Le format est partagé entre l'app (écrit le pack, le matérialise à l'envoi)
 * et les outils Node (`fabrique-pack-batterie.mts` écrit les packs,
 * `--machine` les matérialise et les pousse sur l'OP-1).
 */

import {
  buildOp1Composite,
  encodeOp1AiffPatch,
  kitConventionFromSlices,
  OP1_DEFAULT_CATEGORIES,
  type CreateBuffer,
  type Op1DrumSlice,
} from './op1Composite';
import { CONVENTION_ROLE_LABELS, type KitConvention } from './op1KitPlacement';
import { compressPunch, PUNCH_PRESET, type PunchSettings } from './punchCompressor';
import type { SampleItem } from '../types/sample';
import { OP1_VOLUME_UNITY } from './hardware/op1og';

export const OP1_PACK_FORMAT = 'resonance-op1-pack';
export const OP1_PACK_VERSION = 1;

/** Cible du pack : le format drum de l'OP-1 original (24 pads, composite 12 s). */
export const OP1_PACK_TARGET = 'op-1-drum-24';

/** Cible loudness retenue à la création (CONVENTION.md §8, one-shots). */
export const PACK_TARGET_LUFS_ONE_SHOT = -18.0;

export interface Op1PackPad {
  /** Pad 1..24. */
  pad: number;
  /** Chemin du son relatif à la racine de la bibliothèque, séparateurs `/`. */
  source: string;
  /** Gain de loudness calculé à la création — rejoué tel quel à la matérialisation. */
  gainDb?: number;
}

export interface Op1PackFile {
  format: typeof OP1_PACK_FORMAT;
  version: number;
  /** Nom du kit, ex. `AZ_808_KIT` — le `.aif` matérialisé porte ce nom. */
  name: string;
  target: typeof OP1_PACK_TARGET;
  createdAt: string;
  loudnessTargetLufs: number;
  /** Traitement « punch » appliqué à chaque source mono à la matérialisation (absent = aucun). */
  punch?: PunchSettings;
  /**
   * Pochette du kit (produit) : chemin relatif d'une image dans la bibliothèque,
   * typiquement `03_HARDWARE/OP-1_DRUM_PATCHES/covers/AZ_808_KIT.jpg`.
   * Format vendeur : voir docs/POCHETTES-KITS.md.
   */
  cover?: string;
  pads: Op1PackPad[];
  /** Table de convention mesurée à la création (référence ; la matérialisation remesure). */
  convention: KitConvention;
}

/** Nom de fichier sûr pour un kit. */
export function packSafeName(name: string): string {
  return (name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'KIT');
}

export function packFileName(name: string): string {
  return `${packSafeName(name)}.pack.json`;
}

/** Dossier des pochettes, relatif à la racine bibliothèque. */
export const PACK_COVERS_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES/covers';

/** Nom de fichier de la pochette d'un kit (format vendeur, voir docs/POCHETTES-KITS.md). */
export function coverFileName(name: string, ext = 'jpg'): string {
  return `${packSafeName(name)}.${ext}`;
}

/** Chemin relatif (racine bibliothèque) de la pochette d'un kit. */
export function coverRelPath(name: string, ext = 'jpg'): string {
  return `${PACK_COVERS_DIR}/${coverFileName(name, ext)}`;
}

/**
 * Un chemin source valide dans un pack : relatif, séparateurs `/`, jamais de
 * `..`, jamais de racine absolue, jamais de caractère de contrôle.
 */
export function isValidPackSource(source: string): boolean {
  if (!source || source.length > 512) return false;
  if (source.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(source)) return false;
  if (source.includes('\\') || source.includes('..')) return false;
  if ([...source].some((ch) => ch.charCodeAt(0) < 0x20)) return false;
  return true;
}

/** Construit le pack de données d'un kit déjà placé (24 slices). */
export function packFromSlices(
  name: string,
  slices: Op1DrumSlice[],
  convention: KitConvention,
  punch: PunchSettings = PUNCH_PRESET,
  createdAt: string = new Date().toISOString()
): Op1PackFile {
  const pads: Op1PackPad[] = [];
  for (let i = 0; i < slices.length && i < 24; i++) {
    const slice = slices[i];
    const source = slice.sampleItem?.diskPath?.replace(/\\/g, '/').replace(/^\//, '');
    if (!source || !isValidPackSource(source)) continue;
    pads.push({
      pad: i + 1,
      source,
      gainDb: slice.sampleItem?.loudnessGainDb,
    });
  }
  return {
    format: OP1_PACK_FORMAT,
    version: OP1_PACK_VERSION,
    name: packSafeName(name),
    target: OP1_PACK_TARGET,
    createdAt,
    loudnessTargetLufs: PACK_TARGET_LUFS_ONE_SHOT,
    punch,
    pads,
    convention,
  };
}

/** Problèmes de structure d'un pack (vide = valide). */
export function validatePack(pack: unknown): string[] {
  const problems: string[] = [];
  const p = pack as Op1PackFile;
  if (!p || typeof p !== 'object') return ['pack illisible'];
  if (p.format !== OP1_PACK_FORMAT) problems.push(`format inconnu : ${String(p.format)}`);
  if (p.version !== OP1_PACK_VERSION) problems.push(`version non supportée : ${String(p.version)}`);
  if (p.target !== OP1_PACK_TARGET) problems.push(`cible inconnue : ${String(p.target)}`);
  if (!p.name || !/^[A-Za-z0-9_-]+$/.test(p.name)) problems.push(`nom de kit invalide : ${String(p.name)}`);
  if (!Array.isArray(p.pads)) return [...problems, 'pads absents'];
  if (p.pads.length > 24) problems.push(`${p.pads.length} pads > 24`);
  const seen = new Set<number>();
  for (const pad of p.pads) {
    if (!Number.isInteger(pad.pad) || pad.pad < 1 || pad.pad > 24) problems.push(`pad invalide : ${String(pad.pad)}`);
    else if (seen.has(pad.pad)) problems.push(`pad ${pad.pad} en double`);
    else seen.add(pad.pad);
    if (!isValidPackSource(pad.source)) problems.push(`source invalide au pad ${pad.pad} : ${String(pad.source).slice(0, 60)}`);
  }
  if (p.cover !== undefined && (typeof p.cover !== 'string' || !isValidPackSource(p.cover) || !/\.(png|jpe?g|webp)$/i.test(p.cover))) {
    problems.push(`pochette invalide : ${String(p.cover).slice(0, 80)}`);
  }
  return problems;
}

/**
 * Réduit un buffer en mono (moyenne des canaux) et applique le compresseur punch
 * si demandé. Retourne toujours un buffer mono neuf.
 */
export function toMonoPunched(
  buffer: AudioBuffer,
  createBuffer: CreateBuffer,
  punch?: PunchSettings
): AudioBuffer {
  const ch0 = buffer.getChannelData(0);
  const mono = new Float32Array(ch0.length);
  if (buffer.numberOfChannels > 1) {
    const ch1 = buffer.getChannelData(1);
    for (let i = 0; i < mono.length; i++) mono[i] = (ch0[i] + ch1[i]) * 0.5;
  } else {
    mono.set(ch0);
  }
  const out = punch ? compressPunch(mono, buffer.sampleRate, punch) : mono;
  const buf = createBuffer(1, out.length, buffer.sampleRate);
  buf.getChannelData(0).set(out);
  return buf;
}

export interface MaterializedPack {
  aif: Blob;
  convention: KitConvention;
  slices: Op1DrumSlice[];
  composite: AudioBuffer;
  /** Sources introuvables/illisibles — le pad correspondant reste vide. */
  missing: string[];
}

/**
 * Matérialise un pack : relit chaque source, reconstruit le composite 12 s et
 * encode le `.aif`. C'est l'opération faite au transfert vers la machine.
 *
 * @param load  lit un son de la bibliothèque et le décode (Web Audio dans l'app, WAV Node dans les outils)
 * @param createBuffer factory de buffer pour le composite (idem)
 */
export async function materializePack(
  pack: Op1PackFile,
  load: (source: string) => Promise<AudioBuffer>,
  createBuffer: CreateBuffer
): Promise<MaterializedPack> {
  const problems = validatePack(pack);
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));

  const slices: Op1DrumSlice[] = new Array(24).fill(undefined);
  const missing: string[] = [];
  for (const pad of pack.pads) {
    let buffer: AudioBuffer | undefined;
    try {
      buffer = await load(pad.source);
    } catch {
      buffer = undefined;
    }
    if (!buffer) {
      missing.push(pad.source);
      continue;
    }
    // Mono + punch : le son qui part sur la machine est déjà traité, et le
    // traitement est le même dans l'app (aperçu) et dans les outils Node (envoi).
    buffer = toMonoPunched(buffer, createBuffer, pack.punch);
    const def = OP1_DEFAULT_CATEGORIES[pad.pad - 1];
    slices[pad.pad - 1] = {
      id: `pad-${pad.pad}`,
      name: pad.source.split('/').pop()?.replace(/\.[^.]+$/, '') ?? def.label,
      type: def.suggestedType,
      startSec: 0,
      endSec: 0,
      pitch: 0,
      reverse: false,
      playmode: 0,
      volume: OP1_VOLUME_UNITY,
      audioBuffer: buffer,
      sampleItem: { loudnessGainDb: pad.gainDb } as SampleItem,
      color: undefined,
    };
  }

  const { audioBuffer: composite, calculatedSlices } = buildOp1Composite(slices, {
    useMono: true,
    loudnessMatch: true,
    createBuffer,
  });
  const aif = encodeOp1AiffPatch(composite, calculatedSlices, pack.name);
  const convention = kitConventionFromSlices(composite, calculatedSlices);
  return { aif, convention, slices: calculatedSlices, composite, missing };
}

/** La table de convention à déposer à côté du kit sur la machine. */
export function packConventionTable(pack: Op1PackFile, convention?: KitConvention, distinct?: number) {
  const c = convention ?? pack.convention;
  return JSON.stringify(
    {
      does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
      source:
        'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads du kit matérialisé',
      rows: Object.keys(c.rows),
      labels: CONVENTION_ROLE_LABELS,
      kits: [
        {
          name: pack.name,
          file: `${pack.name}.aif`,
          distinct: distinct ?? pack.pads.length,
          rows: c.rows,
          evidence: c.evidence,
          notes: c.notes,
        },
      ],
    },
    null,
    2
  );
}
