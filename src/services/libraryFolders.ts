/**
 * One reading of the folder tree, shared by everything that asks "where does
 * this sound live?".
 *
 * Three things used to answer that question separately: the sidebar counted a
 * folder by comparing paths, the library filter compared folder ids, and the
 * manifest hydration re-guessed the id from the file name. They disagreed —
 * a badge could read 400 over a list that showed nothing. This module is the
 * single answer, and `DEFAULT_FOLDERS` (the tree actually created on disk) is
 * its only source.
 */
import { DEFAULT_FOLDERS } from '../data/defaultSampleLibrary';
import type { FolderItem } from '../types/sample';

/** `01_ONE_SHOTS/01_DRUMS/` and `/01_ONE_SHOTS/01_DRUMS` are the same folder. */
export function normalizeFolderPath(path: string): string {
  const trimmed = path.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
  return trimmed ? `/${trimmed}` : '/';
}

/** Path of a library folder relative to the working folder, no leading slash. */
export const diskPathForFolder = (folder: FolderItem): string =>
  normalizeFolderPath(folder.path).slice(1);

const FOLDER_LABELS: Record<string, string> = {
  '01_ONE_SHOTS': 'Sons seuls',
  '01_DRUMS': 'Batterie',
  '01_KICKS': 'Kicks',
  '02_SNARES': 'Snares',
  '03_HATS': 'Charleys',
  '04_CLAPS': 'Claps',
  '05_CYMBALS': 'Cymbales',
  '06_PERCS': 'Percussions',
  '02_BASS_808': 'Basses et 808',
  '03_MELODIC': 'Mélodique',
  '04_VOCALS': 'Voix',
  '05_FX_TEXTURES': 'Effets et textures',
  '06_KITS_MULTI': 'Kits multi-sons',
  '07_A_VERIFIER': 'À vérifier',
  '02_LOOPS': 'Boucles',
  '01_DRUM_LOOPS': 'Batterie',
  '02_MELODIC_LOOPS': 'Mélodiques',
  '03_VOCAL_LOOPS': 'Voix',
  '04_TEXTURES': 'Textures',
  '03_HARDWARE': 'Machines',
  'OP-1_SYNTH_PATCHES': 'OP-1 · synthèse',
  'OP-1_DRUM_PATCHES': 'OP-1 · batterie',
};

/** Le nom montré à l'écran. Le dossier sur le disque garde le sien. */
export const folderLabel = (folder: FolderItem): string => FOLDER_LABELS[folder.name] ?? folder.name;

const ID_BY_PATH = new Map(DEFAULT_FOLDERS.map((f) => [normalizeFolderPath(f.path), f.id]));

/**
 * The folder id a file on disk belongs to, from where it actually sits —
 * `/01_ONE_SHOTS/01_DRUMS/01_KICKS` → `f-os-drums-kicks`. Returns undefined
 * for a path outside the managed tree, so the caller can fall back to
 * classifying by name.
 */
export const folderIdForPath = (path: string): string | undefined =>
  ID_BY_PATH.get(normalizeFolderPath(path));

/** Every folder nested under `folderId`, itself included. */
export function folderIdsWithin(folderId: string, folders: FolderItem[] = DEFAULT_FOLDERS): Set<string> {
  const ids = new Set([folderId]);
  // The tree is three levels deep; loop until nothing new is added so the
  // order of `folders` never matters.
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** What a sample has to say about where it lives. */
interface FolderPlacement {
  folderId?: string;
  folderPath?: string;
}

/**
 * Builds the "is this sample in that folder?" test used by both the library
 * filter and the sidebar badge, so the two can never drift apart again.
 * Selecting a parent folder includes everything below it — picking 01_DRUMS
 * shows the kicks, snares and hats it contains.
 *
 * Pass `null` for "no folder selected": every sample matches.
 */
export function folderMatcher(
  folderId: string | null,
  folders: FolderItem[] = DEFAULT_FOLDERS
): (sample: FolderPlacement) => boolean {
  if (!folderId) return () => true;

  const ids = folderIdsWithin(folderId, folders);
  const folder = folders.find((f) => f.id === folderId);
  const base = folder ? normalizeFolderPath(folder.path) : undefined;

  return (sample) => {
    if (!sample.folderPath) return !!sample.folderId && ids.has(sample.folderId);
    if (!base) return false;
    const path = normalizeFolderPath(sample.folderPath);
    // `/02_LOOPS` must not swallow a `/02_LOOPS_ARCHIVE` sitting beside it.
    return path === base || path.startsWith(`${base}/`);
  };
}

/** A single metadata pass, counting each matching physical ancestor (rather
 * than scanning the entire library once for every displayed folder). */
export function libraryFolderCounts(samples: FolderPlacement[], folders: FolderItem[] = DEFAULT_FOLDERS): Map<string, number> {
  const counts = new Map(folders.map(f=>[f.id,0]));
  const idsByPath = new Map<string,string[]>();
  const byId = new Map(folders.map(f=>[f.id,f]));
  for(const f of folders){const path=normalizeFolderPath(f.path);idsByPath.set(path,[...(idsByPath.get(path)??[]),f.id]);}
  for(const s of samples){
    if(s.folderPath){
      let p=normalizeFolderPath(s.folderPath);
      while(p){for(const id of idsByPath.get(p)??[])counts.set(id,(counts.get(id)??0)+1);const next=p.lastIndexOf('/'); if(next<=0)break;p=p.slice(0,next);}
    }else if(s.folderId){
      let f=byId.get(s.folderId);const seen=new Set<string>();while(f&&!seen.has(f.id)){seen.add(f.id);counts.set(f.id,(counts.get(f.id)??0)+1);f=f.parentId?byId.get(f.parentId):undefined;}
    }
  }
  return counts;
}
