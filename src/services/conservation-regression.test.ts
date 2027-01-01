/**
 * Régression conservation — les contre-exemples de la contre-recette
 * (docs/CONTRE-RECETTE-VIBE-LOTS03-04-2027-01-01.md), inversés en tests
 * NORMATIFS : chaque défaut observé (N30/N31/E06/E09/N43) devient une
 * garantie. Le harnais tools/audit-vibe-lots03-04.mts caractérisait les
 * défauts ; ces tests verrouillent les correctifs.
 *
 * Fixtures 100 % synthétiques (octets arbitraires, sinus déterministe),
 * pont disque simulé, répertoires temporaires — jamais la bibliothèque
 * réelle, jamais de son musical, jamais l'OP-1.
 */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { encodeWav24 } from '../../tools/wav-node.mts';

import {
  hydrateManifestEntries,
  reconcileManifestSamples,
  validateManifestSnapshot,
} from './libraryManifest';
import { materializePack, validatePack } from './op1Pack';
import { removeDuplicateGroups } from './libraryDedupe';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

// ---------------------------------------------------------------- N30 ----
describe('N30 — l\'identité d\'un son est son empreinte, pas son nom', () => {
  const a = { path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName: 'same.wav', contentHash: HASH_A };
  const b = { path: '/01_ONE_SHOTS/01_DRUMS/02_SNARES', fileName: 'same.wav', contentHash: HASH_B };
  const moved = { ...a, path: '/01_ONE_SHOTS/01_DRUMS/06_PERCS' };

  it('un son déplacé récupère SES métadonnées (note 5), pas celles de son homonyme', () => {
    const old = hydrateManifestEntries([a, b]);
    old[0].rating = 5;
    old[0].favorite = true;
    old[1].rating = 1;
    const forward = reconcileManifestSamples(old, hydrateManifestEntries([moved, b]), false);
    const movedRow = forward.find((x) => x.folderPath === moved.path);
    expect(movedRow?.rating).toBe(5);
    expect(movedRow?.favorite).toBe(true);
    // l'homonyme garde SA note
    expect(forward.find((x) => x.folderPath === b.path)?.rating).toBe(1);
  });

  it('l\'ordre de réconciliation ne change rien : 2 lignes, métadonnées justes', () => {
    const old = hydrateManifestEntries([a, b]);
    old[0].rating = 5;
    old[1].rating = 1;
    const reverse = reconcileManifestSamples(old, hydrateManifestEntries([b, moved]), false);
    expect(reverse).toHaveLength(2);
    expect(reverse.find((x) => x.folderPath === moved.path)?.rating).toBe(5);
    expect(reverse.find((x) => x.folderPath === b.path)?.rating).toBe(1);
  });

  it('l\'hydratation porte l\'empreinte (contentHash → sourceSha256)', () => {
    const rows = hydrateManifestEntries([a]);
    expect(rows[0].sourceSha256).toBe(HASH_A);
  });

  it('même chemin, octets remplacés : les métadonnées ne passent PAS au nouveau son', () => {
    const old = hydrateManifestEntries([a]);
    old[0].rating = 5;
    const replaced = [{ ...a, contentHash: HASH_B }];
    const out = reconcileManifestSamples(old, hydrateManifestEntries(replaced), false);
    expect(out).toHaveLength(1);
    expect(out[0].rating).toBe(0); // un autre son : repart de zéro
  });

  it('vrais doublons (même hash, deux chemins) : aucune fusion au hasard, les deux vivent', () => {
    const d1 = { path: '/01_ONE_SHOTS/A', fileName: 'x.wav', contentHash: HASH_A };
    const d2 = { path: '/01_ONE_SHOTS/B', fileName: 'y.wav', contentHash: HASH_A };
    const old = hydrateManifestEntries([d1]);
    old[0].rating = 5;
    const out = reconcileManifestSamples(old, hydrateManifestEntries([d1, d2]), false);
    expect(out).toHaveLength(2);
    // le nouveau doublon ne prend pas la note de l'ancien (ambiguïté)
    expect(out.find((x) => x.diskPath.endsWith('y.wav'))?.rating).toBe(0);
  });

  it('renommage réel (mêmes octets, autre nom) : le son garde son identité', () => {
    const old = hydrateManifestEntries([a]);
    old[0].rating = 4;
    old[0].favorite = true;
    const renamed = [{ ...a, fileName: 'renamed.wav' }];
    const out = reconcileManifestSamples(old, hydrateManifestEntries(renamed), false);
    expect(out).toHaveLength(1);
    expect(out[0].rating).toBe(4);
    expect(out[0].favorite).toBe(true);
  });
});

