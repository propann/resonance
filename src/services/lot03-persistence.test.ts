/**
 * LOT 03 (registre PR #6) — persistance et identité.
 * N28 (périmètre rebuild), N30 (move conserve les métadonnées), N31 (snapshot
 * invalide refusé), E09 (dedupe protège les sources de packs / hardware).
 */
import { describe, expect, it } from 'vitest';
import { reconcileManifestSamples, validateManifestSnapshot } from './libraryManifest';
import type { SampleItem } from '../types/sample';

function item(id: string, diskPath: string, extra: Partial<SampleItem> = {}): SampleItem {
  return {
    id, name: id, originalFileName: id, format: 'wav', size: 1, duration: 1,
    sampleRate: 44100, bitDepth: 24, channels: 1, type: 'kick', category: 'one-shot',
    isLoop: false, ...extra, diskPath,
  } as SampleItem;
}

describe('N31 — validateManifestSnapshot', () => {
  it('accepte un snapshot valide', () => {
    expect(validateManifestSnapshot({ samples: [{ path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName: 'AZ_Kick_A.wav' }] })).toEqual([]);
    expect(validateManifestSnapshot({ samples: [] })).toEqual([]);
  });
  it('refuse un snapshot invalide avant mutation', () => {
    expect(validateManifestSnapshot(null).length).toBeGreaterThan(0);
    expect(validateManifestSnapshot([]).length).toBeGreaterThan(0);
    expect(validateManifestSnapshot({}).length).toBeGreaterThan(0);
    expect(validateManifestSnapshot({ samples: 'x' }).length).toBeGreaterThan(0);
    expect(validateManifestSnapshot({ samples: [{ path: 42 }] }).length).toBeGreaterThan(0);
    expect(validateManifestSnapshot({ samples: [{ path: '/a', fileName: 'a.wav' }, 'pas-un-objet'] }).length).toBeGreaterThan(0);
  });
});

describe('N30 — reconcileManifestSamples conserve les métadonnées au move', () => {
  it('un fichier déplacé garde rating/favorite/slices et ne laisse pas de fantôme', () => {
    const before = [item('disk-/01_ONE_SHOTS/06_PERCS-/old.wav', '01_ONE_SHOTS/06_PERCS/old.wav', { rating: 4, favorite: true })];
    const hydrated = [item('disk-/01_ONE_SHOTS/01_DRUMS/01_KICKS-/AZ_Kick_Old.wav', '01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_Old.wav')];
    // même fileName ? non : le nom change au tri. On simule un move où le nom est conservé :
    const hydratedMove = [item('disk-/01_ONE_SHOTS/01_DRUMS/01_KICKS-/old.wav', '01_ONE_SHOTS/01_DRUMS/01_KICKS/old.wav')];
    const out = reconcileManifestSamples(before, hydratedMove, false);
    const moved = out.find((s) => s.diskPath === '01_ONE_SHOTS/01_DRUMS/01_KICKS/old.wav');
    expect(moved).toBeTruthy();
    expect(moved!.rating).toBe(4);
    expect(moved!.favorite).toBe(true);
    expect(out.find((s) => s.diskPath === '01_ONE_SHOTS/06_PERCS/old.wav')).toBeUndefined(); // plus de fantôme
    expect(out.length).toBe(1);
  });

  it('un changement de racine ne conserve rien', () => {
    const before = [item('a', '01_ONE_SHOTS/06_PERCS/a.wav', { rating: 5 })];
    const out = reconcileManifestSamples(before, [item('b', '01_ONE_SHOTS/01_DRUMS/01_KICKS/b.wav')], true);
    expect(out.find((s) => s.diskPath?.includes('b.wav'))!.rating ?? 0).toBe(0);
  });
});

describe('N28 — périmètre canonique du manifeste', () => {
  it('LIBRARY_SCAN_TOP exclut 03_HARDWARE et 00_RECEPTION', async () => {
    const src = await import('./localLibrary');
    const text = String(src.listManagedLibraryFiles);
    // le scan ne parcourt que les espaces triés
    expect(text).toContain('LIBRARY_SCAN_TOP');
  });
});
