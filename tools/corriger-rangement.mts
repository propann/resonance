/**
 * CORRIGE LE RANGEMENT signalé par `audit-rangement.mts` : le son va dans le
 * dossier que dit son nom d'origine, et `AZ_Clap_…` devient `AZ_Percussion_…`.
 * Le son lui-même n'est jamais modifié.
 *
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique"                        # essai à blanc
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique" --apply                # pour de vrai
 *   npx tsx tools/corriger-rangement.mts "C:\MaMusique" --annuler <journal>    # tout remettre
 *   … --decisions <liste.json>    # au lieu du seul mot du nom : [{ fichier, type, raison, nom?, pack? }]
 *                                 # `boucle` au lieu de `type` : batterie, melodie, voix ou texture
 *
 * Laissés en place et comptés : les sons utilisés par un kit (son chemin y est
 * écrit), les fichiers absents, les noms qui dépasseraient 64 caractères.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

import type { SampleType } from '../src/types/sample';
import { auditFiling, folderOf } from './audit-rangement.mts';
import { entryKey, freeRelName, moveJournaled, publishManifest, readManifest, withLibraryLock, type ManifestEntry } from './library-safety.mts';

const UNPITCHED = new Set<SampleType>(['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion']);

/** `pack` : le nom du pack d'origine, gardé en étiquette. Il redonne le style aux kits. Sans `type`, le son ne bouge pas. */
interface Decision { fichier: string; type?: SampleType; boucle?: keyof typeof BOUCLES; raison: string; nom?: string; pack?: string }
/** Le type noté dans la fiche suffit ensuite à l'application pour ranger la boucle au même endroit. */
const BOUCLES = {
  batterie: { type: 'percussion', mot: 'loop' }, melodie: { type: 'lead', mot: 'loop' },
  voix: { type: 'vocal', mot: 'vocal' }, texture: { type: 'pad', mot: 'pad' },
} as const satisfies Record<string, { type: SampleType; mot: SampleType }>;
const TYPES = new Set<SampleType>([...UNPITCHED, '808', 'bass', 'lead', 'pad', 'vocal', 'fx', 'other']);

