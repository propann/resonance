import type { SampleItem } from '../types/sample';
import { folderIdForPath } from './libraryFolders';
import { classifySampleForLibrary } from './proFolderOrganizer';

const FILE_FORMATS: Array<SampleItem['format']> = ['wav', 'mp3', 'ogg', 'flac', 'aiff', 'webm', 'm4a'];

/** Une découpe enregistrée n'est reprise que si ses bornes tiennent debout. */
function isSavedSlice(slice: SampleItem['slices'][number]): boolean {
  return !!slice && typeof slice.id === 'string' && Number.isFinite(slice.startSec) && Number.isFinite(slice.endSec) &&
    slice.startSec >= 0 && slice.endSec > slice.startSec;
}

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
    const contentHash = typeof entry.contentHash === 'string' ? entry.contentHash : undefined;
    // N27 : ce que le catalogue sait est gardé ; ce qu'il ignore vaut 0 et
    // s'affiche « — », jamais une valeur plausible inventée.
    const known = (key: string, min: number, max: number): number | undefined => {
      const value = entry[key];
      return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
    };
    const peakDb = known('peakDb', -200, 40);
    const rmsDb = known('rmsDb', -200, 40);
    const lufs = known('lufs', -200, 40);
    const spectralCentroid = known('spectralCentroid', 0, 400000);
    const measured = [peakDb, rmsDb, lufs, spectralCentroid].every((value) => value !== undefined);
    const extension = fileName.split('.').pop()!.toLowerCase();
    const slices = Array.isArray(entry.slices) ? (entry.slices as SampleItem['slices']).filter(isSavedSlice) : [];
    return {
      id: `disk-${path}-${fileName}`,
      name: typeof entry.name === 'string' ? entry.name : fileName,
      originalFileName: typeof entry.originalName === 'string' ? entry.originalName : fileName,
      format: entry.format === 'op-1-aiff' || /^aiff?$/.test(extension) ? 'aiff'
        : (FILE_FORMATS.find((format) => format === extension) ?? 'wav'),
      size: 0,
      duration: typeof entry.duration === 'number' ? entry.duration : 0,
      sampleRate: known('sampleRate', 1, 768000) ?? 0,
      bitDepth: known('bitDepth', 1, 64) ?? 0,
      channels: known('channels', 1, 32) ?? 0,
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
      favorite: entry.favorite === true,
      rating: known('rating', 0, 5) ?? 0,
      measurementsAvailable: measured,
      spectralCentroid: spectralCentroid ?? 0,
      dynamicRangeDb: known('dynamicRangeDb', 0, 400) ?? 0,
      peakDb: peakDb ?? 0,
      rmsDb: rmsDb ?? 0,
      lufs: lufs ?? 0,
      loudnessGainDb: known('loudnessGainDb', -200, 200) ?? 0,
      zeroCrossingRate: known('zeroCrossingRate', 0, 1) ?? 0,
      slices,
      isMultiSound: slices.length > 1 || undefined,
      blobUrl: '',
      dateAdded: 0,
      diskPath: `${path.replace(/^\//, '')}/${fileName}`,
      // N30 : l'identité d'un son est SON EMPREINTE, pas son nom —
      // l'hydratation la porte pour que la réconciliation distingue un
      // déplacement (même hash, chemin différent) d'un remplacement
      // (même chemin, hash différent).
      sourceSha256: /^[0-9a-f]{64}$/.test(contentHash ?? '') ? contentHash : undefined,
    };
  });
}

/** Le dossier dit ce qu'est le son ; aucun son n'est ouvert pour le deviner. */
const TYPE_BY_FOLDER: Array<[RegExp, SampleItem['type']]> = [
  [/\/01_KICKS(\/|$)/, 'kick'],
  [/\/02_SNARES(\/|$)/, 'snare'],
  [/\/03_HATS(\/|$)/, 'hihat'],
  [/\/04_CLAPS(\/|$)/, 'clap'],
  [/\/05_CYMBALS(\/|$)/, 'cymbal'],
  [/\/06_PERCS(\/|$)/, 'percussion'],
  [/\/02_BASS_808(\/|$)/, 'bass'],
  [/\/03_MELODIC(\/|$)/, 'lead'],
  [/\/04_VOCALS(\/|$)/, 'vocal'],
  [/\/05_FX_TEXTURES(\/|$)/, 'fx'],
  [/\/06_KITS_MULTI(\/|$)/, 'multi-sound'],
  [/\/07_A_VERIFIER(\/|$)/, 'other'],
  [/^\/02_LOOPS(\/|$)/, 'loop'],
];

/**
 * Accorde l'index avec le disque, pour l'AFFICHAGE seulement : rien n'est écrit.
 *
 * Un fichier déplacé ou ajouté à la main n'est pas dans l'index ; sans cela il
 * resterait invisible dans l'application. À l'inverse, une ligne d'index dont
 * le fichier a disparu n'est plus montrée — sauf si son dossier n'a pas pu être
 * lu, car on ne sait alors pas s'il manque vraiment.
 */
