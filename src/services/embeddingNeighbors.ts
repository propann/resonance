/** Offline pilot exchange only. No model inference, classification or cache ingestion. */
export const PILOT_MAX_BYTES = 16 * 1024 * 1024;
export const PILOT_MAX_COMPONENTS = 2_000_000;
export const PILOT_MAX_ROWS = 20000;
export const SOURCE_MAX_BYTES = 64 * 1024 * 1024;
const sha = /^[a-f0-9]{64}$/;
const rev = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const audioPath = /\.(?:wav|aiff?|flac|mp3|ogg|m4a|webm)$/i;

export interface EmbeddingIdentity {
  model: string;
  revision: string;
  taxonomy: string;
  preprocessing: string;
  dimension: number;
}
export interface EmbeddingRow {
  path: string;
  sha256: string;
  identity: EmbeddingIdentity;
  vector: Float64Array;
}
export interface PilotIndex {
  identity: EmbeddingIdentity;
  provenance: 'synthetic' | 'unqualified';
  rows: Map<string, EmbeddingRow>;
}
export interface Neighbor {
  row: EmbeddingRow;
  cosine: number;
}
const goodString = (value: unknown) =>
  typeof value === 'string' && !!value.trim() && value.length < 200;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Record<string, unknown>, allowed: string[]) =>
  Object.keys(v).every((key) => allowed.includes(key)) && allowed.every((key) => key in v);

export function validAudioPath(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.length <= 2048 &&
    audioPath.test(path) &&
    !/[\\:]/.test(path) &&
    !Array.from(path).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    path.split('/').every((p) => p !== '' && p !== '.' && p !== '..' && p.trim() === p)
  );
}
export function normalizeVector(value: unknown, dimension: number): Float64Array {
  if (
    !Array.isArray(value) ||
    value.length !== dimension ||
    dimension < 2 ||
    dimension > 2048 ||
    !value.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
    throw new Error('Vecteur non valide.');
  // Scale by max first: no underflow/overflow even with extreme finite floats.
  let max = 0;
  for (const n of value) max = Math.max(max, Math.abs(n));
  if (!max) throw new Error('Vecteur nul.');
  const scaled = Float64Array.from(value, (n) => n / max);
  let squares = 0;
  for (const n of scaled) squares += n * n;
  const norm = Math.sqrt(squares);
  return scaled.map((n) => n / norm);
}
export function sameIdentity(a: EmbeddingIdentity, b: EmbeddingIdentity) {
  return (
    a.model === b.model &&
    a.revision === b.revision &&
    a.taxonomy === b.taxonomy &&
    a.preprocessing === b.preprocessing &&
    a.dimension === b.dimension
  );
}
export function parsePilotIndex(input: unknown): PilotIndex {
  if (
    !record(input) ||
    !keys(input, ['schema', 'provenance', 'identity', 'rows']) ||
    input.schema !== 'resonance-embeddings-pilot/1' ||
    (input.provenance !== 'synthetic' && input.provenance !== 'unqualified') ||
    !record(input.identity) ||
    !keys(input.identity, ['model', 'revision', 'taxonomy', 'preprocessing', 'dimension'])
  )
    throw new Error('Format pilote non reconnu. Aucun cache modèle importé implicitement.');
  const id = input.identity;
  if (
    !goodString(id.model) ||
    !goodString(id.taxonomy) ||
    !goodString(id.preprocessing) ||
    typeof id.revision !== 'string' ||
    !rev.test(id.revision) ||
    typeof id.dimension !== 'number' ||
    !Number.isInteger(id.dimension) ||
    id.dimension < 2 ||
    id.dimension > 2048
  )
    throw new Error('Identité modèle/révision/taxonomie/prétraitement incomplète.');
  const identity = id as unknown as EmbeddingIdentity;
  if (
    !Array.isArray(input.rows) ||
    input.rows.length > PILOT_MAX_ROWS ||
    input.rows.length * identity.dimension > PILOT_MAX_COMPONENTS
  )
    throw new Error('Index pilote trop volumineux.');
  const rows = new Map<string, EmbeddingRow>();
  const hashes = new Map<string, Float64Array>();
  const pathKeys = new Set<string>();
  for (const row of input.rows) {
    if (
      !record(row) ||
      !keys(row, ['path', 'sha256', 'vector']) ||
      !validAudioPath(row.path) ||
      typeof row.sha256 !== 'string' ||
      !sha.test(row.sha256) ||
      pathKeys.has(row.path.normalize('NFC').toLowerCase())
    )
      throw new Error('Chemin, SHA-256 ou ligne index invalide/doublon.');
    pathKeys.add(row.path.normalize('NFC').toLowerCase());
    const vector = normalizeVector(row.vector, identity.dimension);
    const previous = hashes.get(row.sha256);
    if (previous && !previous.every((n, i) => n === vector[i]))
      throw new Error('Même SHA avec deux vecteurs incompatibles.');
    hashes.set(row.sha256, vector);
    rows.set(row.path, { path: row.path, sha256: row.sha256, identity, vector });
  }
  return { identity, provenance: input.provenance, rows };
}
/** Cosine on unit vectors validated by the parser, not probability. */
export function cosine(a: EmbeddingRow, b: EmbeddingRow): number {
  if (
    !sameIdentity(a.identity, b.identity) ||
    a.vector.length !== a.identity.dimension ||
    b.vector.length !== b.identity.dimension
  )
    throw new Error('Espaces de vecteurs différents.');
  let dot = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < a.vector.length; i++) {
    const x = a.vector[i],
      y = b.vector[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Vecteur non fini.');
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  if (Math.abs(aa - 1) > 1e-8 || Math.abs(bb - 1) > 1e-8) throw new Error('Vecteur non normalisé.');
  return Math.max(-1, Math.min(1, dot / Math.sqrt(aa * bb)));
}
export function neighbors(
  index: PilotIndex,
  query: EmbeddingRow,
  allowed: ReadonlySet<string>,
  limit = 20
): Neighbor[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Limite topK invalide.');
  if (!sameIdentity(index.identity, query.identity))
    throw new Error('Espaces de vecteurs différents.');
  const top: Neighbor[] = [];
  // Duplicates by content are not distinct acoustic neighbors. Keep best deterministic path.
  const seen = new Set<string>();
  const ordered = [...index.rows.values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0
  );
  for (const row of ordered) {
    if (!allowed.has(row.path) || row.sha256 === query.sha256 || seen.has(row.sha256)) continue;
    seen.add(row.sha256);
    const n = { row, cosine: cosine(query, row) };
    const pos = top.findIndex((other) => other.cosine < n.cosine);
    if (pos < 0) {
      if (top.length < limit) top.push(n);
    } else {
      top.splice(pos, 0, n);
      if (top.length > limit) top.pop();
    }
  }
  return top;
}
export async function assertSourceSha(bytes: ArrayBuffer, expected: string) {
  if (!sha.test(expected) || bytes.byteLength === 0 || bytes.byteLength > SOURCE_MAX_BYTES)
    throw new Error('Source vide, trop volumineuse ou SHA invalide.');
  if (!globalThis.crypto?.subtle) throw new Error('SHA-256 indisponible dans cet environnement.');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((n) => n.toString(16).padStart(2, '0'))
    .join('');
  if (hash !== expected)
    throw new Error('Source différente de l’index (SHA-256). Réindexation nécessaire.');
}