/** Une liste mal formée arrête tout avant le premier déplacement. */
async function readDecisions(file: string, known: Map<string, ManifestEntry>): Promise<Decision[]> {
  const list = JSON.parse(await fs.readFile(file, 'utf8')) as Decision[];
  if (!Array.isArray(list)) throw new Error('Liste de décisions attendue.');
  const seen = new Set<string>();
  for (const d of list) {
    const bad = !known.has(d?.fichier) ? 'son inconnu du catalogue' : !/^0[12]_/.test(d.fichier) ? 'dossier protégé' : (d.boucle !== undefined ? !Object.hasOwn(BOUCLES, d.boucle) || d.type !== undefined : d.type ? !TYPES.has(d.type) : !d.pack) ? 'type inconnu'
      : !d.raison ? 'raison absente' : seen.has(d.fichier) ? 'décidé deux fois' : d.nom !== undefined && !/^[\w#-]{1,50}$/.test(d.nom) ? 'nom refusé'
      : d.pack !== undefined && !/^[\w .&'-]{2,60}$/.test(d.pack) ? 'pack refusé' : '';
    if (bad) throw new Error(`Décision refusée (${bad}) : ${d?.fichier}`);
    seen.add(d.fichier);
  }
  return list;
}

function correctedName(fileName: string, type: SampleType): string {
  const ext = path.extname(fileName);
  let rest = fileName.slice(0, -ext.length).replace(/^(?:AZ_(?:multi[-_]sound|[^_]+)_)+/i, '');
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

async function correct(root: string, apply: boolean, decisionsFile?: string): Promise<void> {
  const { entries, journalBytes } = await readManifest(root);
  const used = await usedByKits(root);
  const journal = `_MANIFEST/rangement-${new Date().toISOString().replace(/[:.]/g, '-')}.ndjson`;
  const promised = new Set<string>(), perMove = new Map<string, number>();
  const left = { 'utilisés par un kit': 0, 'fichiers absents': 0, 'noms trop longs': 0 };
  let done = 0, failure: unknown;
  const todo: Decision[] = decisionsFile ? await readDecisions(decisionsFile, entries)
    : auditFiling(entries.keys()).suspects.map(({ fichier, dit }) => ({ fichier, type: dit, raison: 'mot du fabricant' }));
  let labelled = 0;
  for (const { fichier, type, boucle, raison, nom, pack } of todo) {
    const loop = boucle && BOUCLES[boucle], dit = loop?.type ?? type;
    const entry = entries.get(fichier), tags = Array.isArray(entry?.tags) ? entry.tags as string[] : [];
    if (entry && pack && !tags.includes(pack)) { if (apply) entry.tags = [...tags, pack]; labelled++; }
    if (!dit) continue;
    const conseille = folderOf(dit, Boolean(loop)), bpm = entries.get(fichier)?.bpm;
    // Une fausse boucle perd le tempo inventé, dans la fiche et dans le nom.
    const given = path.posix.basename(fichier), plain = !loop && fichier.startsWith('02_') && bpm ? given.replace(new RegExp(`_${bpm}(?=(?:_\\d+)?\\.[^.]+$)`), '') : given;
    const wanted = correctedName(nom ? `${nom}${path.extname(given)}` : plain, loop?.mot ?? dit);
    if (path.posix.dirname(fichier) === conseille && (loop || wanted === given)) continue;
    if (used.has(fichier)) { left['utilisés par un kit']++; continue; }
    if (!existsSync(path.join(root, fichier))) { left['fichiers absents']++; continue; }
    const target = freeRelName(root, conseille, wanted, promised);
    const fileName = path.posix.basename(target), stem = fileName.slice(0, -path.extname(fileName).length);
    if (stem.length > 64) { left['noms trop longs']++; continue; }
    if (apply) {
      const before = entries.get(fichier) as ManifestEntry;
      try { await moveJournaled(root, path.join(root, journal), fichier, target, { entree: before, raison }); }
      catch (error) { failure = error; break; }
      const after: ManifestEntry = { ...before, path: `/${conseille}`, fileName, name: stem, type: dit, category: loop ? 'loop' : 'one-shot' };
      if (!loop && fichier.startsWith('02_')) delete after.bpm;
      if (!loop && UNPITCHED.has(dit)) delete after.key;
      entries.delete(fichier);
      entries.set(target, after);
    }
    done++;
    const key = `${path.posix.basename(path.posix.dirname(fichier))} → ${path.posix.basename(conseille)}`;
    perMove.set(key, (perMove.get(key) ?? 0) + 1);
  }
  if (apply && (done || labelled)) await publishManifest(root, [...entries.values()], journalBytes);
  for (const [move, count] of [...perMove].sort((a, b) => b[1] - a[1])) console.log(`${String(count).padStart(6)}  ${move}`);
  if (labelled) console.log(`${labelled} sons ${apply ? 'ont reçu' : 'recevront'} le nom de leur pack.`);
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
    for (const key of ['path', 'fileName', 'name', 'type', 'key', 'category', 'bpm']) {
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
  const at = rest.indexOf('--decisions'), decisions = at >= 0 ? rest.splice(at, 2)[1] : undefined;
  const known = rest.length === 0 || (rest.length === 1 && rest[0] === '--apply') || (rest.length === 2 && rest[0] === '--annuler');
  if (!rootArg || rootArg.startsWith('-') || !known || (at >= 0 && !decisions)) throw new Error('Usage : corriger-rangement.mts <bibliothèque> [--decisions <liste>] [--apply | --annuler <journal>]');
  const root = await fs.realpath(rootArg);
  if (rest[0] === '--annuler') await withLibraryLock(root, 'Annuler le rangement', () => undo(root, rest[1]));
  else if (rest[0] === '--apply') await withLibraryLock(root, 'Corriger le rangement', () => correct(root, true, decisions));
  else await correct(root, false, decisions);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
