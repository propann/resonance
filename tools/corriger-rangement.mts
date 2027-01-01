/**
 * CORRIGE LE RANGEMENT signalé par `audit-rangement.mts` : le son va dans le
 * dossier que dit son nom d'origine, et `AZ_Clap_…` devient `AZ_Percussion_…`.
 * Le son lui-même n'est jamais modifié.
 *
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique"                        # essai à blanc
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique" --apply                # pour de vrai
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique" --annuler <journal>    # tout remettre
 *
 * Laissés en place et comptés : les sons utilisés par un kit (son chemin y est
 * écrit), les fichiers absents, les noms qui dépasseraient 64 caractères.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { SampleType } from '../src/types/sample';
import { auditFiling } from './audit-rangement.mts';
import { entryKey, freeRelName, moveJournaled, publishManifest, readManifest, withLibraryLock, type ManifestEntry } from './library-safety.mts';

const UNPITCHED = new Set<SampleType>(['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion']);

function correctedName(fileName: string, type: SampleType): string {
  const ext = path.extname(fileName);
  let rest = fileName.slice(0, -ext.length).replace(/^AZ_(?:multi[-_]sound|[^_]+)_/i, '');
  // CONVENTION.md §2 : pas de note pour une frappe.
  if (UNPITCHED.has(type)) rest = rest.replace(/_[A-G]#?(?:maj|min|m)(?=(?:_\d+)?$)/, '');
  return `AZ_${type.charAt(0).toUpperCase()}${type.slice(1)}_${rest}${ext}`;
}

async function usedByKits(root: string): Promise<Set<string>> {
  const used = new Set<string>();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (dir !== root || !/^(00|01|02)_|^_MANIFEST$/.test(entry.name)) await walk(full); }
      else if (entry.name.endsWith('.pack.json')) {
        // Un kit illisible arrête tout : on ne sait pas quels sons il utilise.
        const pads = JSON.parse(await fs.readFile(full, 'utf8')).pads;
        if (!Array.isArray(pads)) throw new Error(`Kit illisible : ${full}`);
        for (const pad of pads) used.add(String(pad?.source));
      }
    }
  };
  await walk(root);
  return used;
}

async function correct(root: string, apply: boolean): Promise<void> {
  const { entries, journalBytes } = await readManifest(root);
  const used = await usedByKits(root);
  const journal = `_MANIFEST/rangement-${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson`;
  const promised = new Set<string>(), perMove = new Map<string, number>();
  const left = { 'utilisés par un kit': 0, 'fichiers absents': 0, 'noms trop longs': 0 };
  let done = 0, failure: unknown;
  for (const { fichier, dit, conseille } of auditFiling(entries.keys()).suspects) {
    if (used.has(fichier)) { left['utilisés par un kit']++; continue; }
    if (!existsSync(path.join(root, fichier))) { left['fichiers absents']++; continue; }
    const target = freeRelName(root, conseille, correctedName(path.posix.basename(fichier), dit), promised);
    const fileName = path.posix.basename(target), stem = fileName.slice(0, -path.extname(fileName).length);
    if (stem.length > 64) { left['noms trop longs']++; continue; }
    if (apply) {
      const before = entries.get(fichier) as ManifestEntry;
      try { await moveJournaled(root, path.join(root, journal), fichier, target, { entree: before }); }
      catch (error) { failure = error; break; }
      const after: ManifestEntry = { ...before, path: `/${conseille}`, fileName, name: stem, type: dit };
      if (UNPITCHED.has(dit)) delete after.key;
      entries.delete(fichier);
      entries.set(target, after);
    }
    done++;
    const key = `${path.posix.basename(path.posix.dirname(fichier))} → ${path.posix.basename(conseille)}`;
    perMove.set(key, (perMove.get(key) ?? 0) + 1);
  }
  if (apply && done) await publishManifest(root, [...entries.values()], journalBytes);
  for (const [move, count] of [...perMove].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(6)}  ${move}`);
  console.log(`\n${done} sons ${apply ? 'déplacés' : 'à déplacer'}. Laissés en place : ${Object.entries(left).map(([k, n]) => `${n} ${k}`).join(', ')}.`);
  console.log(apply ? (done ? `Pour tout remettre : --annuler ${journal}` : '') : 'Essai à blanc : rien n’a été écrit.');
  if (failure) throw failure;
}

async function undo(root: string, journalArg: string): Promise<void> {
  if (!/^_MANIFEST[\\/]rangement-[\w-]+\.ndjson$/.test(journalArg)) throw new Error('Journal attendu : _MANIFEST/rangement-….ndjson');
  const lines = (await fs.readFile(path.join(root, journalArg), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const { entries, journalBytes } = await readManifest(root);
  let done = 0, failure: unknown;
  for (const { from, to, entree } of lines.filter((l) => l.state === 'fait').reverse()) {
    if (!existsSync(path.join(root, to)) || existsSync(path.join(root, from))) continue;
    try { await moveJournaled(root, path.join(root, journalArg.replace(/\.ndjson$/, '-annulation.ndjson')), to, from); }
    catch (error) { failure = error; break; }
    // Notes et favoris ajoutés depuis sont gardés.
    const back: ManifestEntry = { ...entries.get(to) };
    for (const key of ['path', 'fileName', 'name', 'type', 'key']) {
      if (key in entree) back[key] = entree[key];
      else delete back[key];
    }
    entries.delete(to);
    entries.set(entryKey(entree), back);
    done++;
  }
  if (done) await publishManifest(root, [...entries.values()], journalBytes);
  console.log(`${done} sons remis à leur place.`);
  if (failure) throw failure;
}

try {
  const [rootArg, ...rest] = process.argv.slice(2);
  const known = rest.length === 0 || (rest.length === 1 && rest[0] === '--apply') || (rest.length === 2 && rest[0] === '--annuler');
  if (!rootArg || rootArg.startsWith('-') || !known) throw new Error('Usage : corriger-rangement.mts <bibliothèque> [--apply | --annuler <journal>]');
  const root = await fs.realpath(rootArg);
  if (rest[0] === '--annuler') await withLibraryLock(root, 'Annuler le rangement', () => undo(root, rest[1]));
  else if (rest[0] === '--apply') await withLibraryLock(root, 'Corriger le rangement', () => correct(root, true));
  else await correct(root, false);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
