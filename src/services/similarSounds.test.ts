import { describe, expect, it } from 'vitest';
import { useLibraryStore } from '../stores/libraryStore';
import { parseSimilarIndex, similarPaths } from './similarSounds';

const file = (rows: number[], sons = ['a.wav', 'b.wav', 'c.wav']) =>
  JSON.stringify({ version: 1, voisins: 2, sons, proches: btoa(String.fromCharCode(...new Uint8Array(new Uint32Array(rows).buffer))) });

describe('sons proches', () => {
  it('rend les voisins dans l’ordre', () => {
    const index = parseSimilarIndex(file([2, 1, 0, 2, 0, 1]));
    expect(similarPaths(index, 'a.wav')).toEqual(['c.wav', 'b.wav']);
    expect(similarPaths(index, 'inconnu.wav')).toBeNull();
    // Case vide : pas assez de voisins.
    expect(similarPaths(parseSimilarIndex(file([1, 0xffffffff, 0, 2, 0, 1])), 'a.wav')).toEqual(['b.wav']);
  });
  it('refuse une liste abîmée', () => {
    expect(() => parseSimilarIndex(file([2, 1]))).toThrow(/incomplète/);
    expect(() => parseSimilarIndex('{"version":2}')).toThrow(/illisible/);
  });
  it('changer de dossier ou de recherche quitte la liste des sons proches', () => {
    useLibraryStore.getState().setSimilar({ name: 'Kick', ids: ['1'] });
    useLibraryStore.getState().setFilterState((f) => ({ ...f, searchQuery: 'x' }));
    expect(useLibraryStore.getState().similar).toBeNull();
  });
});
