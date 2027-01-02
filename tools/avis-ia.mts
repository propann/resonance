/**
 * L'avis de l'IA, croisé avec le mot du fabricant (`avis-tri.py` l'écrit).
 *
 * Deux témoins indépendants : ce que dit le nom (ou le dossier d'origine), et ce
 * qu'entend l'IA. D'accord → le son est rangé. Pas d'accord → « À vérifier ».
 * Sans mot du fabricant, l'IA ne décide seule que si elle est très sûre.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { CUT_NAME, sourceTypeFromName } from '../src/services/audioAnalyzer';
import { ROLE_FAMILIES, type Op1SoundFamily } from '../src/services/op1KitPlacement';
import { readableName } from '../src/services/nameTokens';
import type { SampleType } from '../src/types/sample';

/** `alone` : par famille, ce qu'il faut à ce réseau pour décider sans nom ; famille absente : jamais. */
export interface Hearing { classes: string[]; sounds: Record<string, number[]>; alone?: Partial<Record<SampleType, number>> }
export type Verdict = { type: SampleType; confidence: number; details: string } | { review: string };

/** Basse et 808, nappe et lead : même dossier, l'IA ne les départage pas. */
const SHELF: Partial<Record<SampleType, string>> = { '808': 'bass', pad: 'lead' };
/** Ce que l'IA doit accorder au mot du fabricant pour le confirmer. */
export const MIN_AGREEMENT = 0.25;
/** Ce qu'il lui faut pour décider seule, quand son rapport ne le dit pas (têtes v4 à v6). */
export const ALONE = 0.9;
/** Jamais seule sur ces familles : trop de confusions à l'examen. */
const NEVER_ALONE = new Set(['hihat', 'percussion', 'fx']);

/**
 * Une découpe de boucle n'a pas de nom à elle. Ses deux témoins sont l'écoute de
 * l'IA et la mesure du son. Examen du 02/01/2027, sur des boucles jamais entendues :
 * 90 % de justes pour kick, charleston et percussion. Caisse claire et clap : trop
 * peu de boucles sûres pour donner un chiffre.
 */
const CUT: Partial<Record<SampleType, { least: number; measured: Op1SoundFamily[] }>> = {
  kick: { least: 0.7, measured: ROLE_FAMILIES.kick },
  snare: { least: 0.7, measured: ROLE_FAMILIES.snare },
  clap: { least: 0.7, measured: ROLE_FAMILIES.clap },
  hihat: { least: 0.7, measured: ROLE_FAMILIES.chat },
  percussion: { least: 0.6, measured: ['perc', 'aigu long', 'aigu court', 'grave-médium', 'médium bruité'] },
};
/** Plus long, ce n'est plus une frappe seule. */
export const MAX_CUT_SEC = 2.5;

export function decideCut(heard: number[], classes: string[], measured: Op1SoundFamily, seconds: number): Verdict {
  const share = Math.max(...heard), best = classes[heard.indexOf(share)] as SampleType, rule = CUT[best];
  const said = `découpe, l'IA entend « ${best} » (${Math.round(share * 100)} %), mesure « ${measured} »`;
  return rule && share >= rule.least && rule.measured.includes(measured) && seconds <= MAX_CUT_SEC
    ? { type: best, confidence: share, details: said } : { review: said };
}

export async function readHearing(file: string): Promise<Hearing> {
  const raw = JSON.parse(await fs.readFile(file, 'utf8')) as Hearing & { schemaVersion?: number };
  const size = raw.classes?.length;
  if (raw.schemaVersion !== 1 || !size || !raw.sounds || Object.values(raw.sounds).some((p) => p.length !== size || !p.every(Number.isFinite))) {
    throw new Error(`Avis de l'IA illisible : ${file}`);
  }
  return raw;
}

/**
 * Abréviations des boîtes à rythmes (`606ch`, `13HHO`, `SN2_DNC`). Trop courtes
 * pour faire foi seules : elles ne servent qu'ici, où l'IA doit les confirmer.
 * `KK17` n'y est pas : certains kits numérotent leurs sons AA, BB… KK.
 */
