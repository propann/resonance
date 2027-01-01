import { describe, expect, it } from 'vitest';
import { hydrateManifestEntries, matchEntriesToDisk, reconcileManifestSamples } from './libraryManifest';
const entry = (name:string, type='kick') => ({ path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName:name, name, type });
describe('réconciliation des fichiers réellement référencés', () => {
  it('retire les anciennes lignes disque après tri/renommage, conserve les favoris et sons en mémoire', () => {
    const [old, moved, saved] = hydrateManifestEntries([entry('retire.wav'),entry('ancien-nom.wav'),entry('favori.wav')]);
    const unsaved={...saved,id:'memory-original',diskPath:undefined};
    const fresh=hydrateManifestEntries([entry('nouveau-nom.wav'),entry('favori.wav','snare')]);
    const result=reconcileManifestSamples([old,moved,{...saved,favorite:true,rating:4},unsaved],fresh,false);
    expect(result.map(s=>s.id)).toEqual(['memory-original',...fresh.map(s=>s.id)]);
    expect(result[2]).toMatchObject({favorite:true,rating:4,type:'snare'});
  });
  it('ne reprend pas les favoris de la racine A sur des homonymes dans B', () => {
    const [same]=hydrateManifestEntries([entry('same.wav')]);
    expect(reconcileManifestSamples([{...same,favorite:true,rating:5}],[same],true)[0]).toMatchObject({favorite:false,rating:0});
  });
});

describe('accord entre l’index et le disque', () => {
  const kicks = '01_ONE_SHOTS/01_DRUMS/01_KICKS';
  it('montre un fichier déplacé à la main, absent de l’index, avec le type de son dossier', () => {
    const result = matchEntriesToDisk([entry('connu.wav')], {
      files: [`${kicks}/CONNU.WAV`, '01_ONE_SHOTS/01_DRUMS/02_SNARES/deplace.wav', '02_LOOPS/01_DRUM_LOOPS/b.wav', '03_HARDWARE/POCKET_OPERATOR/PO-12/x.aif'],
      unreadable: [],
    });
    const samples = hydrateManifestEntries(result);
    expect(samples.map((s) => [s.name, s.type, s.isLoop])).toEqual([
      ['connu.wav', 'kick', false],
      ['deplace', 'snare', false],
      ['b', 'loop', true],
      ['x', 'other', false],
    ]);
    expect(samples[1]).toMatchObject({
      diskPath: '01_ONE_SHOTS/01_DRUMS/02_SNARES/deplace.wav',
      measurementsAvailable: false,
    });
    expect(samples[3].format).toBe('aiff');
  });
  it('masque une ligne sans fichier, mais jamais quand le dossier est illisible', () => {
    const entries = [entry('disparu.wav')];
    expect(matchEntriesToDisk(entries, { files: [], unreadable: [] })).toEqual([]);
    expect(matchEntriesToDisk(entries, { files: [], unreadable: [kicks] })).toEqual(entries);
    expect(matchEntriesToDisk(entries, { files: [], unreadable: ['01_ONE_SHOTS'] })).toEqual(entries);
    expect(entries).toHaveLength(1);
  });
  it('garde le favori d’un son déplacé', () => {
    const [before] = hydrateManifestEntries(matchEntriesToDisk([entry('son.wav')], { files: [`${kicks}/son.wav`], unreadable: [] }));
    const after = hydrateManifestEntries(
      matchEntriesToDisk([entry('son.wav')], { files: ['01_ONE_SHOTS/01_DRUMS/06_PERCS/son.wav'], unreadable: [] })
    );
    const result = reconcileManifestSamples([{ ...before, favorite: true }], after, false);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ favorite: true, folderPath: '/01_ONE_SHOTS/01_DRUMS/06_PERCS' });
  });
});
