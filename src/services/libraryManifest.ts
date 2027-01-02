import type { SampleItem } from '../types/sample';
import { folderIdForPath } from './libraryFolders';
import { classifySampleForLibrary } from './proFolderOrganizer';
import { snapshotJournalCheckpoint } from './manifestJournal';

/**
 * Turns manifest entries into sample items the interface can show.
 *
 * Pure and side-effect free so a headless caller (a script, an agent) can
 * read a library's manifest and get the same list the app would show. The
 * caller owns merging the result into whatever store it uses.
 *
 * The disk is the truth: re-guessing the folder from the name would file a
 * "...kick..." found in 06_PERCS under kicks, and the sidebar count would
 * stop matching the list.
 */
export function hydrateManifestEntries(entries: Array<Record<string, unknown>>): SampleItem[] {
  const allowedTypes = new Set([
    'kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion', 'bass', '808',
    'lead', 'pad', 'vocal', 'fx', 'loop', 'multi-sound', 'other',
  ]);
  const allowedCategories = new Set(['one-shot', 'loop', 'multi-sound']);
  const allowedGenres = new Set([
    'Hip-Hop / BoomBap', 'Trap / Drill', 'House / EDM', 'Techno', 'Techno / Industrial',
    'Lo-Fi / Chillhop', 'Synthwave / Retro', 'Drum & Bass', 'Drum & Bass / Jungle',
    'Afrobeat / Dancehall', 'Ambient / Cinematic', 'Pop / R&B', 'Acoustic / Rock',
    'Universal / Multi-Genre',
  ]);

  return entries.map((entry, index) => {
    const type =
      typeof entry.type === 'string' && allowedTypes.has(entry.type)
        ? (entry.type as SampleItem['type'])
        : 'other';
    const category =
      typeof entry.category === 'string' && allowedCategories.has(entry.category)
        ? (entry.category as SampleItem['category'])
        : 'one-shot';
    const path = typeof entry.path === 'string' ? entry.path : '/01_ONE_SHOTS/05_FX_TEXTURES';
    const fileName =
      typeof entry.fileName === 'string'
        ? entry.fileName
        : typeof entry.name === 'string'
          ? entry.name
          : `sample-${index}`;
    return {
      id: `disk-${path}-${fileName}`,
      name: typeof entry.name === 'string' ? entry.name : fileName,
      originalFileName: typeof entry.originalName === 'string' ? entry.originalName : fileName,
      format: entry.format === 'op-1-aiff' ? 'aiff' : 'wav',
      size: 0,
      duration: typeof entry.duration === 'number' ? entry.duration : 0,
      sampleRate: typeof entry.sampleRate === 'number' ? entry.sampleRate : 48000,
      bitDepth: typeof entry.bitDepth === 'number' ? entry.bitDepth : 24,
      channels: 2,
      bpm: typeof entry.bpm === 'number' ? entry.bpm : undefined,
      key: typeof entry.key === 'string' ? entry.key : undefined,
      type,
      category,
      isLoop: category === 'loop',
      genre: allowedGenres.has(entry.genre as string)
        ? (entry.genre as SampleItem['genre'])
        : 'Universal / Multi-Genre',
      tags: Array.isArray(entry.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : [],
      folderId:
        folderIdForPath(path) ??
        classifySampleForLibrary({
          type,
          category,
          isLoop: category === 'loop',
          name: fileName,
          originalFileName: fileName,
        } as SampleItem).folderId,
      folderPath: path,
      favorite: false,
      rating: 0,
      measurementsAvailable: false,
      spectralCentroid: 0,
      dynamicRangeDb: 0,
      peakDb: 0,
      rmsDb: 0,
      lufs: 0,
      loudnessGainDb: 0,
      zeroCrossingRate: 0,
      slices: [],
      blobUrl: '',
      dateAdded: 0,
      diskPath: `${path.replace(/^\//, '')}/${fileName}`,
    };
  });
}

/**
 * N31 : schéma du snapshot/manifeste — à valider AVANT toute mutation.
 * Retourne la liste des problèmes (vide = valide). Un snapshot qui n'est pas
 * un objet, dont `samples` n'est pas un tableau, ou dont une entrée n'a pas
 * de `path`/`fileName` chaînes, est refusé (aucune mutation ne part dessus).
 */
export function validateManifestSnapshot(snapshot: unknown): string[] {
  const problems: string[] = [];
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return ['snapshot: objet attendu'];
  }
  const samples = (snapshot as { samples?: unknown }).samples;
  if (!Array.isArray(samples)) return ['snapshot: samples[] absent ou non tableau'];

  // N41 : schemaVersion 2 adds an optional journalCheckpoint { offset, sha256 };
  // schemaVersion 1 (legacy) has none and replays the whole journal.
  const sv = (snapshot as { schemaVersion?: unknown }).schemaVersion;
  if (sv !== undefined && sv !== 1 && sv !== 2) problems.push('snapshot: schemaVersion 1 ou 2 attendu');
  try { snapshotJournalCheckpoint(snapshot); } catch { problems.push('snapshot: journalCheckpoint invalide'); }
  samples.forEach((entry, i) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      problems.push(`samples[${i}]: objet attendu`);
      return;
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.path !== 'string' || typeof e.fileName !== 'string') {
      problems.push(`samples[${i}]: path et fileName (chaînes) requis`);
    }
  });
  return problems;
}

/** Disk manifest is authoritative for disk entries. Preserve unsaved sounds
 * and user-only favorite/rating/slice edits for surviving paths in the same
 * root, but never keep stale rows after a file was moved or a root changed. */
export function reconcileManifestSamples(previous: SampleItem[], hydrated: SampleItem[], rootChanged: boolean): SampleItem[] {
  const old = rootChanged ? new Map<string, SampleItem>() : new Map(previous.map(s => [s.id, s]));
  const next = new Map(previous.filter(s => !s.diskPath).map(s => [s.id, s]));
  // N30 : identité stable au déplacement — un fichier renommé/déplacé dans la
  // même racine est reconnu à son fileName : on garde rating/notes/slices et
  // on remplace l'ancienne entrée (pas de doublon, pas de perte de métadonnées).
  const oldByFileName = rootChanged ? new Map<string, SampleItem>() : new Map(previous.filter(s => s.diskPath).map(s => [pathFileName(s.diskPath!), s]));
  for (const sample of hydrated) {
    const prior = old.get(sample.id) ?? oldByFileName.get(pathFileName(sample.diskPath ?? ''));
    if (prior && prior.diskPath && prior.diskPath !== sample.diskPath) {
      // déplacement détecté : on fait vivre l'ancienne entrée sous le nouveau
      // chemin (métadonnées conservées), l'ancien chemin fantôme disparaît.
      next.delete(prior.id);
      next.set(sample.id, { ...sample, favorite: prior.favorite, rating: prior.rating, slices: prior.slices });
    } else {
      next.set(sample.id, prior && prior.diskPath === sample.diskPath
        ? { ...sample, favorite: prior.favorite, rating: prior.rating, slices: prior.slices }
        : sample);
    }
  }
  return [...next.values()];
}

function pathFileName(p: string): string {
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
}
