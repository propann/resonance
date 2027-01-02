import { afterEach, describe, expect, it, vi } from 'vitest';
const SNAPSHOT = '_MANIFEST/resonance-library.json';
const JOURNAL = '_MANIFEST/resonance-library.journal.ndjson';
const row = (name: string) => ({ path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName: name, name });
function fixture() {
  let active = '/fixture/A', clock = 0;
  const roots = new Map<string, Map<string, { bytes: Uint8Array; mtime: number }>>([
    ['/fixture/A', new Map()], ['/fixture/B', new Map()],
  ]);
  const write = (root: string, rel: string, text: string) => roots.get(root)!.set(rel, { bytes: new TextEncoder().encode(text), mtime: ++clock });
  const snapshot = (root: string, samples: unknown[]) => write(root, SNAPSHOT, JSON.stringify({ samples }));
  const entry = (rel: string, expected?: string) => {
    if (expected !== undefined && expected !== active) throw new Error('Dossier changé');
    return roots.get(active)!.get(rel);
  };
  snapshot('/fixture/A', [row('A.wav')]); snapshot('/fixture/B', [row('B.wav')]);
  const fs = {
    stat: vi.fn(async (rel: string, root?: string) => { const p = entry(rel, root); return { exists: !!p, isFile: !!p, isDir: false, size: p?.bytes.length ?? 0, mtimeMs: p?.mtime ?? 0 }; }),
    readFile: vi.fn(async (rel: string, root?: string) => { const p = entry(rel, root); if (!p) throw new Error('ENOENT'); return p.bytes.slice().buffer; }),
    appendFile: vi.fn(async (rel: string, data: Uint8Array, root?: string) => { const existing = entry(rel, root); write(active, rel, (existing ? new TextDecoder().decode(existing.bytes) : '') + new TextDecoder().decode(data)); return true; }),
    mkdirp: vi.fn(async (_rel: string, root?: string) => { if (root !== active) throw new Error('Dossier changé'); return true; }),
    writeFileAtomic: vi.fn(async (rel: string, data: Uint8Array, root?: string) => { entry(rel, root); write(active, rel, new TextDecoder().decode(data)); return true; }),
    remove: vi.fn(async (rel: string, root?: string) => { entry(rel, root); roots.get(active)!.delete(rel); return true; }),
  };
  (globalThis as { window?: unknown }).window = { resonanceFS: fs };
  return { fs, snapshot, write, switchTo: (root: string) => { active = root; }, contents: (root: string, rel: string) => { const file=roots.get(root)!.get(rel); return file ? new TextDecoder().decode(file.bytes) : ''; } };
}
afterEach(() => { delete (globalThis as {window?:unknown}).window; vi.resetModules(); });
describe('manifeste : isolation, journal et durabilité', () => {
  it('ne mélange pas les racines qui ont les mêmes chemins relatifs et n’écrit que dans la bonne racine', async () => {
    const f=fixture(); const service=await import('./localLibrary');
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav']);
    f.switchTo('/fixture/B');
    expect((await service.readLibraryManifest('/fixture/B')).map(x=>x.name)).toEqual(['B.wav']);
    await service.writeLibraryManifest('/fixture/B',[row('B2.wav')]);
    expect(f.contents('/fixture/A',JOURNAL)).toBe('');
    expect(f.contents('/fixture/B',JOURNAL)).toContain('B2.wav');
    f.switchTo('/fixture/A');
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav']);
    await expect(service.readLibraryManifest('/fixture/B')).rejects.toThrow('Dossier changé');
  });
  it('récupère un changement externe de snapshot sans réutiliser le cache ancien', async () => {
    const f=fixture(); const service=await import('./localLibrary');
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav']);
    f.snapshot('/fixture/A',[row('A-external.wav')]);
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A-external.wav']);
  });
  it('un journal illisible bloque append et compactage, sans réécrire les données existantes', async () => {
    const f=fixture(); f.write('/fixture/A',JOURNAL,'{"name":"x"}\n{incomplete'); const service=await import('./localLibrary');
    await expect(service.readLibraryManifest('/fixture/A')).rejects.toThrow('ligne 2');
    await expect(service.writeLibraryManifest('/fixture/A',[row('A2.wav')])).rejects.toThrow('ligne 2');
    await expect(service.replaceLibraryManifest('/fixture/A',[row('A2.wav')])).rejects.toThrow('ligne 2');
    expect(f.fs.appendFile).not.toHaveBeenCalled(); expect(f.fs.writeFileAtomic).not.toHaveBeenCalled(); expect(f.fs.remove).not.toHaveBeenCalled();
  });
  it('ne publie pas une entrée en mémoire si l’append est refusé', async () => {
    const f=fixture(); const service=await import('./localLibrary'); f.fs.appendFile.mockResolvedValueOnce(false);
    await expect(service.writeLibraryManifest('/fixture/A',[row('A2.wav')])).rejects.toThrow('Journal non écrit');
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav']);
    expect(f.contents('/fixture/A',JOURNAL)).toBe('');
  });
  it('compacte avant de retirer le journal et préserve tout si la publication échoue', async () => {
    const f=fixture(); f.write('/fixture/A',JOURNAL,`${JSON.stringify(row('A2.wav'))}\n`); const service=await import('./localLibrary');
    f.fs.writeFileAtomic.mockResolvedValueOnce(false);
    await expect(service.replaceLibraryManifest('/fixture/A',[row('replacement.wav')])).rejects.toThrow('Écriture');
    expect(f.fs.remove).not.toHaveBeenCalled();
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav','A2.wav']);
    await service.replaceLibraryManifest('/fixture/A',[row('replacement.wav')]);
    expect(f.fs.writeFileAtomic).toHaveBeenLastCalledWith(SNAPSHOT, expect.any(Uint8Array), '/fixture/A');
    expect(f.fs.remove).toHaveBeenCalledWith(JOURNAL,'/fixture/A');
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['replacement.wav']);
  });
  it('refuse une écriture quand la machine de tri détient déjà le verrou', async () => {
    const f=fixture();
    const lock=vi.fn(async () => { throw new Error('Bibliothèque verrouillée'); });
    Object.assign(f.fs,{ lockLibraryMutation: lock, unlockLibraryMutation: vi.fn(async () => true) });
    const service=await import('./localLibrary');
    await expect(service.writeLibraryManifest('/fixture/A',[row('A2.wav')])).rejects.toThrow('verrouillée');
    expect(f.fs.appendFile).not.toHaveBeenCalled();
  });
  it('réutilise le verrou du lot au lieu de réacquérir ou relâcher celui du CLI', async () => {
    const f=fixture(); const lock=vi.fn(async () => 'app-owned-token'), unlock=vi.fn(async () => true);
    Object.assign(f.fs,{ lockLibraryMutation: lock, unlockLibraryMutation: unlock });
    const service=await import('./localLibrary');
    const lease=await service.acquireLibraryMutation('/fixture/A');
    await service.writeLibraryManifest('/fixture/A',[row('A2.wav')],lease);
    expect(lock).toHaveBeenCalledTimes(1); expect(unlock).not.toHaveBeenCalled();
    await service.releaseLibraryMutation(lease);
    expect(unlock).toHaveBeenCalledWith('app-owned-token');
  });
  it('sérialise deux écritures concurrentes en conservant les deux sources', async () => {
    fixture(); const service=await import('./localLibrary');
    await Promise.all([service.writeLibraryManifest('/fixture/A',[row('A2.wav')]), service.writeLibraryManifest('/fixture/A',[row('A3.wav')])]);
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav','A2.wav','A3.wav']);
  });
  it('N41 : compactManifest écrit journalCheckpoint (schemaVersion 2) dans le snapshot', async () => {
    const f=fixture(); f.write('/fixture/A',JOURNAL,`${JSON.stringify(row('A2.wav'))}
`); const service=await import('./localLibrary');
    await service.replaceLibraryManifest('/fixture/A',[row('replacement.wav')]);
    const snap=JSON.parse(f.contents('/fixture/A',SNAPSHOT));
    expect(snap.schemaVersion).toBe(2);
    expect(snap.journalCheckpoint.offset).toBe(new TextEncoder().encode(`${JSON.stringify(row('A2.wav'))}
`).byteLength);
    expect(snap.journalCheckpoint.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('N41 : crash entre snapshot et retrait du journal — le préfixe replié n’est pas rejoué (pas de fantôme)', async () => {
    const f=fixture(); const service=await import('./localLibrary');
    const { computeJournalCheckpoint }=await import('./manifestJournal');
    const folded=`${JSON.stringify(row('ghost.wav'))}
`;
    const cp=await computeJournalCheckpoint(new TextEncoder().encode(folded));
    f.write('/fixture/A',SNAPSHOT,JSON.stringify({ schemaVersion: 2, journalCheckpoint: cp, samples: [row('A.wav')] }));
    // crash : le journal existe encore, avec la ligne repliée + une nouvelle
    f.write('/fixture/A',JOURNAL,folded+`${JSON.stringify(row('A2.wav'))}
`);
    const names=(await service.readLibraryManifest('/fixture/A')).map(x=>x.name);
    expect(names).toContain('A.wav');
    expect(names).toContain('A2.wav');
    expect(names).not.toContain('ghost.wav');
  });
  it('N41 : snapshot legacy (schemaVersion 1, sans checkpoint) rejoue tout le journal', async () => {
    const f=fixture(); const service=await import('./localLibrary');
    f.write('/fixture/A',SNAPSHOT,JSON.stringify({ schemaVersion: 1, samples: [row('A.wav')] }));
    f.write('/fixture/A',JOURNAL,`${JSON.stringify(row('A2.wav'))}
`);
    expect((await service.readLibraryManifest('/fixture/A')).map(x=>x.name)).toEqual(['A.wav','A2.wav']);
  });
  it('N41 : un préfixe de journal qui ne correspond plus au checkpoint est refusé', async () => {
    const f=fixture(); const service=await import('./localLibrary');
    const { computeJournalCheckpoint }=await import('./manifestJournal');
    const cp=await computeJournalCheckpoint(new TextEncoder().encode(`${JSON.stringify(row('a.wav'))}
`));
    f.write('/fixture/A',SNAPSHOT,JSON.stringify({ schemaVersion: 2, journalCheckpoint: cp, samples: [row('A.wav')] }));
    f.write('/fixture/A',JOURNAL,`${JSON.stringify(row('evil.wav'))}
`);
    await expect(service.readLibraryManifest('/fixture/A')).rejects.toThrow('checkpoint');
  });
});