export function matchEntriesToDisk(
  entries: Array<Record<string, unknown>>,
  disk: { files: string[]; unreadable: string[] }
): Array<Record<string, unknown>> {
  // Windows ne distingue pas les majuscules : la comparaison non plus.
  const onDisk = new Set(disk.files.map((file) => file.toLowerCase()));
  const unreadable = disk.unreadable.map((dir) => `${dir.toLowerCase()}/`);
  const indexed = new Set<string>();

  const kept = entries.filter((entry) => {
    const name = typeof entry.fileName === 'string' ? entry.fileName : entry.name;
    if (typeof entry.path !== 'string' || typeof name !== 'string') return true;
    const rel = `${entry.path.replace(/^\/|\/$/g, '')}/${name}`.toLowerCase();
    indexed.add(rel);
    return onDisk.has(rel) || unreadable.some((dir) => rel.startsWith(dir));
  });

  for (const file of disk.files) {
    if (indexed.has(file.toLowerCase())) continue;
    const cut = file.lastIndexOf('/');
    const path = `/${file.slice(0, cut)}`;
    const fileName = file.slice(cut + 1);
    const type = TYPE_BY_FOLDER.find(([folder]) => folder.test(path))?.[1] ?? 'other';
    kept.push({
      path,
      fileName,
      name: fileName.replace(/\.[^.]+$/, ''),
      type,
      category: type === 'loop' || type === 'multi-sound' ? type : 'one-shot',
      ...(/\.aiff?$/i.test(fileName) ? { format: 'op-1-aiff' } : {}),
    });
  }
  return kept;
}

/**
 * N31 : schéma du snapshot/manifeste — validé AVANT toute mutation.
 * Retourne la liste des problèmes (vide = valide). Un snapshot malformé
 * est refusé : aucune mutation ne part dessus.
 *
 * Contrôles (contre-recette N31) :
 *   - `path` : commence par `/`, segments sans `..`, pas de séparateur
 *     Windows, pas de caractère de contrôle ;
 *   - `fileName` : non vide, sans `/`, sans caractère interdit Windows,
 *     pas `.`/`..` ;
 *   - clé `(path, fileName)` unique — un doublon est refusé ;
 *   - `contentHash` présent : 64 hexadécimaux minuscules ;
 *   - `type` présent : dans le vocabulaire connu.
 */
const VALID_PATH = /^\/(?!\.\.)(?:[A-Za-z0-9_ .&'()[\]+,-]+\/?)*$/;
// eslint-disable-next-line no-control-regex -- le but même de N31 est de REFUSER les caractères de contrôle dans les noms de fichiers.
const VALID_FILE_NAME = /^[^/?<>:"|*\x00-\x1f]{1,128}$/;
const IS_SHA256 = /^[0-9a-f]{64}$/;
const KNOWN_TYPES = new Set([
  'kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion', 'bass', '808',
  'lead', 'pad', 'vocal', 'fx', 'loop', 'multi-sound', 'other',
]);

export function validateManifestSnapshot(snapshot: unknown): string[] {
  const problems: string[] = [];
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return ['snapshot: objet attendu'];
  }
  const samples = (snapshot as { samples?: unknown }).samples;
  if (!Array.isArray(samples)) return ['snapshot: samples[] absent ou non tableau'];
  const seenKeys = new Set<string>();
  samples.forEach((entry, i) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      problems.push(`samples[${i}]: objet attendu`);
      return;
    }
    const e = entry as Record<string, unknown>;
    const where = `samples[${i}]`;
    if (typeof e.path !== 'string' || typeof e.fileName !== 'string') {
      problems.push(`${where}: path et fileName (chaînes) requis`);
      return;
    }
    const path = e.path as string;
    const fileName = e.fileName as string;
    if (!path.startsWith('/') || path.includes('\\') || /(^|\/)\.\.?(\/|$)/.test(path)) {
      problems.push(`${where}: chemin non confiné (${path || 'vide'})`);
    }
    if (!path || !VALID_PATH.test(path)) {
      problems.push(`${where}: chemin invalide (${path || 'vide'})`);
    }
    if (!fileName || !VALID_FILE_NAME.test(fileName) || fileName === '.' || fileName === '..') {
      problems.push(`${where}: nom de fichier invalide (${fileName || 'vide'})`);
    }
    const key = `${path}//${fileName}`;
    if (seenKeys.has(key)) problems.push(`${where}: doublon (path, fileName) = (${path}, ${fileName})`);
    else seenKeys.add(key);
    if (e.contentHash !== undefined && (typeof e.contentHash !== 'string' || !IS_SHA256.test(e.contentHash))) {
      problems.push(`${where}: contentHash malformé (64 hexadécimaux attendus)`);
    }
    if (e.type !== undefined && (typeof e.type !== 'string' || !KNOWN_TYPES.has(e.type))) {
      problems.push(`${where}: type inconnu (${String(e.type)})`);
    }
  });
  return problems;
}

