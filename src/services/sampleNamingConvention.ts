import { classifySampleForLibrary } from './proFolderOrganizer';
import { SampleItem, SampleType } from '../types/sample';

export type NamingConventionPreset =
  | 'industry_pro' // e.g. DRUM_KICK_F#_140BPM_PunchySub_24b44k
  | 'splice_pro' // e.g. AZ_Kick_PunchySub_F#_140
  | 'teenage_eng' // e.g. 001_KCK_PunchySub
  | 'daw_clean' // e.g. Kick PunchySub F# 140bpm
  | 'minimal_type' // e.g. KICK_PunchySub
  | 'custom';

export interface NamingConventionConfig {
  preset: NamingConventionPreset;
  prefix: string; // e.g. "AZ", "RES", "TE", "STD"
  customPattern: string; // e.g. "{prefix}_{category}_{type}_{name}_{key}_{bpm}bpm_{specs}"
  includeKey: boolean;
  includeBpm: boolean;
  includeCategory: boolean;
  includeSpecs: boolean; // e.g. 24b44k
  includeSlot: boolean;
  casing: 'uppercase' | 'lowercase' | 'titlecase' | 'preserve';
  separator: '_' | '-' | ' ' | '.';
  autoOrganizeFolders: boolean;
}

export const DEFAULT_NAMING_CONFIG: NamingConventionConfig = {
  preset: 'splice_pro', // le modèle de CONVENTION.md §2
  prefix: 'AZ',
  customPattern: '{category}_{type}_{key}_{bpm}_{name}_{specs}',
  includeKey: true,
  includeBpm: true,
  includeCategory: true,
  includeSpecs: true,
  includeSlot: false,
  casing: 'preserve',
  separator: '_',
  autoOrganizeFolders: true,
};

// 3-letter hardware and modular abbreviation codes
export const TYPE_3LETTER_CODES: Record<SampleType, string> = {
  kick: 'KCK',
  '808': '808',
  snare: 'SNR',
  hihat: 'HAT',
  clap: 'CLP',
  cymbal: 'CYM',
  percussion: 'PRC',
  bass: 'BAS',
  lead: 'LED',
  pad: 'PAD',
  vocal: 'VOC',
  fx: 'SFX',
  loop: 'LOP',
  'multi-sound': 'MLT',
  other: 'SMP',
};

export const CATEGORY_LABELS: Record<string, string> = {
  kick: 'DRUM',
  snare: 'DRUM',
  hihat: 'DRUM',
  clap: 'DRUM',
  cymbal: 'DRUM',
  percussion: 'DRUM',
  '808': 'BASS',
  bass: 'BASS',
  lead: 'SYNTH',
  pad: 'SYNTH',
  vocal: 'VOCAL',
  fx: 'FX',
  loop: 'LOOP',
  'multi-sound': 'STEM',
  other: 'MISC',
};

/**
 * Cleans garbage suffixes and messy characters from uploaded filenames
 */
export function cleanRawSampleName(raw: string): string {
  if (!raw) return 'Sample';
  let name = raw.replace(/\.[^/.]+$/, ''); // Remove file extension

  // Remove common artifacts from web rips, exports, or DAW bounces
  name = name
    .replace(/\(converted\)/gi, '')
    .replace(/\(normalized\)/gi, '')
    .replace(/\(rendered\)/gi, '')
    .replace(/_final(_v\d+)?/gi, '')
    .replace(/_v\d+/gi, '')
    .replace(/_master(ed)?/gi, '')
    .replace(/_wav/gi, '')
    .replace(/_mp3/gi, '')
    .replace(/_44k(hz)?/gi, '')
    .replace(/_48k(hz)?/gi, '')
    .replace(/_24b(it)?/gi, '')
    .replace(/_16b(it)?/gi, '')
    .replace(/_stereo/gi, '')
    .replace(/_mono/gi, '')
    .replace(/\[[^\]]*\]/g, '') // remove bracketed text like [FREE] or [Splice]
    .replace(/^[0-9]+[\s_.-]+/, '') // remove leading numbers like "01 - " or "12_"
    .replace(/[^\w\s-]/g, '') // strip special unsafe symbols
    .trim();

  // Condense multiple spaces / underscores
  name = name.replace(/[\s_-]+/g, '_');

  // Convert to PascalCase / Clean Title if all lowercase
  if (name.length > 0 && name === name.toLowerCase()) {
    name = name
      .split('_')
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
      .join('_');
  }

  return name || 'Sample';
}

/** Folders that say nothing about the sound: staging buckets, not packs. */
const NON_DESCRIPTIVE_FOLDERS = new Set([
  '00_reception',
  'a_trier',
  'atrier',
  'divers',
  'misc',
  'new',
  'nouveau',
  'samples',
  'sons',
  'to_sort',
  'tri',
  'wav',
]);