const SHORT: [RegExp, SampleType][] = [
  [/(?<![a-z])(?:hho|hhc|hhp|ch|oh|hh[a-z]{0,2}|hat[a-z]?)(?![a-z])/, 'hihat'],
  [/(?<![a-z])(?:sn|sna|snr[a-z]?|snares?drums?|snrs|rimsd|rs)(?![a-z])/, 'snare'],
  [/(?<![a-z])(?:cr|cy|cymb|crsh|rd|[a-z]*cymb)(?![a-z])/, 'cymbal'],
  [/(?<![a-z])(?:bd[a-z]?|[a-z]*bd|bassdrums?)(?![a-z])/, 'kick'],
  [/(?<![a-z])(?:cp|clps?|hc|[a-z]*clap[a-z]?)(?![a-z])/, 'clap'],
  [/(?<![a-z])(?:tamb|cb|cow|cga?|bng|tm|lt|mt|ht|cabs?|mar|shk|shkr|timb[a-z]*)(?![a-z])/, 'percussion'],
];

function wordIn(text: string): SampleType | undefined {
  const sure = sourceTypeFromName(text);
  if (sure) return sure;
  const found = new Set(SHORT.filter(([pattern]) => pattern.test(readableName(text))).map(([, type]) => type));
  return found.size === 1 ? [...found][0] : undefined;
}

/** « Drums & Percussion », « Synthesized Drums » : un fourre-tout ne prouve rien. */
const CATCH_ALL = /(?<!bass |snare |tom |kick )drums|percussion ?(?:&|and|et)|(?:&|and|et) ?perc|kits?\b/i;

/** Le mot du fabricant : dans le nom du son, sinon dans le dossier le plus proche qui ne nomme qu'une famille. */
export function vendorWord(relative: string): SampleType | undefined {
  const parts = relative.split(/[\\/]/);
  const stem = parts.pop()!.replace(/\.[^.]+$/, '');
  const own = wordIn(stem);
  if (own) return own;
  for (const folder of parts.reverse()) {
    const type = CATCH_ALL.test(folder) ? undefined : wordIn(folder);
    if (type) return type;
  }
  return undefined;
}

export function decide(relative: string, hearing: Hearing, sha: string): Verdict | undefined {
  const heard = hearing.sounds[sha];
  if (!heard) return undefined;
  const top = heard.indexOf(Math.max(...heard));
  const best = hearing.classes[top] as SampleType;
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  // Une découpe se décide avec sa mesure (`decideCut`), jamais avec le nom de sa boucle.
  if (CUT_NAME.test(path.basename(relative))) return { review: `découpe sans mesure, l'IA entend « ${best} » (${percent(heard[top])})` };
  const said = vendorWord(relative);
  if (said === 'loop' || said === 'multi-sound') return undefined;
  if (said) {
    const share = heard[hearing.classes.indexOf(SHELF[said] ?? said)] ?? 0;
    if (share >= MIN_AGREEMENT) return { type: said, confidence: share, details: `nom « ${said} » confirmé par l'IA (${percent(share)})` };
    return { review: `le nom dit « ${said} », l'IA entend « ${best} » (${percent(heard[top])})` };
  }
  const needed = hearing.alone ? hearing.alone[best] ?? Infinity : NEVER_ALONE.has(best) ? Infinity : ALONE;
  if (heard[top] >= needed) return { type: best, confidence: heard[top], details: `nom muet, IA sûre (${percent(heard[top])})` };
  return { review: `nom muet, l'IA hésite : « ${best} » (${percent(heard[top])})` };
}

/** Chemin du son dans le lot reçu, pour lire aussi les dossiers du fabricant. */
export const receivedPath = (root: string, file: string) => path.relative(root, file).replace(/\\/g, '/').replace(/^00_RECEPTION\//, '');
