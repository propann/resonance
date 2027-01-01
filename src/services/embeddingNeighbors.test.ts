import { describe, expect, it } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import {
  assertSourceSha,
  cosine,
  neighbors,
  normalizeVector,
  parsePilotIndex,
  validAudioPath,
} from './embeddingNeighbors';
const envelope = () => ({
  schema: 'resonance-embeddings-pilot/1',
  provenance: 'synthetic',
  identity: {
    model: 'fixture-only',
    revision: 'a'.repeat(40),
    taxonomy: 'test-v1',
    preprocessing: 'test-v1',
    dimension: 3,
  },
  rows: [
    { path: 'a.wav', sha256: '1'.repeat(64), vector: [1, 0, 0] },
    { path: 'b.wav', sha256: '2'.repeat(64), vector: [10, 1, 0] },
    { path: 'c.wav', sha256: '3'.repeat(64), vector: [-1, 0, 0] },
    { path: 'd.wav', sha256: '4'.repeat(64), vector: [0, 1, 0] },
  ],
});
describe('pilot local voisins', () => {
  it('classe par cosinus signé et déterministe, filtre et exclut la référence', () => {
    const idx = parsePilotIndex(envelope()),
      q = idx.rows.get('a.wav')!;
    const found = neighbors(idx, q, new Set(idx.rows.keys()));
    expect(found.map((n) => n.row.path)).toEqual(['b.wav', 'd.wav', 'c.wav']);
    expect(found[0].cosine).toBeCloseTo(10 / Math.sqrt(101));
    expect(found.at(-1)?.cosine).toBe(-1);
    expect(neighbors(idx, q, new Set(['c.wav', 'd.wav']), 1)[0].row.path).toBe('d.wav');
  });
  it('dédoublonne par SHA et refuse vecteurs différents pour la même source', () => {
    const raw = envelope();
    raw.rows.push({ ...raw.rows[1], path: 'b-copy.wav' });
    const idx = parsePilotIndex(raw);
    expect(neighbors(idx, idx.rows.get('a.wav')!, new Set(idx.rows.keys())).length).toBe(3);
    raw.rows.at(-1)!.vector = [0, 0, 1];
    expect(() => parsePilotIndex(raw)).toThrow(/SHA/);
  });
  it('refuse mélange d’identités modèle, révision, taxonomie, prétraitement, dimension', () => {
    const idx = parsePilotIndex(envelope()),
      a = idx.rows.get('a.wav')!,
      b = idx.rows.get('b.wav')!;
    for (const [key, val] of [
      ['model', 'changed'],
      ['revision', 'b'.repeat(40)],
      ['taxonomy', 'v2'],
      ['preprocessing', 'v2'],
      ['dimension', 4],
    ]) {
      const bad = { ...b, identity: { ...b.identity, [key]: val } };
      expect(() => cosine(a, bad)).toThrow();
    }
    const raw = envelope();
    Object.assign(raw.rows[1], { identity: { revision: 'b' } });
    expect(() => parsePilotIndex(raw)).toThrow();
  });
  it('refuse valeurs invalides, identité absente, cache inconnu et chemins dangereux', () => {
    for (const v of [
      [0, 0, 0],
      [1, 2],
      ['1', 0, 0],
      [Infinity, 0, 1],
      [NaN, 0, 1],
    ])
      expect(() => normalizeVector(v, 3)).toThrow();
    expect(normalizeVector([1e308, 1e308, 0], 3)[0]).toBeCloseTo(Math.SQRT1_2);
    for (const path of [
      '../foo.wav',
      '/foo.wav',
      'C:/foo.wav',
      'a\\b.wav',
      'a//b.wav',
      'a/./b.wav',
      'http://foo.wav',
      'zz.txt',
    ])
      expect(validAudioPath(path)).toBe(false);
    const raw = envelope();
    raw.identity.revision = 'latest';
    expect(() => parsePilotIndex(raw)).toThrow();
    expect(() => parsePilotIndex({ embeddings: [] })).toThrow();
    expect(() => parsePilotIndex({ ...envelope(), provenance: 'qualified' })).toThrow();
    expect(() =>
      parsePilotIndex({ ...envelope(), rows: [...envelope().rows, envelope().rows[0]] })
    ).toThrow();
  });
  it('borne la dimension, composants et topK', () => {
    const raw = envelope();
    raw.identity.dimension = 2048;
    raw.rows = Array.from({ length: 1000 }, () => raw.rows[0]);
    expect(() => parsePilotIndex(raw)).toThrow(/volumineux/);
    const idx = parsePilotIndex(envelope());
    expect(() => neighbors(idx, idx.rows.get('a.wav')!, new Set(), 101)).toThrow();
  });
  it('revalide les octets, refuse le SHA périmé', async () => {
    const bytes = new TextEncoder().encode('fixture').buffer;
    const digest = createHash('sha256').update(new Uint8Array(bytes)).digest('hex');
    // Node environment may not have global crypto in vitest v2.
    const before = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
    try {
      await expect(assertSourceSha(bytes, digest)).resolves.toBeUndefined();
      await expect(assertSourceSha(bytes, '0'.repeat(64))).rejects.toThrow(/différente/);
    } finally {
      Object.defineProperty(globalThis, 'crypto', { value: before, configurable: true });
    }
  });
});