/**
 * A name that carries no information: empty, or nothing but digits and
 * separators (`1-001_01`, `01`, `track_02`…). Those are what turn a library
 * into `AZ_808_01`, `AZ_808_01_2`, `AZ_808_01_3`.
 */
export function isMeaninglessName(name: string): boolean {
  const bare = name.replace(/[\s_.-]+/g, '');
  if (!bare) return true;
  if (/^\d+$/.test(bare)) return true;
  // Nothing left once digits and one generic word are removed.
  return /^(sample|audio|track|sound|untitled|export|recording|bounce)?\d*$/i.test(bare);
}

/**
 * The most descriptive name available for a source file: its own cleaned name
 * when it says something, otherwise the nearest meaningful folder it sits in
 * (a pack or genre folder), otherwise its timbral description. Keeps a numeric
 * suffix around so files from one pack stay distinguishable.
 */
/** SHOUTY_FOLDER -> Shouty_Folder, so a fallback name reads like a name. */
const titleCase = (name: string): string =>
  name
    .split('_')
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1).toLowerCase() : ''))
    .filter(Boolean)
    .join('_');

export function deriveSourceName(
  fileName: string,
  sourcePath?: string,
  hints: { tags?: string[] } = {}
): string {
  const own = cleanRawSampleName(fileName);
  if (!isMeaninglessName(own)) return own;

  const digits = own.replace(/\D+/g, '').slice(-3);
  const folders = (sourcePath ?? '')
    .split('/')
    .slice(0, -1)
    .reverse()
    .filter((folder) => !NON_DESCRIPTIVE_FOLDERS.has(folder.toLowerCase()));
  const folder = folders.map((f) => cleanRawSampleName(f)).find((f) => !isMeaninglessName(f));
  if (folder) return digits ? `${titleCase(folder)}_${digits}` : titleCase(folder);

  const tag = (hints.tags ?? [])
    .map((t) => cleanRawSampleName(t))
    .find((t) => !isMeaninglessName(t));
  if (tag) return digits ? `${titleCase(tag)}_${digits}` : titleCase(tag);

  // Nothing descriptive anywhere: keep the source's full stem rather than the
  // "01" left after cleaning. It says little, but it is unique per file, so
  // the library stops collecting _2 / _3 collisions.
  const stem = fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[^\w]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '');
  return stem || own;
}

/**
 * Standardized audio file specs string (e.g. 24b44k or 16b44k)
 */
export function getSpecsString(sample: Pick<SampleItem, 'bitDepth' | 'sampleRate' | 'channels'>): string {
  const depth = sample.bitDepth || 24;
  const rate = sample.sampleRate ? Math.round(sample.sampleRate / 1000) : 44;
  const ch = sample.channels === 1 ? 'm' : 's';
  return `${depth}b${rate}k${ch}`;
}

/**
 * Formats musical key into clean safe token (e.g. "F# min" -> "F#m", "C maj" -> "Cmaj")
 */
export function formatSafeKey(key?: string): string {
  if (!key) return '';
  return key
    .replace(/\s+min(or)?/i, 'm')
    .replace(/\s+maj(or)?/i, 'maj')
    .replace(/\s+/g, '');
}

/** Sons sans hauteur : une « note » lue dans leur bruit serait fausse. */
export const UNPITCHED_TYPES: ReadonlySet<SampleType> = new Set<SampleType>(['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion']);

/**
 * Generates standardized professional filename for a sample based on the convention
 */
