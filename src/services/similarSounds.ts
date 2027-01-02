/**
 * Les sons qui se ressemblent, notés à l'avance par l'IA (`tools/sons-proches.py`).
 * L'application lit seulement le résultat : rien n'est écouté ni envoyé ailleurs.
 */
export const SIMILAR_FILE = '_MANIFEST/sons-proches.json';

export interface SimilarIndex {
  sons: string[];
  rang: Map<string, number>;
  voisins: number;
  proches: Uint32Array;
}

export function parseSimilarIndex(text: string): SimilarIndex {
  const raw = JSON.parse(text) as { version?: number; voisins?: number; sons?: unknown; proches?: unknown };
  const { sons, voisins } = raw;
  if (raw.version !== 1 || !Array.isArray(sons) || !sons.every((s) => typeof s === 'string') || typeof raw.proches !== 'string' || !Number.isInteger(voisins) || voisins! < 1) {
    throw new Error('Liste des sons proches illisible : il faut la préparer à nouveau.');
  }
  const bytes = Uint8Array.from(atob(raw.proches), (c) => c.charCodeAt(0));
  if (bytes.length !== sons.length * voisins! * 4) throw new Error('Liste des sons proches incomplète : il faut la préparer à nouveau.');
  return { sons, voisins: voisins!, rang: new Map(sons.map((s, i) => [s, i])), proches: new Uint32Array(bytes.buffer) };
}

/** Chemins des sons proches, le plus ressemblant d'abord ; null si ce son n'a pas été écouté. */
export function similarPaths(index: SimilarIndex, path: string): string[] | null {
  const at = index.rang.get(path);
  if (at === undefined) return null;
  return [...index.proches.subarray(at * index.voisins, (at + 1) * index.voisins)].flatMap((i) => index.sons[i] ?? []);
}
