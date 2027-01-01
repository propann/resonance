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
import type { DrumPlaymode } from './op1Composite';
import { CONVENTION_ROLE_LABELS, CONVENTION_ROLES, type KitConvention } from './op1KitPlacement';
import { compressPunch, PUNCH_PRESET, type PunchSettings } from './punchCompressor';
import type { SampleItem } from '../types/sample';
import { drumMarkerToSeconds, OP1_VOLUME_UNITY, playmodeFromMagic, readOp1PatchMeta, reverseFromMagic } from './hardware/op1og';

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
  /** SHA of the exact source file, compatible with the conservation PR. */
  sourceSha256?: string;
  /** Gain de loudness calculé à la création — rejoué tel quel à la matérialisation. */
  gainDb?: number;
  pitch?: number;
  reverse?: boolean;
  playmode?: DrumPlaymode;
  volume?: number;
  sourceStartSec?: number;
  sourceEndSec?: number;
}

export interface Op1PackFile {
  format: typeof OP1_PACK_FORMAT;
  version: number;
  /** Review-only draft, never eligible for hardware send. */
  reviewOnly?: true;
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
      ...(slice.sampleItem?.sourceSha256?{sourceSha256:slice.sampleItem.sourceSha256}:{}),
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

/**
 * Un kit `.aif` ouvert comme un pack : chaque pad est une tranche du fichier
 * lui-même, qui n'est jamais modifié. Sans table de convention, c'est un
 * brouillon : elle est mesurée à l'enregistrement.
 */
export function packFromAiff(rel: string, bytes: ArrayBuffer): Op1PackFile {
  const json = readOp1PatchMeta(bytes).json as Record<string, unknown> | null;
  const list = (key: string) => (Array.isArray(json?.[key]) ? (json[key] as number[]) : []);
  const starts = list('start'), ends = list('end');
  const pads: Op1PackPad[] = [];
  for (let i = 0; i < Math.min(24, starts.length, ends.length); i++) {
    const sourceStartSec = Math.max(0, drumMarkerToSeconds(starts[i]));
    const sourceEndSec = drumMarkerToSeconds(ends[i]);
    if (!(sourceEndSec - sourceStartSec > 0.005)) continue; // touche vide
    const playmode = ({ oneshot: 0, loop: 1, gate: 2 } as const)[playmodeFromMagic(list('playmode')[i])];
    const pitch = list('pitch')[i];
    pads.push({
      pad: i + 1, source: rel, gainDb: 0, sourceStartSec, sourceEndSec, playmode,
      volume: list('volume')[i] ?? OP1_VOLUME_UNITY,
      reverse: reverseFromMagic(list('reverse')[i]),
      ...(pitch >= -24 && pitch <= 24 ? { pitch } : {}),
    });
  }
  if (!pads.length) throw new Error('Ce fichier .aif n’est pas un kit batterie OP-1.');
  return {
    format: OP1_PACK_FORMAT, version: OP1_PACK_VERSION, target: OP1_PACK_TARGET, pads, createdAt: '', loudnessTargetLufs: PACK_TARGET_LUFS_ONE_SHOT,
    name: packSafeName(rel.split('/').pop()!.replace(/\.aiff?$/i, '')),
  } as unknown as Op1PackFile;
}

/** La table des six rôles doit être complète : un pad de 0 à 24 par rôle (E05). */
function conventionProblems(convention: unknown): string[] {
  const c = convention as KitConvention | null | undefined;
  if (!c || typeof c !== 'object' || !c.rows || typeof c.rows !== 'object') return ['convention absente'];
  const problems: string[] = [];
  for (const role of CONVENTION_ROLES) {
    const pad = c.rows[role];
    if (!Number.isInteger(pad) || pad < 0 || pad > 24) problems.push(`convention : pad invalide pour ${role}`);
  }
  if (!c.evidence || typeof c.evidence !== 'object') problems.push('convention : mesures absentes');
  if (!Array.isArray(c.notes)) problems.push('convention : notes absentes');
  return problems;
}

/**
 * Problèmes de structure d'un pack (vide = valide).
 *
 * `draft` : assez pour rouvrir, écouter et réparer un ancien pack dont la table
 * de convention manque. Enregistrer ou envoyer demande le contrôle complet.
 */
export function validatePack(pack: unknown, { draft = false } = {}): string[] {
  const problems: string[] = [];
  const p = pack as Op1PackFile;
  if (!p || typeof p !== 'object') return ['pack illisible'];
  if (p.format !== OP1_PACK_FORMAT) problems.push(`format inconnu : ${String(p.format)}`);
  if (p.version !== 1 && p.version !== OP1_PACK_VERSION) problems.push(`version non supportée : ${String(p.version)}`);
  if (p.target !== OP1_PACK_TARGET) problems.push(`cible inconnue : ${String(p.target)}`);
  if (!p.name || !/^[A-Za-z0-9_-]+$/.test(p.name)) problems.push(`nom de kit invalide : ${String(p.name)}`);
  if (!Array.isArray(p.pads)) return [...problems, 'pads absents'];
  if (p.pads.length > 24) problems.push(`${p.pads.length} pads > 24`);
  if(p.reviewOnly!==undefined && p.reviewOnly!==true)problems.push('état revue invalide');
  if(p.reviewOnly===true && p.pads.length!==24)problems.push('24 pads requis pour une revue sauvegardée');
  const hashes=new Map<string,string>();
  const seen = new Set<number>();
  for (const pad of p.pads) {
    if (!pad || typeof pad !== 'object') { problems.push('pad illisible'); continue; }
    if (!Number.isInteger(pad.pad) || pad.pad < 1 || pad.pad > 24) problems.push(`pad invalide : ${String(pad.pad)}`);
    else if (seen.has(pad.pad)) problems.push(`pad ${pad.pad} en double`);
    else seen.add(pad.pad);
    if (!isValidPackSource(pad.source)) problems.push(`source invalide au pad ${pad.pad} : ${String(pad.source).slice(0, 60)}`);
    if(pad.sourceSha256!==undefined){
      if(typeof pad.sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(pad.sourceSha256))problems.push('sourceSha256 malformé au pad '+pad.pad);
      const old=hashes.get(pad.source);
      if(old && old!==pad.sourceSha256)problems.push('SHA source contradictoires : '+pad.source);
      hashes.set(pad.source,pad.sourceSha256);
    }else if(p.reviewOnly===true)problems.push('SHA source requis au pad '+pad.pad);
    const range = (n: unknown, min: number, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max;
    if (pad.gainDb !== undefined && !range(pad.gainDb, -60, 60)) problems.push(`gain invalide au pad ${pad.pad}`);
    if (pad.pitch !== undefined && !range(pad.pitch, -24, 24)) problems.push(`pitch invalide au pad ${pad.pad}`);
    if (pad.volume !== undefined && !range(pad.volume, 0, 32767)) problems.push(`volume invalide au pad ${pad.pad}`);
    if (pad.reverse !== undefined && typeof pad.reverse !== 'boolean') problems.push(`reverse invalide au pad ${pad.pad}`);
    if (pad.playmode !== undefined && ![0, 1, 2].includes(pad.playmode)) problems.push(`playmode invalide au pad ${pad.pad}`);
    if (pad.sourceStartSec !== undefined && !range(pad.sourceStartSec, 0, Number.MAX_SAFE_INTEGER)) problems.push(`début invalide au pad ${pad.pad}`);
    if (pad.sourceEndSec !== undefined && (!range(pad.sourceEndSec, 0, Number.MAX_SAFE_INTEGER) || pad.sourceEndSec <= (pad.sourceStartSec ?? 0))) problems.push(`fin invalide au pad ${pad.pad}`);
  }
  if (p.cover !== undefined && (typeof p.cover !== 'string' || !isValidPackSource(p.cover) || !/\.(png|jpe?g|webp)$/i.test(p.cover))) {
    problems.push(`pochette invalide : ${String(p.cover).slice(0, 80)}`);
  }
  if (p.punch !== undefined) {
    const punch = p.punch as unknown as Record<string, unknown> | null;
    if (!punch || typeof punch !== 'object' || Object.keys(PUNCH_PRESET).some((k) => typeof punch[k] !== 'number' || !Number.isFinite(punch[k]))) problems.push('réglages punch invalides');
  }
  if (draft) return problems;
  if (typeof p.createdAt !== 'string' || Number.isNaN(Date.parse(p.createdAt))) problems.push('date de création invalide');
  if (typeof p.loudnessTargetLufs !== 'number' || !Number.isFinite(p.loudnessTargetLufs)) problems.push('niveau cible invalide');
  problems.push(...conventionProblems(p.convention));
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
  /** A verified single-read loader hashes the exact bytes used for decoding.
   * For a hash-bearing pad, no ordinary loader or separate hash is accepted. */
  loadVerified?: (source:string,expectedSha:string)=>Promise<{buffer:AudioBuffer;sha256:string}>,
  /** E06 : retrouve un son déplacé par son empreinte ; le chemin trouvé est revérifié. */
  resolveByHash?: (sha256: string) => Promise<string | null>,
  /** Empreinte des octets présents, pour les appelants sans `loadVerified`. Sans
   * aucun vérificateur, un pad avec empreinte part en `missing`, jamais substitué. */
  sha256Of?: (source: string) => Promise<string | null>
): Promise<MaterializedPack> {
  const problems = validatePack(pack, { draft: true });
  if (problems.length) throw new Error('pack invalide : ' + problems.join('; '));

  const slices: Op1DrumSlice[] = new Array(24).fill(undefined);
  const missing: string[] = [];
  const decoded = new Map<string, AudioBuffer | undefined>();
  /** Lit un son. Avec une empreinte attendue, les octets doivent correspondre
   * AVANT d'accepter le son : un fichier remplacé au même chemin est refusé. */
  const read = async (source: string, expected?: string): Promise<AudioBuffer | undefined> => {
    const key = source + '|' + (expected ?? '');
    if (decoded.has(key)) return decoded.get(key);
    let buffer: AudioBuffer | undefined;
    try {
      if (!expected) buffer = await load(source);
      else if (loadVerified) {
        const value = await loadVerified(source, expected);
        if (value.sha256 === expected) buffer = value.buffer;
      } else if (sha256Of && (await sha256Of(source)) === expected) buffer = await load(source);
    } catch { /* illisible ou différent : signalé dans `missing` */ }
    decoded.set(key, buffer);
    return buffer;
  };

  for (const pad of pack.pads) {
    let source = pad.source;
    let buffer = await read(source, pad.sourceSha256);
    if (!buffer && pad.sourceSha256 && resolveByHash) {
      // E06 : le son a pu être déplacé ou renommé — on le retrouve par son empreinte.
      const moved = await resolveByHash(pad.sourceSha256).catch(() => null);
      if (moved) {
        buffer = await read(moved, pad.sourceSha256);
        if (buffer) source = moved;
      }
    }
    if (!buffer) {
      missing.push(pad.source);
      continue;
    }
    // Mono + punch : le son qui part sur la machine est déjà traité, et le
    // traitement est le même dans l'app (aperçu) et dans les outils Node (envoi).
    // Reviewed proposals already use the native composite mono path in the studio.
    // Do not introduce an intermediate float32 downmix when no punch is requested.
    if(!pack.reviewOnly || pack.punch)buffer = toMonoPunched(buffer, createBuffer, pack.punch);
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
          distinct: distinct ?? new Set(pack.pads.map((p) => p.sourceSha256 ?? p.source)).size,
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