export function generateStandardSampleName(
  sample: SampleItem,
  config: NamingConventionConfig = DEFAULT_NAMING_CONFIG,
  index: number = 1
): string {
  const typeCode = (TYPE_3LETTER_CODES[sample.type] || 'SMP').toUpperCase();
  // « Kick Deep » rangé comme kick s'appelle AZ_Kick_Deep : le type n'est dit qu'une fois.
  const cleanName = cleanRawSampleName(sample.name || sample.originalFileName)
    .replace(new RegExp(`^(?:(?:${sample.type}|${typeCode})[_\\s-]+)+(?=\\S)`, 'i'), '');
  const typeName = sample.type.charAt(0).toUpperCase() + sample.type.slice(1);
  const category = CATEGORY_LABELS[sample.type] || (sample.isLoop ? 'LOOP' : 'DRUM');
  // CONVENTION.md §2 : pas de note pour une frappe, pas de tempo hors boucle.
  const safeKey = UNPITCHED_TYPES.has(sample.type) ? '' : formatSafeKey(sample.key);
  const bpm = sample.isLoop || sample.category === 'loop' ? sample.bpm : undefined;
  const bpmStr = bpm ? `${bpm}BPM` : '';
  const specs = getSpecsString(sample);
  const slotStr = String(sample.ep133Slot || index).padStart(3, '0');
  const prefix = config.prefix.trim();
  const sep = config.separator;

  let result = '';

  switch (config.preset) {
    case 'industry_pro': {
      // DRUM_KICK_F#m_140BPM_PunchySub_24b44ks
      const parts: string[] = [];
      if (config.includeCategory) parts.push(category);
      parts.push(typeName.toUpperCase());
      if (config.includeKey && safeKey) parts.push(safeKey);
      if (config.includeBpm && bpmStr) parts.push(bpmStr);
      parts.push(cleanName);
      if (config.includeSpecs) parts.push(specs);
      result = parts.join(sep);
      break;
    }

    case 'splice_pro': {
      // AZ_Kick_PunchySub_F#m_140
      const parts: string[] = [];
      if (prefix) parts.push(prefix);
      parts.push(typeName);
      parts.push(cleanName);
      if (config.includeKey && safeKey) parts.push(safeKey);
      if (config.includeBpm && bpm) parts.push(String(bpm));
      result = parts.join(sep);
      break;
    }

    case 'teenage_eng': {
      // 001_KCK_PunchySub
      const parts: string[] = [];
      parts.push(slotStr);
      parts.push(typeCode);
      parts.push(cleanName.substring(0, 16));
      result = parts.join(sep);
      break;
    }

    case 'daw_clean': {
      // Kick PunchySub F#m 140bpm
      const parts: string[] = [];
      parts.push(typeName);
      parts.push(cleanName);
      if (config.includeKey && safeKey) parts.push(safeKey);
      if (config.includeBpm && bpm) parts.push(`${bpm}bpm`);
      result = parts.join(' ');
      break;
    }

    case 'minimal_type': {
      // KICK_PunchySub
      result = `${typeCode}${sep}${cleanName}`;
      break;
    }

    case 'custom': {
      let custom = config.customPattern;
      custom = custom.replace(/\{prefix\}/g, prefix);
      custom = custom.replace(/\{category\}/g, category);
      custom = custom.replace(/\{type\}/g, typeName);
      custom = custom.replace(/\{type_code\}/g, typeCode);
      custom = custom.replace(/\{name\}/g, cleanName);
      custom = custom.replace(/\{key\}/g, safeKey);
      custom = custom.replace(/\{bpm\}/g, bpm ? String(bpm) : '');
      custom = custom.replace(/\{specs\}/g, specs);
      custom = custom.replace(/\{slot\}/g, slotStr);
      custom = custom.replace(/\{genre\}/g, sample.genre?.replace(/[^\w]/g, '') || 'Universal');

      // Clean dangling separators caused by empty fields
      result = custom
        .replace(/_{2,}/g, '_')
        .replace(/-{2,}/g, '-')
        .replace(/^[_\s-]+|[_\s-]+$/g, '');
      break;
    }
  }

  // Apply Casing option
  if (config.casing === 'uppercase') {
    result = result.toUpperCase();
  } else if (config.casing === 'lowercase') {
    result = result.toLowerCase();
  }

  return result || `Sample_${index}`;
}

export interface NamingPlanRow {
  sample: SampleItem;
  oldName: string;
  newName: string;
  oldPath: string;
  newPath: string;
  /** Where the copy goes inside the archive: real folder, unique `.wav` name. */
  exportPath: string;
  changed: boolean;
}

/** A name Windows accepts, whatever the source held. */
const fileSafe = (name: string): string =>
  name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '').slice(0, 120) || 'Sample';

/**
 * The names and folders the convention would give, without touching anything.
 * Folders come from `classifySampleForLibrary`, the one the library itself is
 * sorted with, so the preview never shows a tree that does not exist (N59).
 */
export function planBatchNaming(
  samples: SampleItem[],
  config: NamingConventionConfig = DEFAULT_NAMING_CONFIG
): NamingPlanRow[] {
  const taken = new Set<string>();
  return samples.map((sample, idx) => {
    const newName = generateStandardSampleName(sample, config, idx + 1);
    const newPath = config.autoOrganizeFolders ? classifySampleForLibrary(sample).folderPath : sample.folderPath || '/';
    const base = `${newPath.replace(/^\/+|\/+$/g, '') || 'SONS'}/${fileSafe(newName.replace(/\.wav$/i, ''))}`;
    let exportPath = `${base}.wav`;
    for (let n = 2; taken.has(exportPath.toLowerCase()); n++) exportPath = `${base}_${n}.wav`;
    taken.add(exportPath.toLowerCase());
    return {
      sample,
      oldName: sample.name,
      newName,
      oldPath: sample.folderPath || '/',
      newPath,
      exportPath,
      changed: newName !== sample.name || newPath !== (sample.folderPath || '/'),
    };
  });
}
