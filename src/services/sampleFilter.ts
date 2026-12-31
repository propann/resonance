import type { FilterState, FolderItem, SampleItem } from '../types/sample';
import { folderMatcher } from './libraryFolders';
import { sampleMatchesQuery } from './sampleSearchIndex';

/** Extracts the root note ("C", "F#"...) from a key string like "F# min". */
export const rootNoteOf = (key?: string): string | null => {
  if (!key) return null;
  const match = key.trim().match(/^([A-G])([#b]?)/);
  return match ? match[1] + match[2] : null;
};

/**
 * The library view in one pure function: which samples the current filters
 * keep, in which order. Same inputs, same list — so a headless caller can
 * reproduce exactly what the table shows.
 */
export function filterAndSortSamples(
  samples: SampleItem[],
  folders: FolderItem[],
  filterState: FilterState,
  query: string
): SampleItem[] {
  const q = query.trim().toLowerCase();
  // Same test the sidebar counts with: a parent folder shows what is filed
  // below it, so picking 01_DRUMS lists the kicks, snares and hats.
  const inSelectedFolder = folderMatcher(filterState.selectedFolderId, folders);

  return samples
    .filter((s) => {
      // Search query, against a per-sample text built once
      if (q && !sampleMatchesQuery(s, q)) return false;

      // Folder
      if (!inSelectedFolder(s)) return false;

      // Category (One-Shot vs Loop vs Multi-Sound)
      if (filterState.selectedCategory && filterState.selectedCategory !== 'all') {
        if (filterState.selectedCategory === 'one-shot') {
          if (s.isLoop || s.category === 'loop' || s.type === 'loop') return false;
        } else if (filterState.selectedCategory === 'loop') {
          if (!s.isLoop && s.category !== 'loop' && s.type !== 'loop') return false;
        } else if (filterState.selectedCategory === 'multi-sound') {
          if (!s.isMultiSound && s.type !== 'multi-sound') return false;
        }
      }

      // Type
      if (filterState.selectedType !== 'all') {
        if (filterState.selectedType === 'multi-sound') {
          if (!s.isMultiSound && s.type !== 'multi-sound') return false;
        } else if (filterState.selectedType === 'snare') {
          if (s.type !== 'snare' && s.type !== 'clap') return false;
        } else if (filterState.selectedType === 'hihat') {
          if (s.type !== 'hihat' && s.type !== 'cymbal') return false;
        } else if (filterState.selectedType === 'loop') {
          if (!s.isLoop && s.type !== 'loop' && s.category !== 'loop') return false;
        } else if (s.type !== filterState.selectedType) {
          return false;
        }
      }

      // Key — the sidebar buttons carry the root note ("C"); a sample's key
      // is "C min", "F# maj"... so match the root note, not the whole string.
      if (filterState.selectedKey !== 'all' && rootNoteOf(s.key) !== filterState.selectedKey) {
        return false;
      }

      // BPM range (if sample has bpm)
      if (s.bpm && (s.bpm < filterState.minBpm || s.bpm > filterState.maxBpm)) {
        return false;
      }

      // Favorites
      if (filterState.favoritesOnly && !s.favorite) {
        return false;
      }

      return true;
    })
    .sort((a, b) => {
      const dir = filterState.sortDirection === 'asc' ? 1 : -1;
      switch (filterState.sortField) {
        case 'name':
          return a.name.localeCompare(b.name) * dir;
        case 'key':
          return (a.key || '').localeCompare(b.key || '') * dir;
        case 'type':
          return a.type.localeCompare(b.type) * dir;
        case 'dateAdded':
        default:
          return (a.dateAdded - b.dateAdded) * dir;
      }
    });
}
