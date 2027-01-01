/**
 * RANGE LES FRAPPES DÉCOUPÉES DANS DES BOUCLES, qui portaient un nom vide
 * (`AZ_Clap_Slice_09`). Écrit une liste pour `corriger-rangement.mts --decisions` ;
 * ne déplace rien lui-même.
 *
 *   npx tsx tools/ranger-decoupes.mts <écoute.json> --out <décisions.json>
 *
 * L'écoute : { classes, decoupes: [{ fichier, entendu: number[], mesure, duree, boucle? }] }.
 * `boucle` est la boucle où la même onde a été retrouvée : son nom revient dans
 * celui du son, et redonne le style. Une frappe prise dans une boucle qui n'est pas
 * de la batterie porte aussi la musique qui joue derrière : elle reste à vérifier.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import type { Op1SoundFamily } from '../src/services/op1KitPlacement';
import type { SampleType } from '../src/types/sample';
import { decideCut } from './avis-ia.mts';

export interface Cut { fichier: string; entendu: number[]; mesure: Op1SoundFamily; duree: number; boucle?: string }

/** Le nom d'une boucle, prêt à porter `_Coupe04` : 37 caractères au plus. */
export function cutSourceName(fileName: string): string {
  const name = fileName.replace(/\.[^.]+$/, '')
    .replace(/^(?:AZ_(?:multi[-_]sound|[^_]+)_)+/i, '')
    .replace(/^(?:Electroshock_V|Dirty_Electro|Electro_Essent|Essential_Club|Dance_Explosio)_(?=V[A-Z]{1,4}\d?)/i, '')
    .replace(/(^|_)loops?(?=_|$)/gi, '')
    .replace(/_\d+_?BPM(?=_|$)/gi, '')
    .replace(/_[A-G]#?(?:maj|min|m)(?=_|$)/g, '')
    .replace(/[^\w-]+/g, '_').replace(/_{2,}/g, '_').replace(/^_|_$/g, '');
  return name.length <= 37 ? name || 'Boucle' : `${name.slice(0, 26).replace(/_$/, '')}_${name.slice(-10).replace(/^_/, '')}`;
}

export function fileCuts(classes: string[], cuts: Cut[]) {
  return cuts.map(({ fichier, entendu, mesure, duree, boucle }) => {
    const drums = !boucle || boucle.startsWith('02_LOOPS/01_DRUM_LOOPS/');
    const verdict = drums ? decideCut(entendu, classes, mesure, duree) : { review: 'prise dans une boucle qui n’est pas de la batterie' };
    const number = path.posix.basename(fichier).match(/slice_(\d+)/i)?.[1].padStart(2, '0');
    return {
      fichier,
      type: ('type' in verdict ? verdict.type : 'other') as SampleType,
      raison: `${'type' in verdict ? verdict.details : `à vérifier : ${verdict.review}`}${boucle ? `, boucle ${path.posix.basename(boucle)}` : ''}`,
      ...(boucle && number ? { nom: `${cutSourceName(path.posix.basename(boucle))}_Coupe${number}` } : {}),
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [input, flag, out] = process.argv.slice(2);
  if (!input || flag !== '--out' || !out) throw new Error('Usage : ranger-decoupes.mts <écoute.json> --out <décisions.json>');
  const { classes, decoupes } = JSON.parse(await fs.readFile(input, 'utf8')) as { classes: string[]; decoupes: Cut[] };
  const decisions = fileCuts(classes, decoupes), count: Record<string, number> = {};
  for (const d of decisions) count[d.type] = (count[d.type] ?? 0) + 1;
  await fs.writeFile(out, JSON.stringify(decisions), { flag: 'wx' });
  console.log(count);
}