// ---------------------------------------------------------------- N31 ----
describe('N31 — le snapshot est validé intégralement avant toute mutation', () => {
  it('les quatre entrées piégées de la contre-recette sont toutes refusées', () => {
    const invalid = {
      samples: [
        { path: '/../../outside', fileName: '../outside.wav' },
        { path: '', fileName: '' },
        { path: '/a', fileName: 'a.wav' },
        { path: '/a', fileName: 'a.wav' },
      ],
    };
    const errors = validateManifestSnapshot(invalid);
    expect(errors.length).toBeGreaterThanOrEqual(4);
    expect(errors.some((e) => e.includes('non confiné'))).toBe(true);
    expect(errors.some((e) => e.includes('chemin invalide') || e.includes('vide'))).toBe(true);
    expect(errors.some((e) => e.includes('nom de fichier invalide'))).toBe(true);
    expect(errors.some((e) => e.includes('doublon'))).toBe(true);
  });

  it('un snapshot sain passe, hash malformé et type inconnu refusés', () => {
    expect(validateManifestSnapshot({ samples: [{ path: '/01_ONE_SHOTS/A', fileName: 'ok.wav' }] })).toHaveLength(0);
    const bad = validateManifestSnapshot({
      samples: [
        { path: '/01_ONE_SHOTS/A', fileName: 'ok.wav', contentHash: 'not-sha' },
        { path: '/01_ONE_SHOTS/A', fileName: 'ok2.wav', type: 'martien' },
      ],
    });
    expect(bad).toHaveLength(2);
  });
});

// ---------------------------------------------------------------- E06 ----
describe('E06 — les octets sont vérifiés à chaque ouverture, jamais substitués', () => {
  const buf = (ch: number, n: number, sr: number): AudioBuffer => {
    const pcm = Array.from({ length: ch }, () => new Float32Array(n));
    return { numberOfChannels: ch, length: n, sampleRate: sr, duration: n / sr, getChannelData: (c: number) => pcm[c] } as unknown as AudioBuffer;
  };
  const pcm = buf(1, 4410, 44100);
  pcm.getChannelData(0)[20] = 0.4;
  const pack = {
    format: 'resonance-op1-pack',
    version: 1,
    name: 'AZ_AUDIT_KIT',
    target: 'op-1-drum-24',
    createdAt: '2027-01-01T00:00:00Z',
    loudnessTargetLufs: -18,
    pads: [{ pad: 1, source: 'drums/source.wav', sourceSha256: HASH_A }],
    convention: { rows: { kick: 1, snare: 4, chat: 8, ohat: 10, clap: 6, tom: 12 }, evidence: {}, notes: [] },
  } as Parameters<typeof materializePack>[0];

  it('un fichier REMPLACÉ à l\'ancien chemin est refusé : pad missing, jamais décodé', async () => {
    let resolverCalls = 0;
    const mat = await materializePack(
      pack,
      async () => pcm, // le contenu a changé sous l'ancien chemin
      buf,
      undefined,
      async () => {
        resolverCalls++;
        return 'drums/expected.wav';
      },
      async () => 'cccc' // SHA des octets présents ≠ attendu
    );
    expect(mat.missing).toContain('drums/source.wav');
    // Le résolveur a bien été appelé : la substitution silencieuse est morte.
    expect(resolverCalls).toBe(1);
  });

  it('un chemin de repli non conforme est refusé lui aussi', async () => {
    const mat = await materializePack(
      pack,
      async (p) => {
        if (p === pack.pads[0].source) throw new Error('missing');
        return pcm;
      },
      buf,
      undefined,
      async () => 'drums/unverified.wav',
      async () => null // octets introuvables → non vérifiables
    );
    expect(mat.missing.length).toBe(1);
    expect(mat.slices[0]?.sampleItem).toBeUndefined(); // rien n'a été décodé (le pad 0 est un placeholder vide)
  });

  it('un son déplacé est RETROUVÉ par son empreinte vérifiée', async () => {
    const mat = await materializePack(
      pack,
      async (p) => {
        if (p === 'drums/expected.wav') return pcm;
        throw new Error('missing');
      },
      buf,
      undefined,
      async () => 'drums/expected.wav',
      async (source) => (source === 'drums/expected.wav' ? HASH_A : null)
    );
    expect(mat.missing).toHaveLength(0);
    expect(mat.slices[0]?.sampleItem?.diskPath).toBe('drums/expected.wav');
  });

  it('validatePack refuse une empreinte malformée (« not-sha »)', () => {
    const problems = validatePack({
      ...pack,
      pads: [{ ...pack.pads[0], sourceSha256: 'not-sha' }],
    } as Parameters<typeof validatePack>[0]);
    expect(problems.some((p) => p.includes('sourceSha256 malformé'))).toBe(true);
  });
});

