/**
 * Rebuilds the library manifest from what is actually on disk.
 *
 * The manifest is the app's record of the library; if it is lost or truncated,
 * the sounds are still there but the app no longer sees them. Names follow the
 * studio convention (`AZ_<Type>_<Nom>_<Clé>[_<BPM>]`), so most of the metadata
 * can be read straight back from the file name and its folder.
 */
import {
  readRecoverableManifest,
  repairLibraryManifest,
  scanManagedLibrary,
  type LibraryRoot,
  type LibraryScanResult,
} from './localLibrary';
import type { SampleType } from '../types/sample';

const KNOWN_TYPES: SampleType[] = [
  'kick',
  'snare',
  'hihat',
  'clap',
  'cymbal',
  'percussion',
  'bass',
  '808',
  'lead',
  'pad',
  'vocal',
  'fx',
  'loop',
  'multi-sound',
  'other',
];

/** Folder → type, for files whose name says nothing useful. */
const TYPE_BY_FOLDER: Array<[RegExp, SampleType]> = [
  [/01_DRUMS\/01_KICKS/, 'kick'],
  [/01_DRUMS\/02_SNARES/, 'snare'],
  [/01_DRUMS\/03_HATS/, 'hihat'],
  [/01_DRUMS\/04_CLAPS/, 'clap'],
  [/01_DRUMS\/05_CYMBALS/, 'cymbal'],
  [/01_DRUMS\/06_PERCS/, 'percussion'],
  [/01_DRUMS/, 'percussion'],
  [/02_BASS_808/, '808'],
  [/03_MELODIC/, 'lead'],
  [/04_VOCALS/, 'vocal'],
  [/05_FX_TEXTURES/, 'fx'],
  [/06_KITS_MULTI/, 'multi-sound'],
  [/07_A_VERIFIER/, 'other'],
  [/02_LOOPS/, 'loop'],
];

const KEY_PATTERN = /^[A-G](#|b)?(m|maj|min)?$/;

/** One manifest entry read back from a file's path and name. */
export function entryFromPath(relPath: string): Record<string, unknown> {
  const cut = relPath.lastIndexOf('/');
  const folder = relPath.slice(0, cut);
  const fileName = relPath.slice(cut + 1);
  const stem = fileName.replace(/\.[^/.]+$/, '');
  const parts = stem.split('_');

  const named = parts[1]?.toLowerCase().replace('multi-sound', 'multi-sound');
  const type =
    KNOWN_TYPES.find((known) => known === named) ??
    TYPE_BY_FOLDER.find(([pattern]) => pattern.test(folder))?.[1] ??
    'other';

  const key = parts.find((part) => KEY_PATTERN.test(part) && part.length <= 4);
  const isLoop = folder.startsWith('02_LOOPS') || type === 'loop';
  // Un nombre seul peut être un numéro de prise : il ne vaut tempo que s'il est
  // écrit « 120bpm », ou s'il termine le nom d'une boucle (convention du studio).
  const spelled = stem.match(/(?:^|[^a-z0-9])(\d{2,3}) ?bpm(?![a-z])/i)?.[1];
  const last = parts.at(-1) ?? '';
  const bpm = Number(spelled ?? (isLoop && /^\d{2,3}$/.test(last) ? last : NaN));
  const extension = fileName.split('.').pop()!.toLowerCase();

  return {
    name: stem,
    fileName,
    originalName: fileName,
    path: `/${folder}`,
    type,
    category: folder.startsWith('02_LOOPS') ? 'loop' : 'one-shot',
    key,
    bpm: bpm >= 40 && bpm <= 300 ? bpm : undefined,
    format: /^aiff?$/.test(extension) ? 'op-1-aiff' : extension,
    // Lu dans le nom, jamais mesuré sur le son.
    metadataSource: 'nom de fichier',
    rebuiltFromDisk: true,
  };
}

export interface ManifestRebuild {
  /** Fichiers trouvés dans les dossiers de sons. */
  onDisk: number;
  /** Lignes du catalogue avant. */
  before: number;
  /** Lignes du catalogue après. */
  after: number;
  /** Sons présents sur le disque mais absents du catalogue. */
  added: number;
  /** Lignes dont le fichier n'existe plus. */
  missing: number;
  /** Lignes illisibles, mises de côté dans la sauvegarde. */
  damaged: number;
  /** Dossier de la sauvegarde, une fois la réparation faite. */
  backup?: string | null;
}

const LIBRARY_AREA = /^(01_ONE_SHOTS|02_LOOPS)\//;
const relOf = (entry: Record<string, unknown>) =>
  `${String(entry.path ?? '').replace(/^\/|\/$/g, '')}/${String(entry.fileName ?? entry.name ?? '')}`;

/**
 * Accorde le catalogue avec le disque. Une ligne existante garde son analyse
 * (volume, étiquettes, empreinte) ; une ligne sans fichier s'en va — sauf si
 * son dossier n'a pas pu être lu, car on ne sait alors pas s'il manque.
 */
export function planManifestRebuild(
  existing: Array<Record<string, unknown>>,
  disk: Pick<LibraryScanResult, 'files' | 'unreadable'>
): { entries: Array<Record<string, unknown>>; added: number; missing: number; onDisk: number } {
  const files = new Map(disk.files.filter((rel) => LIBRARY_AREA.test(rel)).map((rel) => [rel.toLowerCase(), rel]));
  const unreadable = disk.unreadable.map((dir) => `${dir.toLowerCase()}/`);
  const known = new Set<string>();
  const entries = existing.filter((entry) => {
    const rel = relOf(entry).toLowerCase();
    if (files.has(rel)) { known.add(rel); return true; }
    return unreadable.some((dir) => rel.startsWith(dir));
  });
  const missing = existing.length - entries.length;
  let added = 0;
  for (const [key, rel] of files) {
    if (known.has(key)) continue;
    entries.push(entryFromPath(rel));
    added++;
  }
  return { entries, added, missing, onDisk: files.size };
}

/** Ce que la reconstruction ferait, sans rien écrire. */
export async function previewManifestRebuild(root: LibraryRoot): Promise<ManifestRebuild> {
  const disk = await scanManagedLibrary(root);
  const { entries, damaged } = await readRecoverableManifest(root);
  const plan = planManifestRebuild(entries, disk);
  return { onDisk: plan.onDisk, before: entries.length, after: plan.entries.length, added: plan.added, missing: plan.missing, damaged };
}

/** Répare le catalogue ; l'ancien est sauvegardé d'abord, même abîmé. */
export async function rebuildManifestFromDisk(root: LibraryRoot): Promise<ManifestRebuild> {
  const disk = await scanManagedLibrary(root);
  let result: ManifestRebuild | undefined;
  const backup = await repairLibraryManifest(root, ({ entries, damaged }) => {
    const plan = planManifestRebuild(entries, disk);
    result = { onDisk: plan.onDisk, before: entries.length, after: plan.entries.length, added: plan.added, missing: plan.missing, damaged };
    return plan.entries;
  });
  return { ...result!, backup };
}
