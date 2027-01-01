/**
 * Typed access to the Electron preload bridge (`window.resonanceFS`). Present
 * only in the desktop build; in a plain browser dev server it is undefined and
 * `isDesktop()` returns false so callers can degrade gracefully.
 */

export interface FsEntry {
  name: string;
  isDir: boolean;
  isFile: boolean;
  size: number;
  mtimeMs: number;
}

export interface FsStat {
  exists: boolean;
  isDir: boolean;
  isFile: boolean;
  size: number;
  mtimeMs: number;
}

export interface DesktopFS {
  /** Absolute path of the chosen working folder, or null if cancelled. */
  pickRoot(): Promise<string | null>;
  /** Re-adopt a previously chosen root by absolute path. */
  setRoot(absPath: string): Promise<string | null>;
  lockLibraryMutation?(expectedRoot: string): Promise<string>;
  unlockLibraryMutation?(token: string): Promise<boolean>;
  stat(rel: string, expectedRoot?: string): Promise<FsStat>;
  /** `stats: false` returns names only — far cheaper on huge folders. */
  readDir(rel: string, options?: { stats?: boolean; expectedRoot?: string }): Promise<FsEntry[]>;
  /** True when the folder holds nothing; reads a single entry. */
  isDirEmpty?(rel: string): Promise<boolean>;
  /** Reject if the authorized root changed when an expected root is supplied. */
  readFile(rel: string, expectedRoot?: string): Promise<ArrayBuffer>;
  readAudioBounded?(rel: string, expectedRoot: string): Promise<ArrayBuffer>;
  /** Read `length` bytes from `offset`; cheaper than reading a whole sample. */
  readFilePart?(rel: string, offset: number, length: number, expectedRoot?: string): Promise<ArrayBuffer>;
  writeFile(rel: string, data: ArrayBuffer | Uint8Array, expectedRoot?: string): Promise<boolean>;
  writeFileAtomic?(rel: string, data: ArrayBuffer | Uint8Array, expectedRoot: string): Promise<boolean>;
  writeFileExclusive?(rel: string, data: ArrayBuffer | Uint8Array, expectedRoot?: string): Promise<boolean>;
  /** Append to a file — the manifest journal is written this way. */
  appendFile?(rel: string, data: ArrayBuffer | Uint8Array, expectedRoot?: string): Promise<boolean>;
  mkdirp(rel: string, expectedRoot?: string): Promise<boolean>;
  remove(rel: string, expectedRoot?: string): Promise<boolean>;
  removeEmptyDir?(rel: string, expectedRoot?: string): Promise<boolean>;
  removeFileIfSha256?(rel: string, sha: string, expectedRoot: string): Promise<boolean>;
  moveFileExclusive?(relFrom: string, relTo: string, expectedRoot?: string): Promise<boolean>;
  /** Importe une image depuis le PC dans le dossier de travail (pochette de kit). */
  importAsset(relDir: string, baseName: string, expectedRoot?: string): Promise<{ ok: boolean; rel?: string; bytes?: number; error?: string }>;
  rename(relFrom: string, relTo: string, expectedRoot?: string): Promise<boolean>;
  watchStart(): Promise<boolean>;
  watchStop(): Promise<boolean>;
  /** Subscribe to coalesced change events. Returns an unsubscribe fn. */
  onChange(cb: () => void): () => void;
  getSetting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<boolean>;
}

declare global {
  interface Window {
    resonanceFS?: DesktopFS;
  }
}

export function isDesktop(): boolean {
  return typeof window !== 'undefined' && !!window.resonanceFS;
}

/** The bridge, or throws if not running in the desktop build. */
export function desktopFS(): DesktopFS {
  if (!window.resonanceFS) throw new Error('Resonance desktop bridge indisponible (build navigateur).');
  return window.resonanceFS;
}
