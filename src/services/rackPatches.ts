/**
 * Named rack patches: the user's own effect chains, saved by name and recalled
 * from the menu bar. They live in the desktop config (`rackPatches`), so they
 * survive a restart and never touch the sample library; in a plain browser
 * build they fall back to localStorage.
 */
import { desktopFS, isDesktop } from './desktopBridge';
import type { RackState } from '../rack/types';

const STORE_KEY = 'rackPatches';

export interface RackPatch {
  id: string;
  name: string;
  /** Epoch ms of the last write, used to sort the most recent first. */
  savedAt: number;
  state: RackState;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `patch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isPatch(value: unknown): value is RackPatch {
  const p = value as RackPatch | null;
  return (
    !!p &&
    typeof p === 'object' &&
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    !!p.state &&
    Array.isArray(p.state.modules)
  );
}

/** Newest first, so the menu shows what the user just worked on. */
const sorted = (patches: RackPatch[]): RackPatch[] =>
  [...patches].sort((a, b) => b.savedAt - a.savedAt);

/** Throws when the store cannot be read: writing after that would erase it. */
async function readStore(): Promise<RackPatch[]> {
  const raw = isDesktop()
    ? await desktopFS().getSetting(STORE_KEY)
    : JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
  return Array.isArray(raw) ? sorted(raw.filter(isPatch)) : [];
}

/** Read-change-write steps run one after the other, never interleaved (E04). */
let queue: Promise<unknown> = Promise.resolve();
function change(edit: (patches: RackPatch[]) => RackPatch[]): Promise<RackPatch[]> {
  const run = queue.then(async () => {
    const next = sorted(edit(await readStore()));
    await writeAll(next);
    return next;
  });
  queue = run.catch(() => undefined);
  return run;
}

async function readAll(): Promise<RackPatch[]> {
  try {
    return await readStore();
  } catch (error) {
    console.error('[patches] lecture impossible', error);
    return [];
  }
}

async function writeAll(patches: RackPatch[]): Promise<void> {
  if (isDesktop()) await desktopFS().setSetting(STORE_KEY, patches);
  else localStorage.setItem(STORE_KEY, JSON.stringify(patches));
}

export const listRackPatches = (): Promise<RackPatch[]> => readAll();

/** Trims and falls back to a dated name, so a patch is never nameless. */
export function cleanPatchName(name: string): string {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60);
  return clean || `Patch ${new Date().toLocaleString('fr-FR')}`;
}

/**
 * Save under `name`. Saving over an existing name replaces that patch rather
 * than piling up duplicates — the same name is the same patch.
 */
export async function saveRackPatch(name: string, state: RackState): Promise<RackPatch[]> {
  const clean = cleanPatchName(name);
  const copy = JSON.parse(JSON.stringify(state)) as RackState;
  return change((patches) => {
    const existing = patches.find((p) => p.name.toLowerCase() === clean.toLowerCase());
    const patch: RackPatch = { id: existing?.id ?? newId(), name: clean, savedAt: Date.now(), state: copy };
    return [...patches.filter((p) => p.id !== patch.id), patch];
  });
}

export async function renameRackPatch(id: string, name: string): Promise<RackPatch[]> {
  const clean = cleanPatchName(name);
  return change((patches) => patches.map((p) => (p.id === id ? { ...p, name: clean, savedAt: Date.now() } : p)));
}

export async function deleteRackPatch(id: string): Promise<RackPatch[]> {
  return change((patches) => patches.filter((p) => p.id !== id));
}