/**
 * N30 : réconciliation par IDENTITÉ, pas par nom.
 *
 * Le manifeste disque reste la vérité pour les entrées disque. Les
 * métadonnées utilisateur (favori, note, découpes) suivent le SON, jamais
 * le basename : l'ordre de réconciliation ne doit rien changer.
 *
 * Ordre de décision, pour chaque son hydraté :
 *   1. même (chemin, nom) ET même empreinte (ou aucune connue) →
 *      l'entrée survit, métadonnées conservées ;
 *   2. même (chemin, nom) mais EMPREINTE DIFFÉRENTE → le fichier a été
 *      remplacé par un autre son : les métadonnées ne passent PAS ;
 *   3. empreinte identique UNIQUE et l'ancien chemin a DISPARU du set
 *      hydraté → déplacement/renommage : les métadonnées suivent le son
 *      (si l'ancien chemin survit, c'est un vrai doublon, pas un
 *      déplacement — aucune fusion) ;
 *   4. empreinte identique MULTIPLE (vrais doublons) → ambiguïté : aucune
 *      fusion d'office, les deux lignes vivent (à lever à l'écoute) ;
 *   5. aucune empreinte connue → repli sur le nom de fichier, candidat
 *      UNIQUE et disparu du set hydraté seulement ; ambiguïté = aucune
 *      fusion.
 *
 * `rootChanged` vide l'historique : changer de racine n'est pas un
 * déplacement dans la même bibliothèque.
 */
export function reconcileManifestSamples(previous: SampleItem[], hydrated: SampleItem[], rootChanged: boolean): SampleItem[] {
  if (rootChanged) return [...hydrated];

  const oldOnDisk = previous.filter((s) => s.diskPath);
  const next = new Map(previous.filter((s) => !s.diskPath).map((s) => [s.id, s]));
  const byId = new Map(oldOnDisk.map((s) => [s.id, s]));
  const byHash = new Map<string, SampleItem[]>();
  for (const s of oldOnDisk) {
    if (!s.sourceSha256) continue;
    const list = byHash.get(s.sourceSha256) ?? [];
    list.push(s);
    byHash.set(s.sourceSha256, list);
  }
  const byFileName = new Map<string, SampleItem[]>();
  for (const s of oldOnDisk) {
    const key = pathFileName(s.diskPath!);
    const list = byFileName.get(key) ?? [];
    list.push(s);
    byFileName.set(key, list);
  }
  // Un carry ne prouve un DÉPLACEMENT que si l'ancienne ligne a disparu
  // du set hydraté : sinon c'est un vrai doublon et fusionner serait
  // deviner à la place de l'usager.
  const hydratedIds = new Set(hydrated.map((s) => s.id));

  // Les mesures faites pendant la séance suivent aussi : le catalogue ne les
  // connaît pas toujours, et les perdre ferait clignoter l'affichage.
  const carry = (fresh: SampleItem, prior: SampleItem): SampleItem => ({
    ...fresh,
    ...(!fresh.measurementsAvailable && prior.measurementsAvailable ? {
      measurementsAvailable: true, peakDb: prior.peakDb, rmsDb: prior.rmsDb, lufs: prior.lufs,
      spectralCentroid: prior.spectralCentroid, dynamicRangeDb: prior.dynamicRangeDb,
      zeroCrossingRate: prior.zeroCrossingRate, loudnessGainDb: prior.loudnessGainDb,
    } : {}),
    duration: fresh.duration || prior.duration,
    sampleRate: fresh.sampleRate || prior.sampleRate,
    channels: fresh.channels || prior.channels,
    bitDepth: fresh.bitDepth || prior.bitDepth,
    favorite: prior.favorite,
    rating: prior.rating,
    slices: prior.slices,
  });

  for (const sample of hydrated) {
    const samePath = byId.get(sample.id);
    if (samePath) {
      // (1) et (2) : le chemin survit — l'empreinte décide si c'est le même son.
      const sameBytes =
        !samePath.sourceSha256 || !sample.sourceSha256 || samePath.sourceSha256 === sample.sourceSha256;
      next.set(sample.id, sameBytes ? carry(sample, samePath) : sample);
      continue;
    }
    if (sample.sourceSha256) {
      const candidates = byHash.get(sample.sourceSha256);
      if (candidates && candidates.length === 1 && !hydratedIds.has(candidates[0].id)) {
        // (3) : déplacement certifié par l'empreinte — le son garde son identité.
        next.set(sample.id, carry(sample, candidates[0]));
        continue;
      }
      if (candidates && candidates.length > 1) {
        // (4) : vrais doublons — on ne choisit pas à leur place.
        next.set(sample.id, sample);
        continue;
      }
    }
    // (5) : repli par nom, candidat unique seulement.
    const namesakes = byFileName.get(pathFileName(sample.diskPath ?? '')) ?? [];
    if (
      namesakes.length === 1 &&
      !hydratedIds.has(namesakes[0].id) &&
      (!sample.sourceSha256 || !namesakes[0].sourceSha256)
    ) {
      next.set(sample.id, carry(sample, namesakes[0]));
      continue;
    }
    next.set(sample.id, sample);
  }
  return [...next.values()];
}

function pathFileName(p: string): string {
  const i = p.lastIndexOf('/');
  return i >= 0 ? p.slice(i + 1) : p;
}
