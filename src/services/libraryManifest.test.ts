import { describe, expect, it } from 'vitest';
import { hydrateManifestEntries, reconcileManifestSamples } from './libraryManifest';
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
