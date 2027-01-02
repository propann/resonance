/**
 * CONTRÔLE DU RANGEMENT — compare le dossier de chaque son à ce que dit son nom
 * d'origine, celui du fabricant. Lecture seule : rien n'est déplacé.
 *
 *   npx tsx tools/audit-rangement.mts "C:\MaMusique" --out "C:\ailleurs\rangement.json"
 *
 * Le rapport contient :
 *   - `suspects` : nom d'origine et dossier se contredisent, avec le dossier conseillé ;
 *   - `verite` : les sons dont le fabricant nomme une seule famille, avec leur
 *     collection. C'est la vérité dont apprend `train-tri.py` : jamais le dossier,
 *     qui vient de l'ancien tri et contient ses erreurs.
 * Le rapport doit être hors de la bibliothèque et ne remplace jamais un fichier.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { readableName } from '../src/services/nameTokens';
import { sourceTypeFromName } from '../src/services/audioAnalyzer';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import type { SampleItem, SampleType } from '../src/types/sample';
import { entryKey, readManifest } from './library-safety.mts';

export const folderOf = (type: SampleType, loop = false): string =>
  classifySampleForLibrary({ type, category: loop ? 'loop' : 'one-shot', isLoop: loop, name: '', originalFileName: '' } as unknown as SampleItem).folderPath.slice(1);

/** La collection d'origine : deux sons d'une même collection ne servent jamais l'un à apprendre, l'autre à tester. */
export function collectionOf(name: string): string {
  const source = name.replace(/^AZ_(?:multi[-_]sound|[^_]+)_/i, '').replace(/^(?:Electroshock_V|Electro_Essent|Dirty_Electro|Essential_Club)_/i, '');
  return (readableName(source).split(/[_\s.-]/)[0] || '?').replace(/^(?!v[a-z]{1,4}\d$)(.*?)\d+$/, '$1').toUpperCase() || '?';
}

export interface FilingAudit {
  oneShots: number;
  parDossier: Record<string, { sons: number; nommes: number; accord: number }>;
  suspects: { fichier: string; dit: SampleType; conseille: string }[];
  verite: { fichier: string; type: SampleType; collection: string }[];
}

export function auditFiling(files: Iterable<string>): FilingAudit {
  const out: FilingAudit = { oneShots: 0, parDossier: {}, suspects: [], verite: [] };
  for (const file of files) {
    if (!file.startsWith('01_ONE_SHOTS/') || file.includes('/06_KITS_MULTI/')) continue;
    const dir = file.slice(0, file.lastIndexOf('/')), name = file.slice(dir.length + 1);
    const row = (out.parDossier[dir] ??= { sons: 0, nommes: 0, accord: 0 });
    out.oneShots++;
    row.sons++;
    const type = sourceTypeFromName(name.replace(/\.[^.]+$/, ''));
    if (!type || type === 'loop' || type === 'multi-sound') continue;
    row.nommes++;
    out.verite.push({ fichier: file, type, collection: collectionOf(name) });
    const conseille = folderOf(type);
    if (conseille === dir) row.accord++;
    else out.suspects.push({ fichier: file, dit: type, conseille });
  }
  return out;
}

async function main() {
  const [rootArg, ...rest] = process.argv.slice(2);
  const outArg = rest[rest.indexOf('--out') + 1];
  if (!rootArg || !rest.includes('--out') || !outArg) throw new Error('Usage : audit-rangement.mts <bibliothèque> --out <rapport.json>');
  const root = await fs.realpath(rootArg), target = path.resolve(outArg);
  const inside = path.relative(root, path.join(await fs.realpath(path.dirname(target)), path.basename(target)));
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) throw new Error('Le rapport doit être hors de la bibliothèque.');
  const audit = auditFiling([...(await readManifest(root)).entries.values()].map(entryKey));
  await fs.writeFile(target, JSON.stringify(audit), { flag: 'wx' });
  for (const [dir, r] of Object.entries(audit.parDossier).sort()) {
    console.log(`${dir.padEnd(36)} ${String(r.sons).padStart(6)} sons, ${String(r.nommes).padStart(5)} nommés, bien rangés ${r.nommes ? Math.round((100 * r.accord) / r.nommes) : '–'} %`);
  }
  console.log(`\n${audit.suspects.length} sons à revoir sur ${audit.verite.length} dont le nom d'origine est clair. Rien n'a été déplacé.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 2; });
}
