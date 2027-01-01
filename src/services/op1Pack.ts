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
  inspectOp1Kit,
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
export const OP1_PACK_VERSION = 2;

/** Cible du pack : le format drum de l'OP-1 original (24 pads, composite 12 s). */
export const OP1_PACK_TARGET = 'op-1-drum-24';

/** Cible loudness retenue à la création (CONVENTION.md §8, one-shots). */
export const PACK_TARGET_LUFS_ONE_SHOT = -18.0;

export interface Op1PackPad {
  /** Pad 1..24. */
  pad: number;
  /** Chemin du son relatif à la racine de la bibliothèque, séparateurs `/`. */
  source: string;
  /** SHA-256 du fichier source à la création (E06) : repli d'identité si le chemin a bougé. */
  sourceSha256?: string;
  /** Gain de loudness calculé à la création — rejoué tel quel à la matérialisation. */
  gainDb?: number;
  pitch?: number;
  reverse?: boolean;
  playmode?: 0 | 1;
  volume?: number;
  sourceStartSec?: number;
  sourceEndSec?: number;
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
  if (typeof source !== 'string' || !source || source.length > 512) return false;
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
  punch: PunchSettings | null = PUNCH_PRESET,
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
      ...(slice.sampleItem?.sourceSha256 ? { sourceSha256: slice.sampleItem.sourceSha256 } : {}),
      gainDb: slice.sampleItem?.loudnessGainDb,
      ...(slice.pitch !== 0 ? { pitch: slice.pitch } : {}),
      ...(slice.reverse ? { reverse: true } : {}),
      ...(slice.playmode !== 0 ? { playmode: slice.playmode } : {}),
      ...(slice.volume !== OP1_VOLUME_UNITY ? { volume: slice.volume } : {}),
      ...(slice.sourceStartSec !== undefined ? { sourceStartSec: slice.sourceStartSec } : {}),
      ...(slice.sourceEndSec !== undefined ? { sourceEndSec: slice.sourceEndSec } : {}),
    });
  }
  return {
    format: OP1_PACK_FORMAT,
    version: OP1_PACK_VERSION,
    name: packSafeName(name),
    target: OP1_PACK_TARGET,
    createdAt,
    loudnessTargetLufs: PACK_TARGET_LUFS_ONE_SHOT,
    punch: punch ?? undefined,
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
  if (p.version !== 1 && p.version !== OP1_PACK_VERSION) problems.push(`version non supportée : ${String(p.version)}`);
  if (p.target !== OP1_PACK_TARGET) problems.push(`cible inconnue : ${String(p.target)}`);
  if (!p.name || !/^[A-Za-z0-9_-]+$/.test(p.name)) problems.push(`nom de kit invalide : ${String(p.name)}`);
  if (!Array.isArray(p.pads)) return [...problems, 'pads absents'];
  if (p.pads.length > 24) problems.push(`${p.pads.length} pads > 24`);
  const seen = new Set<number>();
  for (const pad of p.pads) {
    if (!pad || typeof pad !== 'object') { problems.push('pad illisible'); continue; }
    if (!Number.isInteger(pad.pad) || pad.pad < 1 || pad.pad > 24) problems.push(`pad invalide : ${String(pad.pad)}`);
    else if (seen.has(pad.pad)) problems.push(`pad ${pad.pad} en double`);
    else seen.add(pad.pad);
    if (!isValidPackSource(pad.source)) problems.push(`source invalide au pad ${pad.pad} : ${String(pad.source).slice(0, 60)}`);
    // E06 : une empreinte déclarée doit être un vrai SHA-256 — « not-sha »
    // ne doit jamais passer la validation (contre-recette).
    if (pad.sourceSha256 !== undefined && !/^[0-9a-f]{64}$/.test(pad.sourceSha256)) {
      problems.push(`sourceSha256 malformé au pad ${pad.pad} : ${String(pad.sourceSha256).slice(0, 20)}`);
    }
    const range = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
    if (pad.gainDb !== undefined && !range(pad.gainDb, -60, 60)) problems.push(`gain invalide au pad ${pad.pad}`);
    if (pad.pitch !== undefined && !range(pad.pitch, -24, 24)) problems.push(`pitch invalide au pad ${pad.pad}`);
    if (pad.volume !== undefined && !range(pad.volume, 0, 32767)) problems.push(`volume invalide au pad ${pad.pad}`);
    if (pad.reverse !== undefined && typeof pad.reverse !== 'boolean') problems.push(`reverse invalide au pad ${pad.pad}`);
    if (pad.playmode !== undefined && pad.playmode !== 0 && pad.playmode !== 1) problems.push(`playmode invalide au pad ${pad.pad}`);
    if (pad.sourceStartSec !== undefined && !range(pad.sourceStartSec, 0, Number.MAX_SAFE_INTEGER)) problems.push(`début invalide au pad ${pad.pad}`);
    if (pad.sourceEndSec !== undefined && (!range(pad.sourceEndSec, 0, Number.MAX_SAFE_INTEGER) || pad.sourceEndSec <= (pad.sourceStartSec ?? 0))) problems.push(`fin invalide au pad ${pad.pad}`);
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
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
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
  quality: ReturnType<typeof inspectOp1Kit>;
  truncatedPads: number[];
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
  createBuffer: CreateBuffer,
  resolveByHash?: (sha256: string) => Promise<string | null>,
  /**
   * E06 : SHA-256 des octets RÉELLEMENT présents au chemin donné, avant
   * tout décodage. Fourni par l'appelant (renderer, CLI, transfert) : le
   * module reste pur. Quand un pad déclare `sourceSha256` :
   *   - le chemin direct est vérifié à CHAQUE ouverture — un fichier
   *     remplacé à l'ancien chemin est REFUSÉ, jamais décodé ;
   *   - le repli par empreinte est vérifié lui aussi — un chemin de
   *     repli non conforme est refusé ;
   *   - sans vérificateur disponible, l'identité n'est pas prouvée : le
   *     pad part en `missing` avec la raison, il n'est pas substitué.
   */
  sha256Of?: (source: string) => Promise<string | null>
): Promise<MaterializedPack> {
  const problems = validatePack(pack);
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));

  const slices: Op1DrumSlice[] = new Array(24).fill(undefined);
  const missing: string[] = [];
  const decoded = new Map<string, AudioBuffer | undefined>();
  /** Vérifie les octets d'un chemin contre l'empreinte attendue (E06). */
  const identityOk = async (source: string, expected: string): Promise<boolean> => {
    if (!sha256Of) return false; // pas de preuve possible : pas de décodage
    try {
      const actual = await sha256Of(source);
      return actual === expected;
    } catch {
      return false;
    }
  };

  for (const pad of pack.pads) {
    let buffer: AudioBuffer | undefined;
    let source = pad.source;
    let verified = false;
    try {
      if (!decoded.has(source)) decoded.set(source, await load(source));
      buffer = decoded.get(source);
    } catch {
      decoded.set(source, undefined);
      buffer = undefined;
    }
    // E06 : le chemin existe encore ≠ c'est le même son. Les octets sont
    // vérifiés à CHAQUE ouverture, AVANT tout décodage.
    if (buffer && pad.sourceSha256) {
      if (await identityOk(source, pad.sourceSha256)) {
        verified = true;
      } else {
        buffer = undefined; // remplacé à l'ancien chemin : refusé
      }
    } else if (buffer && !pad.sourceSha256) {
      verified = true; // pack sans empreinte déclarée (héritage) : comportement inchangé
    }
    if (!buffer && pad.sourceSha256 && resolveByHash) {
      // E06 : identité immuable — le son a pu bouger (tri, renommage) : on
      // le RETROUVE par son empreinte, et le chemin retrouvé est vérifié
      // lui aussi avant de décoder.
      try {
        const resolved = await resolveByHash(pad.sourceSha256);
        if (resolved) {
          if (await identityOk(resolved, pad.sourceSha256)) {
            source = resolved;
            if (!decoded.has(source)) decoded.set(source, await load(source));
            buffer = decoded.get(source);
            verified = !!buffer;
          } else {
            buffer = undefined; // repli non conforme : refusé, pas substitué
          }
        }
      } catch { /* repli échoué : on signale missing */ }
    }
    if (!buffer) {
      missing.push(pad.source);
      continue;
    }
    void verified;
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
      pitch: pad.pitch ?? 0,
      reverse: pad.reverse ?? false,
      playmode: pad.playmode ?? 0,
      volume: pad.volume ?? OP1_VOLUME_UNITY,
      sourceStartSec: pad.sourceStartSec,
      sourceEndSec: pad.sourceEndSec,
      audioBuffer: buffer,
      sampleItem: { loudnessGainDb: pad.gainDb, diskPath: source, sourceSha256: pad.sourceSha256 } as SampleItem,
      color: undefined,
    };
  }

  const { audioBuffer: composite, exportBuffer, calculatedSlices, truncatedPads } = buildOp1Composite(slices, {
    useMono: true,
    loudnessMatch: true,
    createBuffer,
  });
  const aif = encodeOp1AiffPatch(exportBuffer, calculatedSlices, pack.name);
  const convention = kitConventionFromSlices(composite, calculatedSlices);
  return { aif, convention, slices: calculatedSlices, composite, missing, quality: inspectOp1Kit(composite, calculatedSlices), truncatedPads };
}

/** A draft can be opened even when its sources moved. Never ship it as a
 * finished kit, and never describe 24 silent marker windows as valid audio. */
export function requireReadyPack(mat: MaterializedPack): void {
  if (mat.missing.length || !mat.quality.ready) throw new Error(`Kit incomplet : ${mat.quality.problems.join('; ') || mat.missing.join(', ')}`);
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