// ---------------------------------------------------------------- E09 ----
/** Pont disque simulé : le même contrat que window.resonanceFS. */
function fakeBridge(files: Map<string, Uint8Array>) {
  const removed: string[] = [];
  const bridge = {
    stat: async (rel: string) => ({ exists: files.has(rel), size: files.get(rel)?.length ?? 0, mtimeMs: 0, isFile: files.has(rel), isDir: false }),
    readDir: async (rel: string) => {
      // Le pont simulé liste UNIQUEMENT ce qui existe réellement : un pack
      // fantôme rendrait l'inventaire fail-closed pour de mauvaises raisons.
      const packRel = '03_HARDWARE/OP-1_DRUM_PATCHES/legacy.pack.json';
      return rel === '03_HARDWARE/OP-1_DRUM_PATCHES' && files.has(packRel)
        ? [{ name: 'legacy.pack.json', isFile: true }]
        : [];
    },
    readFile: async (rel: string) => {
      const f = files.get(rel);
      if (!f) throw new Error('missing');
      return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
    },
    remove: async (rel: string) => {
      removed.push(rel);
      return files.delete(rel);
    },
  };
  return { bridge, removed };
}

describe('E09 — le dédoublonnage revérifie sous verrou, le doute conserve', () => {
  const KEEP = '01_ONE_SHOTS/keep.wav';
  const CHANGED = '01_ONE_SHOTS/changed.wav';
  const file = (relPath: string) => ({ relPath, name: relPath.split('/').pop()!, size: 1, mtimeMs: 0 });

  it('un doublon dont les octets ont changé est CONSERVÉ (jamais supprimé sur foi du scan)', async () => {
    const files = new Map([[KEEP, new Uint8Array([5])], [CHANGED, new Uint8Array([9])]]);
    const { bridge, removed } = fakeBridge(files);
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: bridge };
    try {
      const result = await removeDuplicateGroups('/synthetic-root', [
        { hash: sha(new Uint8Array([5])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(files.has(CHANGED)).toBe(true); // conservé
      expect(files.has(KEEP)).toBe(true);
      expect(result.removedFiles).toBe(0);
      expect(result.retained.some((r) => r.relPath === CHANGED)).toBe(true);
      expect(removed).toHaveLength(0);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('un pack illisible ANNULE la transaction : aucune suppression (fail-closed)', async () => {
    const files = new Map([
      [KEEP, new Uint8Array([5])],
      [CHANGED, new Uint8Array([5])], // vrai doublon
      ['03_HARDWARE/OP-1_DRUM_PATCHES/legacy.pack.json', new TextEncoder().encode('{invalid')],
    ]);
    const { bridge, removed } = fakeBridge(files);
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: bridge };
    try {
      const result = await removeDuplicateGroups('/synthetic-root', [
        { hash: sha(new Uint8Array([5])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(result.aborted).toBeTruthy();
      expect(result.removedFiles).toBe(0);
      expect(files.has(CHANGED)).toBe(true); // le doublon reste : inventaire impossible
      expect(removed).toHaveLength(0);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('un vrai doublon vérifié est supprimé ; le survivant changé conserve tout le groupe', async () => {
    const files = new Map([[KEEP, new Uint8Array([7])], [CHANGED, new Uint8Array([7])]]);
    const { bridge } = fakeBridge(files);
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: bridge };
    try {
      const ok = await removeDuplicateGroups('/synthetic-root', [
        { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(ok.removedFiles).toBe(1);
      expect(files.has(CHANGED)).toBe(false);

      // survivant modifié après le scan : le groupe entier est conservé
      const files2 = new Map([[KEEP, new Uint8Array([8])], [CHANGED, new Uint8Array([7])]]);
      const { bridge: bridge2 } = fakeBridge(files2);
      (globalThis as Record<string, unknown>).window = { resonanceFS: bridge2 };
      const kept = await removeDuplicateGroups('/synthetic-root-2', [
        { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(kept.removedFiles).toBe(0);
      expect(files2.has(CHANGED)).toBe(true);
      expect(kept.retained.some((r) => r.relPath === KEEP)).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  // ---- mission §4 : interruptions, concurrence, fichiers absents, écritures --
  it('fichier absent au moment de l\'action : conservé au rapport, rien ne casse', async () => {
    // le doublon listé par le scan a disparu (autre session, crash) :
    // la relève rend « illisible » — jamais une suppression sur foi du scan.
    const files = new Map([[KEEP, new Uint8Array([5])]]);
    const { bridge } = fakeBridge(files);
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: bridge };
    try {
      const result = await removeDuplicateGroups('/root-absent', [
        { hash: sha(new Uint8Array([5])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(result.removedFiles).toBe(0);
      expect(result.retained.some((r) => r.relPath === CHANGED && r.reason.includes('illisible'))).toBe(true);
      expect(files.has(KEEP)).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('échec de suppression (remove refuse) : les DEUX copies vivent, raison explicite', async () => {
    const files = new Map([[KEEP, new Uint8Array([7])], [CHANGED, new Uint8Array([7])]]);
    const refuse = { ...fakeBridge(files).bridge, remove: async () => false };
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: refuse };
    try {
      const result = await removeDuplicateGroups('/root-refuse', [
        { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(result.removedFiles).toBe(0);
      expect(result.retained.some((r) => r.relPath === CHANGED && r.reason === 'échec de suppression')).toBe(true);
      expect(files.has(CHANGED)).toBe(true); // le doute conserve
      expect(files.has(KEEP)).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('le bail de mutation est pris UNE fois et relâché : le manifeste écrit sous le bail tenu', async () => {
    // Régression du verrou : le bail acquis par removeDuplicateGroups doit
    // être TRANSMIS aux écritures du manifeste — le re-prendre ici gèlerait
    // la transaction (le verrou du pont n'est pas réentrant).
    const MANIFEST = '_MANIFEST/resonance-library.json';
    const snapshot = new TextEncoder().encode(
      JSON.stringify({
        generatedAt: '2027-01-01T00:00:00Z',
        schemaVersion: 1,
        samples: [
          { path: '/01_ONE_SHOTS', fileName: 'keep.wav' },
          { path: '/01_ONE_SHOTS', fileName: 'changed.wav' },
        ],
      })
    );
    const files = new Map<string, Uint8Array>([
      [KEEP, new Uint8Array([7])],
      [CHANGED, new Uint8Array([7])],
      [MANIFEST, snapshot],
    ]);
    let lockCalls = 0;
    let unlockCalls = 0;
    const { bridge } = fakeBridge(files);
    const locked = {
      ...bridge,
      lockLibraryMutation: async () => {
        lockCalls += 1;
        return 'tok-1';
      },
      unlockLibraryMutation: async (t: string) => {
        unlockCalls += 1;
        return t === 'tok-1';
      },
      mkdirp: async () => true,
      writeFile: async (rel: string, data: ArrayBuffer | Uint8Array) => {
        files.set(rel, new Uint8Array(data instanceof Uint8Array ? data : new Uint8Array(data)));
        return true;
      },
      remove: async (rel: string) => {
        files.delete(rel);
        return true;
      },
    };
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: locked };
    try {
      const result = await removeDuplicateGroups('/root-lock', [
        { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
      ]);
      expect(result.removedFiles).toBe(1);
      expect(lockCalls).toBe(1); // pas de ré-acquisition : pas de gel
      expect(unlockCalls).toBe(1); // le bail ne survit pas à la transaction
      // le manifeste réécrit ne contient plus que le survivant, estampillé
      const republished = JSON.parse(new TextDecoder().decode(files.get(MANIFEST)!)) as {
        samples: { fileName: string; contentHash?: string }[];
      };
      expect(republished.samples).toHaveLength(1);
      expect(republished.samples[0].fileName).toBe('keep.wav');
      expect(republished.samples[0].contentHash).toBe(sha(new Uint8Array([7])));
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('échec d\'écriture du manifeste : la suppression vérifiée tient, le snapshot reste intact, le verrou est libéré', async () => {
    const MANIFEST = '_MANIFEST/resonance-library.json';
    const snapshot = new TextEncoder().encode(
      JSON.stringify({
        generatedAt: '2027-01-01T00:00:00Z',
        schemaVersion: 1,
        samples: [
          { path: '/01_ONE_SHOTS', fileName: 'keep.wav' },
          { path: '/01_ONE_SHOTS', fileName: 'changed.wav' },
        ],
      })
    );
    const files = new Map<string, Uint8Array>([
      [KEEP, new Uint8Array([7])],
      [CHANGED, new Uint8Array([7])],
      [MANIFEST, snapshot],
    ]);
    let unlockCalls = 0;
    const { bridge } = fakeBridge(files);
    const failing = {
      ...bridge,
      lockLibraryMutation: async () => 'tok-2',
      unlockLibraryMutation: async () => {
        unlockCalls += 1;
        return true;
      },
      mkdirp: async () => true,
      writeFile: async () => {
        throw new Error('disque plein');
      },
      remove: async (rel: string) => {
        files.delete(rel);
        return true;
      },
    };
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: failing };
    try {
      await expect(
        removeDuplicateGroups('/root-write', [
          { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
        ])
      ).rejects.toThrow('disque plein');
      // la suppression VÉRIFIÉE est la vérité terrain : elle tient
      expect(files.has(CHANGED)).toBe(false);
      // le snapshot sur disque n'a PAS été corrompu par une écriture partielle
      expect(new Uint8Array(files.get(MANIFEST)!)).toEqual(snapshot);
      // le bail ne survit pas à l'échec : la bibliothèque reste utilisable
      expect(unlockCalls).toBe(1);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });

  it('manifeste muté PENDANT sa lecture : refus propre (« relancez »), le doublon vérifié reste supprimé, le doute reste entier', async () => {
    const MANIFEST = '_MANIFEST/resonance-library.json';
    const snapshot = new TextEncoder().encode(
      JSON.stringify({
        generatedAt: '2027-01-01T00:00:00Z',
        schemaVersion: 1,
        samples: [{ path: '/01_ONE_SHOTS', fileName: 'keep.wav' }],
      })
    );
    const files = new Map<string, Uint8Array>([
      [KEEP, new Uint8Array([7])],
      [CHANGED, new Uint8Array([7])],
      [MANIFEST, snapshot],
    ]);
    let statCalls = 0;
    const { bridge } = fakeBridge(files);
    const mutating = {
      ...bridge,
      // chaque stat renvoie un mtime différent : la relève avant/après
      // lecture du manifeste détecte la mutation concurrente
      stat: async (rel: string) => {
        statCalls += 1;
        const f = files.get(rel);
        return { exists: !!f, size: f?.length ?? 0, mtimeMs: statCalls, isFile: !!f, isDir: false };
      },
      remove: async (rel: string) => {
        files.delete(rel);
        return true;
      },
    };
    const previousWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = { resonanceFS: mutating };
    try {
      await expect(
        removeDuplicateGroups('/root-concurrent', [
          { hash: sha(new Uint8Array([7])), keep: file(KEEP), duplicates: [file(CHANGED)] },
        ])
      ).rejects.toThrow();
      // la suppression vérifiée d'avant la relève tient ; le survivant vit
      expect(files.has(CHANGED)).toBe(false);
      expect(files.has(KEEP)).toBe(true);
    } finally {
      (globalThis as Record<string, unknown>).window = previousWindow;
    }
  });
});

// ---------------------------------------------------------------- N43 ----
describe('N43 — un nom n\'est pas une preuve acoustique (CLI réel)', () => {
  it('le même PCM, deux noms différents → la MÊME décision : À vérifier, aucun déplacement', async () => {
    const root = await mkdtemp(join(tmpdir(), 'resonance-n43-'));
    try {
      const tone = new Float32Array(4410);
      for (let i = 0; i < tone.length; i++) tone[i] = 0.3 * Math.sin((2 * Math.PI * 440 * i) / 44100);
      const outs: string[] = [];
      for (const family of ['kick', 'vocal']) {
        const dir = join(root, `tri-${family}`);
        await mkdir(dir);
        await writeFile(join(dir, `${family}_fixture.wav`), encodeWav24([tone], 44100));
        const run = spawnSync(process.execPath, ['--import', 'tsx', 'tools/machine-tri.mts', dir], {
          encoding: 'utf8',
          timeout: 60000,
        });
        outs.push(run.stdout);
        // aucun déplacement automatique : le fichier est toujours là
        const fs = await import('node:fs/promises');
        await expect(fs.readFile(join(dir, `${family}_fixture.wav`))).resolves.toBeTruthy();
      }
      // les DEUX passages proposent À vérifier — même PCM, même décision
      expect(outs[0]).toContain('À vérifier');
      expect(outs[1]).toContain('À vérifier');
      // et aucun des deux n'a classé automatiquement par le nom
      expect(outs[0]).not.toMatch(/\[kick\]/);
      expect(outs[1]).not.toMatch(/\[vocal\]/);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);
});
