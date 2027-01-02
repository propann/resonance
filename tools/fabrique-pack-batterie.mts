/**
 * LA FABRIQUE DE PACKS BATTERIE — les packs de données, pas le son.
 *
 * Un pack, c'est un fichier JSON (`<KIT>.pack.json`) qui dit quel son de la
 * bibliothèque va sur quel pad de l'OP-1, avec quel gain — quelques ko, pas ~1 Mo
 * de .aif. Le son n'est fabriqué qu'au transfert : `--machine` matérialise le
 * pack à la volée (composite 12 s → .aif) et l'envoie sur la machine.
 *
 * Pour chaque pack nommé (les AZ_*_KIT), la fabrique choisit un pool de
 * one-shots dans les familles de dossiers (filtré par préfixe de pack), mesure
 * chaque son avec le port DSP de l'app, place les 24 pads par la mesure (les 6
 * lignes du séquenceur sur leurs pads documentés ROLE_PADS, le reste de bas en
 * haut) — et **remplit toujours les 24 pads** : un pad sans son pointe sur la
 * tranche d'un autre pad (convention firmware), en prenant la famille visée
 * par le pad, en rotation.
 * rôles de la convention sur leurs pads documentés, le reste du grave à l'aigu)
 * et écrit le pack + sa table `convention-pads.json`.
 *
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique"                 # essai à blanc
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply         # écrit les .pack.json (+ convention)
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply --aif   # matérialise aussi les .aif
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply --batterie --sortie <dossier>   # kits de batterie seuls, écrits ailleurs
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --check         # vérifie les packs (structure + matérialisation)
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply --machine F:   # matérialise et pousse sur l'OP-1
 *
 * `--avis <avis.json>` (écrit par `avis-tri.py`) : l'IA écarte les sons qui ne sont pas de la bonne famille.
 *
 * Rien n'est écrit sans --apply. Le transfert vers la machine relit chaque
 * source, matérialise, vérifie le .aif (44,1 kHz/16/mono/APPL op-1, 24 marqueurs,
 * budget 12 s) puis copie vers drum/user + conventions/.
 */

import { MAX_GAIN_DB, TARGET_LUFS_ONE_SHOT } from '../src/services/audioTargets';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { calculateAudioMetrics, CUT_NAME, sourceTypeFromName } from '../src/services/audioAnalyzer';
import { drumKind, measureAudioBuffer, planOp1Slots, type CreateBuffer } from '../src/services/op1Composite';
import {
  OP1_MARKER_END,
  OP1_MARKER_FACTOR,
  OP1_MAX_DRUM_SEC,
  OP1_SAMPLE_RATE,
  readOp1PatchMeta,
} from '../src/services/hardware/op1og';
import {
  coverFileName,
  coverRelPath,
  materializePack,
  PACK_COVERS_DIR,
  packConventionTable,
  packFileName,
  packFromSlices,
  validatePack,
  type Op1PackFile,
} from '../src/services/op1Pack';
import { classifySound, CONVENTION_ROLES, KIND_TYPE, PAD_KIND, ROLE_FAMILIES, type DrumKind, type Op1SoundFamily, type SoundMeasurement } from '../src/services/op1KitPlacement';
import { COMFORT_SEC, hitProblem, measureHit, soundsAlike, type Hit } from '../src/services/hitQuality';
import { compressPunch, PUNCH_PRESET } from '../src/services/punchCompressor';
import type { SampleItem } from '../src/types/sample';
import { asAudioBuffer, decodeWav, downmixMono, type DecodedWav } from './wav-node.mts';
import { readManifest, SNAPSHOT_REL, withLibraryLock } from './library-safety.mts';

// ---- les packs ---------------------------------------------------------------

/** Un kit de batterie : rien que de la batterie, autant de sons que de pads de chaque sorte (`PAD_KIND`). */
const FAMILIES: Array<[folder: string, quota: number]> = [
  ['01_ONE_SHOTS/01_DRUMS/01_KICKS', 4],
  ['01_ONE_SHOTS/01_DRUMS/02_SNARES', 3],
  ['01_ONE_SHOTS/01_DRUMS/04_CLAPS', 3],
  ['01_ONE_SHOTS/01_DRUMS/03_HATS', 5],
  ['01_ONE_SHOTS/01_DRUMS/05_CYMBALS', 3],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 6],
];

// Les familles ci-dessous ne font PAS des kits de batterie : l'application les
// range à part (« Avec instruments, voix, effets ou boucles »).

/** Familles guitare/riffs : boucles mélodiques en tête. */
const GUITAR_FAMILIES: Array<[folder: string, quota: number]> = [
  ['02_LOOPS/02_MELODIC_LOOPS', 12],
  ['01_ONE_SHOTS/02_BASS_808', 4],
  ['01_ONE_SHOTS/01_DRUMS/01_KICKS', 2],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
  ['01_ONE_SHOTS/03_MELODIC', 2],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 2],
];

/** Familles piano/claviers : boucles mélodiques en tête. */
const PIANO_FAMILIES: Array<[folder: string, quota: number]> = [
  ['02_LOOPS/02_MELODIC_LOOPS', 14],
  ['01_ONE_SHOTS/03_MELODIC', 4],
  ['01_ONE_SHOTS/02_BASS_808', 2],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 2],
];

const BASS_FAMILIES: Array<[folder: string, quota: number]> = [
  ['01_ONE_SHOTS/01_DRUMS/01_KICKS', 3],
  ['01_ONE_SHOTS/01_DRUMS/02_SNARES', 2],
  ['01_ONE_SHOTS/01_DRUMS/03_HATS', 2],
  ['01_ONE_SHOTS/01_DRUMS/04_CLAPS', 1],
  ['01_ONE_SHOTS/01_DRUMS/05_CYMBALS', 1],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
  ['01_ONE_SHOTS/02_BASS_808', 13],
];

interface KitDef {
  name: string;
  /** Style affiché dans la gamme et la liste des pochettes. */
  style: string;
  pack: RegExp | null;
  families: Array<[folder: string, quota: number]>;
  /** Batterie jouée : les séries club/EDM sont écartées, leurs titres trompent (« BodyRock », « Netherworld »). */
  live?: true;
  /** Sons parents, utilisables quand ceux du style manquent : une vraie batterie pour un kit rock ou jazz. */
  kin?: RegExp;
}
/** Batteries enregistrées en vrai, d'après le nom du son ou de son pack. */
const REAL_DRUMS = /yamaha.?9000|jazz.?funk.?kit|acoustic|snares_?o(n|ff)|rock_beat/i;
/** Séries club : le style y est un titre de morceau, pas un genre. */
const CLUB_SERIES = /electroshock|essential_club|electro_essent|dirty_electro|dance_explosio|(^|_)V(EC|EH|EE|ES|FH|TDS|TS|DE|DX|MH|DUB|VE|FOB)\d*(_|$)/i;

/** Familles orchestral/BO : boucles cinématiques en tête. */
const ORCH_FAMILIES: Array<[folder: string, quota: number]> = [
  ['02_LOOPS/02_MELODIC_LOOPS', 10],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 6],
  ['01_ONE_SHOTS/03_MELODIC', 4],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
  ['01_ONE_SHOTS/01_DRUMS/05_CYMBALS', 2],
];

/** Familles gospel : boucles de voix/choir en tête. */
const GOSPEL_FAMILIES: Array<[folder: string, quota: number]> = [
  ['02_LOOPS/03_VOCAL_LOOPS', 10],
  ['01_ONE_SHOTS/04_VOCALS', 8],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 4],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
];

/** Familles pour un kit ambient / textures : boucles de textures en tête. */
const TEXTURES_FAMILIES: Array<[folder: string, quota: number]> = [
  ['02_LOOPS/04_TEXTURES', 12],
  ['01_ONE_SHOTS/03_MELODIC', 6],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 4],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 2],
];

/** Familles pour un kit voix : chops de voix + fx, peu de fûts. */
const VOX_FAMILIES: Array<[folder: string, quota: number]> = [
  ['01_ONE_SHOTS/04_VOCALS', 12],
  ['01_ONE_SHOTS/05_FX_TEXTURES', 6],
  ['01_ONE_SHOTS/01_DRUMS/01_KICKS', 2],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 4],
];

/** Familles pour un kit FX/design sonore : risers, sweeps, impacts, textures. */
const FX_FAMILIES: Array<[folder: string, quota: number]> = [
  ['01_ONE_SHOTS/05_FX_TEXTURES', 14],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 4],
  ['01_ONE_SHOTS/01_DRUMS/05_CYMBALS', 2],
  ['01_ONE_SHOTS/03_MELODIC', 4],
];

// La gamme : un kit par style, cohérent de l'un à l'autre (mêmes familles de pads,
// sélection par style). Ce sont les futurs produits — on remplace les kits "vendor".
// La gamme : un ou plusieurs kits par style, cohérents (mêmes familles de pads,
// sélection par style/série). Variantes là où la matière sonore le permet.
const KIT_DEFS: KitDef[] = [
  // --- Trap / 808 / hip-hop ---
  { name: 'AZ_808_KIT', style: 'Trap / 808', pack: /(^|_)808|trap|drill/i, families: FAMILIES },
  { name: 'AZ_HIPHOP_KIT', style: 'Hip-hop boom-bap', pack: /(hip.?hop|boom.?bap|_VTS)/i, families: FAMILIES },
  { name: 'AZ_LOFI_KIT', style: 'Lo-fi', pack: /(lofi|lo.?fi|chill)/i, families: FAMILIES, kin: REAL_DRUMS },
  // --- House / tech house / disco ---
  { name: 'AZ_HOUSE_KIT', style: 'House', pack: /(_VEH1|house)/i, families: FAMILIES },
  { name: 'AZ_HOUSE2_KIT', style: 'House (variante)', pack: /(_VEH2|_VEH3|disco house)/i, families: FAMILIES },
  { name: 'AZ_TECH_HOUSE_KIT', style: 'Tech house / minimal', pack: /(_VMH|tech.?house|minimal)/i, families: FAMILIES },
  { name: 'AZ_DISCO_KIT', style: 'Disco / funk', pack: /(disco|funk|soul)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  { name: 'AZ_FUTURE_HOUSE_KIT', style: 'Future house', pack: /(VFH|future.?house)/i, families: FAMILIES },
  // --- Électro / techno (grosse matière : variantes par série) ---
  { name: 'AZ_ELECTRO_KIT', style: 'Électro', pack: /(electro|_VDE)/i, families: FAMILIES },
  { name: 'AZ_ELECTRO_CLUB_KIT', style: 'Électro club', pack: /(_VEE|electro.?essent)/i, families: FAMILIES },
  { name: 'AZ_TECHNO_KIT', style: 'Techno', pack: /(_VEC1|_VEC2|techno|rave)/i, families: FAMILIES },
  { name: 'AZ_TECHNO2_KIT', style: 'Hard techno', pack: /(_VEC3|_VEC4|hardtek|schranz)/i, families: FAMILIES },
  { name: 'AZ_ACID_KIT', style: 'Acid', pack: /(acid|_VEC2|drumbrute)/i, families: FAMILIES },
  { name: 'AZ_INDUSTRIAL_KIT', style: 'Industriel / EBM', pack: /(industrial|_EBM|_VFX|noise|distort)/i, families: FAMILIES },
  // --- Bass / dubstep moderne / dnb / breaks ---
  { name: 'AZ_BASS_KIT', style: 'Bass / 808 tenus', pack: /(^|_)(bass|sub|low)/i, families: BASS_FAMILIES },
  { name: 'AZ_SUB_KIT', style: 'Sub bass', pack: /(^|_)sub(_|$)|VUB/i, families: BASS_FAMILIES },
  { name: 'AZ_DUBSTEP_KIT', style: 'Dubstep moderne', pack: /(dubstep|_VDUB|brostep|riddim)/i, families: FAMILIES },
  { name: 'AZ_DNB_KIT', style: 'Drum’n’bass / breaks', pack: /(jungle|dnb|drum.?n.?bass|break|amen)/i, families: FAMILIES, kin: REAL_DRUMS },
  // --- Dub / reggae / latin / garage ---
  { name: 'AZ_AMBIENT_KIT', style: 'Ambient / cinématique', pack: /(atmo|ambient|cinematic|drone|pad|texture)/i, families: TEXTURES_FAMILIES },
  { name: 'AZ_LATIN_KIT', style: 'Latin', pack: /(latin|moomba|dembow|reggaeton|dancehall)/i, families: FAMILIES, live: true },
  { name: 'AZ_REGGAE_KIT', style: 'Reggae / dancehall (one drop)', pack: /(reggae|dancehall|dembow|one.?drop|steppers|skank)/i, families: FAMILIES, live: true },
  { name: 'AZ_GARAGE_KIT', style: 'Garage / 2-step', pack: /(garage|2.?step|uk.?garage|bassline|swing|shuffle)/i, families: FAMILIES },
  // --- Club / dance / vub ---
  { name: 'AZ_CLUB_KIT', style: 'Club', pack: /(_VES|club.?sounds)/i, families: FAMILIES },
  { name: 'AZ_DANCE_KIT', style: 'Dance / 90s', pack: /(_VTD|VTDS|total.?dance|_VVE)/i, families: FAMILIES },
  { name: 'AZ_VUB_KIT', style: 'UK garage / VUB', pack: /(VUB|_VFO|VFOB)/i, families: FAMILIES },
  // --- 8-bit / Pocket Operator / arcade ---
  { name: 'AZ_CHIP_KIT', style: '8-bit / chiptune', pack: /(gameboy|chiptune|8bit|chip|bleep|blip)/i, families: FAMILIES },
  {
    name: 'AZ_PO_KIT', style: 'Pocket Operator',
    pack: null,
    families: [
      ['03_HARDWARE/Pocket_Operator/PO12', 2],
      ['03_HARDWARE/Pocket_Operator/PO14', 2],
      ['03_HARDWARE/Pocket_Operator/PO16', 2],
      ['03_HARDWARE/Pocket_Operator/PO20', 2],
      ['03_HARDWARE/Pocket_Operator/PO24', 2],
      ['03_HARDWARE/Pocket_Operator/PO28', 2],
      ['03_HARDWARE/Pocket_Operator/PO32', 2],
      ['03_HARDWARE/Pocket_Operator/PO33', 2],
      ['03_HARDWARE/Pocket_Operator/PO35', 2],
      ['03_HARDWARE/Pocket_Operator/PO133', 2],
      ['03_HARDWARE/Pocket_Operator/PO137', 2],
      ['03_HARDWARE/Pocket_Operator/po128', 2],
    ],
  },
  {
    name: 'AZ_SF_KIT', style: 'Arcade / versus',
    pack: /(streetfight|arcade|gameboy|game|8bit|chiptune|bleep|blip|laser|zap|robot|punch|swing|whoosh|alarm|hit)/i,
    families: FAMILIES,
  },
  // --- Voix / FX / jazz / transversal ---
  { name: 'AZ_VOX_KIT', style: 'Vocal chops', pack: /(vocal|vox|chant|chop)/i, families: VOX_FAMILIES },
  { name: 'AZ_FX_KIT', style: 'FX / design sonore', pack: /(riser|sweep|impact|downlifter|texture|atmo)/i, families: FX_FAMILIES },
  { name: 'AZ_JAZZ_KIT', style: 'Jazz acoustique', pack: /(jazz|acoustic|brush|ride|live.?drum)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  { name: 'AZ_ACOUSTIC_KIT', style: 'Acoustic / live', pack: /(acoustic|live|yamaha.?9000)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  // --- Horizons supplémentaires ---
  { name: 'AZ_TRANCE_KIT', style: 'Trance / psytrance', pack: /(trance|psytrance|uplifting)/i, families: FAMILIES },
  { name: 'AZ_METAL_KIT', style: 'Metal', pack: /((?<!perc)metal|double.?pedal|blast|heavy)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  { name: 'AZ_TOMS_KIT', style: 'Percussions monde (toms/congas)', pack: /(toms|conga|bongo|djembe|timbale)/i, families: FAMILIES, live: true },
  { name: 'AZ_PERC_KIT', style: 'Percussions (latines/monde)', pack: /(^|_)(perc|conga|bongo|shaker|tambourine|clave|woodblock|guiro|timbale|jembe|agogo|cowbell|bell)/i, families: FAMILIES },
  { name: 'AZ_BRUSHES_KIT', style: 'Jazz brushes / rim', pack: /((?<!c|be|ka)rim(?!ba)|stick|brush)/i, families: FAMILIES, live: true },
  { name: 'AZ_SALSA_KIT', style: 'Salsa / latin dance', pack: /(cumbia|salsa|bossa|samba|zouk|kuduro|soca|dancehall)/i, families: FAMILIES, live: true },
  { name: 'AZ_CRACKLE_KIT', style: 'Vinyle / crackle', pack: /(vinyl|crackle|tape.?hiss)/i, families: FAMILIES },
  { name: 'AZ_ORCHESTRAL_KIT', style: 'Orchestral / BO', pack: /(orchestral|cinematic|epic|trailer)/i, families: ORCH_FAMILIES },
  { name: 'AZ_GOSPEL_KIT', style: 'Gospel / chœur', pack: /(gospel|choir|hallelujah)/i, families: GOSPEL_FAMILIES },
  { name: 'AZ_GLITCH_KIT', style: 'IDM / glitch expérimental', pack: /(idm|glitch|experimental|braindance)/i, families: FAMILIES },
  { name: 'AZ_DUB_KIT', style: 'Dub / steppers', pack: /(dubby|dubwise|dubber|dub.?chords|dub.?drums|dub.?station|king.?tubby|(^|_)dub(?!step))/i, families: FAMILIES },
  { name: 'AZ_SYNTHWAVE_KIT', style: 'Synthwave / retrowave 80s', pack: /(80s|70s|retro|synthwave|retrowave|neon)/i, families: FAMILIES },
  { name: 'AZ_FUNK_KIT', style: 'Funk / soul', pack: /(funk|soul)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  { name: 'AZ_ROCK_KIT', style: 'Rock / punk live', pack: /(rock|punk|yamaha.?9000)/i, families: FAMILIES, live: true, kin: REAL_DRUMS },
  { name: 'AZ_WORLD_KIT', style: 'World (oriental / indien / tribal)', pack: /(world|tabla|darbouka|doumbek|djembe|tribal|oriental|arabic|indian|balkan)/i, families: FAMILIES, live: true },
  { name: 'AZ_GUITAR_KIT', style: 'Guitare / riffs', pack: /(guitar|riff)/i, families: GUITAR_FAMILIES },
  { name: 'AZ_PIANO_KIT', style: 'Piano / claviers', pack: /(piano|rhodes|wurlitzer|organ|keys|clav)/i, families: PIANO_FAMILIES },
  { name: 'AZ_MIX_KIT', style: 'Best-of transversal', pack: null, families: FAMILIES },
];

// ---- vérification --------------------------------------------------------------

interface PackCheck {
  ok: boolean;
  problems: string[];
  info: {
    name: string;
    bytes: number;
    durationSec: number;
    pads: number;
    conventionRows: Record<string, number>;
    sha256: string;
  };
}

/** Vérifie le .aif matérialisé (conforme OP-1) + la table de convention. */
function verifyMaterialized(aif: Buffer, conventionJson: string | null): PackCheck {
  const problems: string[] = [];
  const ab = aif.buffer.slice(aif.byteOffset, aif.byteOffset + aif.byteLength);
  const meta = readOp1PatchMeta(ab as ArrayBuffer);

  if (!meta.conforms) {
    problems.push(
      `non conforme: ${meta.sampleRate} Hz, ${meta.bits} bits, ${meta.channels} ch, APPL op-1 ${meta.json ? 'présent' : 'absent'}${meta.error ? ' — ' + meta.error : ''}`
    );
  }
  if (meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) problems.push(`durée ${meta.durationSec.toFixed(2)} s > ${OP1_MAX_DRUM_SEC} s`);

  const json = meta.json as Record<string, unknown> | null;
  let pads = 0;
  let timelineSec = 0;
  if (json && Array.isArray(json.start) && Array.isArray(json.end)) {
    const start = json.start as number[];
    const end = json.end as number[];
    pads = Math.min(24, start.length, end.length);
    if (start.length !== 24 || end.length !== 24) problems.push(`marqueurs: ${start.length}/${end.length} au lieu de 24`);
    for (let i = 0; i < pads; i++) {
      if (start[i] < 0 || end[i] < start[i] || end[i] > OP1_MARKER_END) problems.push(`pad ${i + 1}: marqueurs invalides`);
      timelineSec += (end[i] - start[i]) / (OP1_SAMPLE_RATE * OP1_MARKER_FACTOR);
    }
    if (timelineSec > OP1_MAX_DRUM_SEC + 0.02) problems.push(`timeline ${timelineSec.toFixed(2)} s > ${OP1_MAX_DRUM_SEC} s`);
    if ((json.type as string) !== 'drum') problems.push(`type APPL = ${json.type}, attendu "drum"`);
  } else {
    problems.push('pas de tableaux start/end dans le chunk APPL');
  }

  let conventionRows: Record<string, number> = {};
  if (conventionJson) {
    try {
      const table = JSON.parse(conventionJson) as { kits?: Array<{ rows?: Record<string, number> }> };
      conventionRows = table.kits?.[0]?.rows ?? {};
      for (const role of CONVENTION_ROLES) {
        if (!Number.isInteger(conventionRows[role]) || conventionRows[role] < 1 || conventionRows[role] > 24) problems.push(`convention: ligne "${role}" absente`);
      }
    } catch {
      problems.push('convention-pads.json illisible');
    }
  } else {
    problems.push('convention-pads.json manquant');
  }

  return {
    ok: problems.length === 0,
    problems,
    info: {
      name: json ? String(json.name ?? '') : '',
      bytes: aif.length,
      durationSec: meta.durationSec,
      pads,
      conventionRows,
      sha256: createHash('sha256').update(aif).digest('hex').slice(0, 16),
    },
  };
}

/** Tranches distinctes d'un .aif matérialisé (champ `distinct` de la table plugin). */
function distinctOf(aif: Buffer): number {
  const meta = readOp1PatchMeta(aif.buffer.slice(aif.byteOffset, aif.byteOffset + aif.byteLength) as ArrayBuffer);
  const json = meta.json as { start?: number[]; end?: number[] } | null;
  if (!json || !Array.isArray(json.start) || !Array.isArray(json.end)) return 0;
  const seen = new Set<string>();
  for (let i = 0; i < 24; i++) {
    const s = json.start[i] ?? 0;
    const e = json.end[i] ?? 0;
    if (e > s) seen.add(`${s}:${e}`);
  }
  return seen.size;
}

// ---- le build ----------------------------------------------------------------

const nodeCreateBuffer: CreateBuffer = (channels, length, sampleRate) => {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    sampleRate,
    length,
    get duration() {
      return this.length / this.sampleRate;
    },
    numberOfChannels: channels,
    getChannelData: (c: number) => data[Math.min(c, channels - 1)],
  } as unknown as AudioBuffer;
};


async function listWavs(dir: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try {
      entries = await fsp.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (/\.wav$/i.test(e.name)) out.push(full);
    }
  }
  return out.sort();
}

/** Folder of the sorted library → declared sample type (drives zone placement). */
function typeFromFolder(folder: string): import('../src/types/sample').SampleType {
  const base = folder.split('/').pop()?.toUpperCase() ?? '';
  if (base.includes('KICK')) return 'kick';
  if (base.includes('SNARE')) return 'snare';
  if (base.includes('HAT')) return 'hihat';
  if (base.includes('CLAP')) return 'clap';
  if (base.includes('CYMBAL') || base.includes('CRASH') || base.includes('RIDE')) return 'cymbal';
  if (base.includes('PERC')) return 'percussion';
  if (base.includes('808') || base.includes('BASS')) return '808';
  if (base.includes('VOCAL') || base.includes('VOX')) return 'vocal';
  if (base.includes('FX') || base.includes('TEXTURE')) return 'fx';
  if (base.includes('LOOP')) return 'loop';
  if (base.includes('MELODIC') || base.includes('SYNTH') || base.includes('KEY') || base.includes('CHORD')) return 'pad';
  return 'other';
}

/** Charge un son de la bibliothèque comme buffer mono (pour la matérialisation). */
async function loadSource(root: string, rel: string): Promise<AudioBuffer> {
  const wav = decodeWav(await fsp.readFile(path.join(root, rel)));
  if (!wav) throw new Error('WAV non décodable');
  return asAudioBuffer({ channels: [downmixMono(wav)], sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
}

/**
 * E06 : résout un SHA-256 de source en chemin actuel via le manifeste + journal
 * (contentHash / machine.outputSha256). Utilisé comme repli quand le chemin
 * stocké dans un pack a bougé (tri, renommage, dédoublonnage).
 */
/**
 * E06 : SHA-256 des octets reellement presents, calcule par le CLI a chaque
 * ouverture — le chemin existe encore ne prouve pas que c'est le meme son.
 */
function makeShaVerifier(root: string) {
  return async (rel: string): Promise<string | null> => {
    try {
      return createHash('sha256').update(await fsp.readFile(path.join(root, rel))).digest('hex');
    } catch {
      return null;
    }
  };
}

function makeHashResolver(root: string): (sha256: string) => Promise<string | null> {
  let index: Map<string, string> | null = null;
  return async (sha) => {
    if (!index) {
      index = new Map();
      const collect = (entries: unknown[]) => {
        for (const e of entries) {
          if (!e || typeof e !== 'object') continue;
          const entry = e as Record<string, unknown>;
          const m = entry.machine as { outputSha256?: string } | undefined;
          const rel = `${String(entry.path ?? '').replace(/^[/\\]+/, '')}/${String(entry.fileName ?? '')}`;
          const h = (entry.contentHash as string) || m?.outputSha256;
          if (typeof h === 'string' && rel) index!.set(h, rel);
        }
      };
      try { collect(JSON.parse(await fsp.readFile(path.join(root, '_MANIFEST', 'resonance-library.json'), 'utf8')).samples ?? []); } catch { /* absent */ }
      try {
        for (const line of (await fsp.readFile(path.join(root, '_MANIFEST', 'resonance-library.journal.ndjson'), 'utf8')).split('\n').filter(Boolean)) {
          collect([JSON.parse(line)]);
        }
      } catch { /* absent */ }
    }
    return index.get(sha) ?? null;
  };
}

const wavLists = new Map<string, Promise<string[]>>();
const wavsOf = (dir: string) => {
  if (!wavLists.has(dir)) wavLists.set(dir, listWavs(dir));
  return wavLists.get(dir)!;
};

/** Ce que la mesure doit confirmer avant qu'un son de batterie entre dans un kit. */
const MEASURED_OK: Record<DrumKind, Op1SoundFamily[]> = {
  kick: ROLE_FAMILIES.kick, snare: ROLE_FAMILIES.snare, clap: ROLE_FAMILIES.clap, hihat: ROLE_FAMILIES.chat, 'open-hat': ROLE_FAMILIES.ohat,
  cymbal: ['aigu long', 'aigu court', 'médium bruité'], ride: ['aigu long', 'aigu court', 'médium bruité'], crash: ['aigu long', 'aigu court', 'médium bruité'],
  rim: ['grave-médium', 'médium bruité', 'perc', 'aigu court'], tom: ROLE_FAMILIES.tom, shaker: ['aigu court', 'aigu long', 'médium bruité'],
  percussion: ['perc', 'grave', 'grave-médium', 'médium bruité', 'aigu court', 'aigu long'],
};
/** « BD Rock Beat 30 » est un rythme entier, pas un kick. */
const WHOLE_BEAT = /beat(?!box)|break|groove|pattern|(?<![a-z])fills?(?![a-z])/i;
/** Un mot d'instrument, de voix, d'effet ou de boucle dans le nom écarte le son. */
const NOT_A_DRUM = /bass(?!.?drum)|synth|chord|piano|guitar|organ|string|choir|voc|vox|voice|lead|pad(?![a-z])|melod|loop|riff|stab|pluck|slice|multi.?sound|reverse|phrase|words|funkgit|marimba|kalimba|xylo|(^|[^a-z])(rev|fx|sfx|sweep|riser|noise|key|keys)([^a-z]|$)/i;
/** L'IA n'a pas de case pour ces sons : elle a le droit de les entendre sous un nom voisin. */
const HEARD_AS: Partial<Record<DrumKind, string[]>> = {
  rim: ['snare', 'percussion', 'clap'], tom: ['percussion', 'kick'], shaker: ['percussion', 'hihat'], ride: ['cymbal', 'hihat'], crash: ['cymbal', 'hihat'],
};
/** Sans son nommé, ce que la mesure exige d'une percussion ordinaire pour en tenir lieu. */
const STANDS_FOR: Partial<Record<DrumKind, (m: SoundMeasurement) => boolean>> = {
  tom: (m) => m.dominant > 50 && m.dominant < 400, shaker: (m) => m.centroid > 3500, ride: () => true, crash: () => true, rim: (m) => m.ms < 250,
};
/** Touches 17 à 24, libres en usine : faute de percussions du style, au plus deux variantes par rayon. */
const MAX_EXTRA_PER_TYPE = 2;
const MAX_DRUM_SEC = 2.5;

/** Son → étiquettes de la bibliothèque (le nom du pack d'origine), lues une seule fois. */
let labels: Promise<Map<string, string>> | undefined;
const packLabels = (root: string) => (labels ??= fs.existsSync(path.join(root, SNAPSHOT_REL))
  ? readManifest(root).then(({ entries }) => new Map([...entries].flatMap(([key, e]) => (Array.isArray(e.tags) && e.tags.length ? [[key, e.tags.join(' ')] as [string, string]] : []))))
  : Promise.resolve(new Map<string, string>()));

/** Avis de l'IA (`avis-tri.py`) : empreinte du son → probabilité de chaque famille. Facultatif. */
interface Listening { classes: string[]; sounds: Record<string, number[]> }
let listening: Listening | null = null;
/** L'IA entend nettement autre chose que la famille du pad. */
/** Un nom muet (« Oneshots_34 ») n'entre que si l'IA entend d'abord cette famille : le dossier seul ne prouve rien. */
const aiDoubt = (sha: string, types: string[], unnamed: boolean): { veto: boolean; cost: number } => {
  const heard = listening?.sounds[sha];
  if (!heard) return { veto: unnamed && !!listening, cost: 0.5 };
  const own = Math.max(...types.map((type) => heard[listening!.classes.indexOf(type)] ?? 0));
  return { veto: (unnamed && own < Math.max(...heard)) || own < 0.15 && Math.max(...heard) >= 0.6, cost: 1 - own };
};
interface Candidate { item: SampleItem; hit: Hit; measure: SoundMeasurement; style: boolean; named: boolean; cost: number }
/** Sons comparés pour chaque place du kit : on garde les meilleurs, pas les premiers. */
const CHOICES_PER_PAD = 8;

/** Décode, compresse et mesure un son ; null s'il ne convient pas à un pad. */
async function loadItem(root: string, file: string, folder: string): Promise<SampleItem | null> {
  let wav: DecodedWav | null = null;
  let raw: Buffer;
  try {
    raw = await fsp.readFile(file);
    wav = decodeWav(raw);
  } catch {
    return null;
  }
  if (!wav) return null;
  // E06 : empreinte du fichier source, pour retrouver le son même après un
  // déplacement/renommage (repli par hash à la matérialisation).
  const sourceSha256 = createHash('sha256').update(raw).digest('hex');
  // Punch AVANT la mesure : le gain de loudness est calculé sur le son déjà
  // compressé, comme à la matérialisation (même traitement app + CLI).
  const mono = compressPunch(downmixMono(wav), wav.sampleRate, PUNCH_PRESET);
  // Un pad du composite OP-1 tient ~0,5 s : un son dont la tête est
  // silencieuse (reverse cymbal, swell…) serait tronqué à zéro dans le
  // budget 12 s → on l'écarte d'emblée.
  const headFrames = Math.min(mono.length, Math.floor(0.6 * wav.sampleRate));
  let headPeak = 0;
  for (let n = 0; n < headFrames; n++) headPeak = Math.max(headPeak, Math.abs(mono[n]));
  if (headPeak < 0.001) return null;
  const buffer = asAudioBuffer({ channels: [mono], sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
  const loudnessGainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, TARGET_LUFS_ONE_SHOT - calculateAudioMetrics(buffer).lufs));
  const rel = path.relative(root, file).split(path.sep).join('/');
  return {
    id: rel,
    name: path.basename(file, path.extname(file)),
    fileName: path.basename(file),
    originalFileName: path.basename(file),
    // The library folder is the musical intent (01_KICKS, 02_SNARES…):
    // it drives the zone placement, ahead of the raw measurement.
    type: typeFromFolder(folder),
    category: 'one-shot',
    format: 'wav',
    diskPath: rel,
    audioBuffer: buffer,
    loudnessGainDb,
    sourceSha256,
  } as unknown as SampleItem;
}

/**
 * Les 24 sons d'un kit de batterie : 24 sons différents, le nom et la mesure
 * d'accord avec le dossier. Le style d'abord ; s'il manque des sons, d'autres
 * sons de batterie complètent, et leur nombre est annoncé.
 */
async function pickDrums(root: string, def: KitDef): Promise<{ items: SampleItem[]; outside: number; windows: Map<string, [number, number]>; kinds: Map<string, DrumKind> }> {
  const kinds = new Map<string, DrumKind>();
  const extras: Candidate[] = [];
  const items: SampleItem[] = [];
  const contents = new Set<string>();
  const windows = new Map<string, [number, number]>();
  let outside = 0;
  // Le style se lit dans le nom du son ou dans l'étiquette de son pack d'origine.
  const packs = await packLabels(root);
  const inStyle = (file: string) => !def.pack || def.pack.test(path.basename(file)) || def.pack.test(packs.get(path.relative(root, file).split(path.sep).join('/')) ?? '');
  const labelOf = (file: string) => `${path.basename(file)} ${packs.get(path.relative(root, file).split(path.sep).join('/')) ?? ''}`;
  const isKin = (file: string) => !!def.kin?.test(labelOf(file));
  const rank = (file: string) => createHash('sha1').update(`${def.name}|${path.basename(file)}`).digest('hex');
  for (const [folder] of def.families) {
    const type = typeFromFolder(folder);
    const wanted = PAD_KIND.filter((kind) => KIND_TYPE[kind] === type);
    const files = (await wavsOf(path.join(root, folder)))
      .filter((file) => {
        const name = path.basename(file, path.extname(file));
        const said = sourceTypeFromName(name);
        // Hors du style, le nom doit dire la famille : on ne complète pas avec un son inconnu.
        // Une découpe de boucle contient trop souvent deux sons : jamais dans un kit.
        return !CUT_NAME.test(name) && !NOT_A_DRUM.test(name) && !(def.live && CLUB_SERIES.test(name)) && !WHOLE_BEAT.test(name) && (said === type || (!said && !!def.pack && (inStyle(file) || isKin(file))));
      })
      .map((file) => ({ file, exact: inStyle(file), style: inStyle(file) || isKin(file), rank: rank(file) }))
      .sort((a, b) => Number(b.exact) - Number(a.exact) || Number(b.style) - Number(a.style) || (a.rank < b.rank ? -1 : 1));
    const kindOf = new Map(files.map(({ file }) => [file, drumKind({ type, category: 'one-shot', isLoop: false, name: path.basename(file) })!]));
    // Les places précises d'abord (rimshot, toms, ride…), le tout-venant ensuite.
    for (const kind of [...new Set(wanted)].sort((a, b) => Number(a === type) - Number(b === type))) {
      const need = wanted.filter((k) => k === kind).length;
      const standsFor = STANDS_FOR[kind];
      const candidates: Candidate[] = [];
      const listen = async (named: boolean) => {
        const room = candidates.length;
        for (const { file, style } of files) {
          if (kindOf.get(file) !== (named ? kind : type)) continue;
          // Les sons d'un autre style ne servent qu'à compléter.
          const found = candidates.length - room;
          if (found >= need * CHOICES_PER_PAD || (!style && candidates.length >= need * 2)) break;
          const item = await loadItem(root, file, folder);
          if (!item || item.audioBuffer.duration > MAX_DRUM_SEC || contents.has(item.sourceSha256!) || candidates.some((c) => c.item.sourceSha256 === item.sourceSha256)) continue;
          const whole = item.audioBuffer, mono = whole.getChannelData(0);
          const hit = measureHit(mono, whole.sampleRate);
          if (!hit || hitProblem(hit, kind, whole.sampleRate)) continue;
          const doubt = aiDoubt(item.sourceSha256!, HEARD_AS[kind] ?? [type], !sourceTypeFromName(path.basename(file, path.extname(file))));
          if (doubt.veto) continue;
          // La suite juge la partie jouée, sans le silence de tête ni la queue inaudible.
          item.audioBuffer = asAudioBuffer({ channels: [mono.slice(hit.start, hit.end)], sampleRate: whole.sampleRate, bitDepth: 32, codec: 3 });
          const measure = measureAudioBuffer(item.audioBuffer);
          if (measure.peak * 10 ** ((item.loudnessGainDb ?? 0) / 20) < 0.2) continue; // trop faible même après réglage du niveau
          if (!MEASURED_OK[kind].includes(classifySound(measure)) || (!named && !standsFor!(measure))) continue;
          const tooLong = Math.max(0, hit.usefulSec / COMFORT_SEC[kind] - 1);
          candidates.push({ item, hit, measure, style, named, cost: doubt.cost + tooLong });
        }
      };
      await listen(true);
      if (candidates.length < need && standsFor) await listen(false);
      candidates.sort((a, b) => Number(b.named) - Number(a.named) || Number(b.style) - Number(a.style) || a.cost - b.cost);
      const taken: Candidate[] = [];
      const take = (accept: (c: Candidate) => boolean) => {
        for (const c of candidates) if (taken.length < need && !taken.includes(c) && accept(c)) taken.push(c);
      };
      const fresh = (c: Candidate) => !taken.some((t) => soundsAlike(t.measure, c.measure));
      take((c) => c.style && fresh(c));
      if (kind === 'percussion') {
        // Le style du kit passe avant la percussion : une variante de kick du style vaut mieux qu'une conga d'ailleurs.
        for (const c of extras) if (taken.length < need) taken.push(c);
      }
      take(fresh);
      take(() => true);
      for (const c of taken) {
        contents.add(c.item.sourceSha256!);
        items.push(c.item);
        if (!extras.includes(c)) kinds.set(c.item.id, kind);
        windows.set(c.item.id, [c.hit.start / c.item.audioBuffer.sampleRate, c.hit.end / c.item.audioBuffer.sampleRate]);
        if (!c.style) outside++;
      }
      if (type !== 'percussion') {
        const spare = candidates.filter((c) => c.style && c.named && !taken.includes(c) && fresh(c));
        const already = extras.filter((c) => c.item.type === type).length;
        for (const c of spare.slice(0, Math.max(0, MAX_EXTRA_PER_TYPE - already))) { extras.push(c); contents.add(c.item.sourceSha256!); }
      }
    }
  }
  return { items, outside, windows, kinds };
}

async function pickOthers(root: string, def: KitDef): Promise<SampleItem[]> {
  const items: SampleItem[] = [];
  for (const [folder, quota] of def.families) {
    const files = (await wavsOf(path.join(root, folder))).filter((f) => !def.pack || def.pack.test(path.basename(f)));
    for (const file of files.slice(0, quota)) {
      if (items.length >= 24) return items;
      const item = await loadItem(root, file, folder);
      if (item) items.push(item);
    }
  }
  return items;
}

async function buildPack(root: string, def: KitDef): Promise<{ pack: Op1PackFile; sounds: string[]; outside: number }> {
  const drums = def.families === FAMILIES;
  const { items, outside, windows, kinds } = drums ? await pickDrums(root, def) : { items: await pickOthers(root, def), outside: 0, windows: new Map<string, [number, number]>(), kinds: undefined };
  if (drums && items.length < 24) throw new Error(`${items.length}/24 sons de batterie vérifiés : kit non fabriqué`);
  // Un kit « reggae » fait de sons d'autres styles serait un faux nom.
  if (outside > 12) throw new Error(`${24 - outside}/24 sons du style « ${def.style} » : kit non fabriqué`);
  if (items.length < 6) throw new Error(`trop peu de sons pour ${def.name} (${items.length} trouvés, 6 minimum)`);

  const { slots, convention } = planOp1Slots(items, kinds);
  for (const slot of slots) {
    const played = slot.sampleItem && windows.get(slot.sampleItem.id);
    if (played) [slot.sourceStartSec, slot.sourceEndSec] = played;
  }
  const pack = packFromSlices(def.name, slots, convention, PUNCH_PRESET);
  // Pochette : si covers/<NOM>.jpg existe, le pack la référence (format vendeur).
  const coverPath = path.join(root, PACK_COVERS_DIR, coverFileName(def.name));
  if (fs.existsSync(coverPath)) pack.cover = coverRelPath(def.name);
  return { pack, outside, sounds: slots.filter((s) => s.sampleItem?.diskPath).map((s) => s.sampleItem!.diskPath!) };
}

/** Copie un .aif matérialisé + sa convention sur un disque OP-1. */
async function sendToMachine(machineRoot: string, name: string, aif: Buffer, conventionJson: string): Promise<string[]> {
  // Le système de fichiers de l'OP-1 travaille en minuscules : on envoie le
  // .aif et sa convention en minuscules pour un dossier uniforme.
  name = name.toLowerCase();
  const problems: string[] = [];
  const drumUser = path.join(machineRoot, 'drum', 'user');
  if (!fs.existsSync(drumUser)) return [`pas de dossier drum/user sous ${machineRoot}`];
  const conventions = path.join(machineRoot, 'conventions');
  await fsp.mkdir(drumUser, { recursive: true });
  await fsp.mkdir(conventions, { recursive: true });
  const aifName = `${name}.aif`;
  await fsp.writeFile(path.join(drumUser, aifName), aif);
  await fsp.writeFile(path.join(conventions, `${name}.convention-pads.json`), conventionJson, 'utf8');
  const reread = await fsp.readFile(path.join(drumUser, aifName));
  if (reread.length !== aif.length) problems.push(`${aifName}: taille relue ${reread.length} != ${aif.length}`);
  const check = verifyMaterialized(reread, conventionJson);
  if (!check.ok) problems.push(...check.problems.map((p) => `${aifName}: ${p}`));
  return problems;
}

/**
 * Purge de la machine (ordre opérateur) : supprime de `drum/user` tous les
 * .aif qui ne sont PAS des kits AZ (`az_*_kit.aif`) et les conventions
 * correspondantes — les « kits de base » ne doivent plus apparaître.
 * N'active que avec `--machine X: --purge-machine`. Liste tout ce qui est supprimé.
 */
async function purgeMachine(machineRoot: string): Promise<void> {
  const drumUser = path.join(machineRoot, 'drum', 'user');
  const conventions = path.join(machineRoot, 'conventions');
  const keepAif = /^az_[a-z0-9_]+_kit\.aif$/i;
  const keepConv = /^az_[a-z0-9_]+_kit\.convention-pads\.json$/i;
  let removed = 0;
  if (fs.existsSync(drumUser)) {
    for (const f of await fsp.readdir(drumUser)) {
      if (f.toLowerCase().endsWith('.aif') && !keepAif.test(f)) {
        console.log(`    purge machine: drum/user/${f}`);
        await fsp.rm(path.join(drumUser, f));
        removed++;
      }
    }
  }
  if (fs.existsSync(conventions)) {
    for (const f of await fsp.readdir(conventions)) {
      if (f !== 'convention-pads.json' && f.endsWith('.convention-pads.json') && !keepConv.test(f)) {
        console.log(`    purge convention: conventions/${f}`);
        await fsp.rm(path.join(conventions, f));
        removed++;
      }
    }
  }
  console.log(`  purge machine (${machineRoot}): ${removed} fichier(s) supprimé(s) — il ne reste que les kits AZ`);
}

// ---- main --------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const root = path.resolve(args[0] ?? '');
  if (!root || !fs.existsSync(root)) {
    console.error('usage: npx tsx tools/fabrique-pack-batterie.mts <bibliothèque> [--apply] [--aif] [--check] [--kits A,B] [--machine F:]');
    process.exit(2);
  }
  const COVERS_LIST = args.includes('--covers-list');
  if (COVERS_LIST) {
    const coversDir = path.join(root, PACK_COVERS_DIR);
    await fsp.mkdir(coversDir, { recursive: true });
    const lines = KIT_DEFS.map((d) => {
      const jpg = coverFileName(d.name, 'jpg');
      const png = coverFileName(d.name, 'png');
      const hasJpg = fs.existsSync(path.join(coversDir, jpg));
      const hasPng = fs.existsSync(path.join(coversDir, png));
      return `| ${d.name} | covers/${jpg} | covers/${png} | ${hasJpg ? '✅ jpg' : '❌'} | ${hasPng ? '✅ png' : '❌'} |`;
    });
    const md = [
      '# Pochettes à générer — gamme AZ kits batterie',
      '',
      'Format vendeur (docs/POCHETTES-KITS.md) : master **PNG carré, résolution native sRGB ≤ 5 Mo** (3000×3000 pour l’impression si la source le permet, jamais d’upscale), web **JPG 1500×1500 q90 sRGB ≤ 300 Ko**.',
      'Nommage : `AZ_<KIT>.png` / `AZ_<KIT>.jpg` dans `covers/`.',
      '',
      '| Kit | JPG web (1500×1500, ≤300 Ko) | PNG master (carré, rés. native, ≤5 Mo) | JPG | PNG |',
      '|---|---|---|---|---|',
      ...lines,
      '',
      `Total : ${KIT_DEFS.length} kits — ${lines.filter((l) => l.includes('✅ jpg')).length} jpg présents, ${lines.filter((l) => l.includes('✅ png')).length} png présents.`,
      '',
    ];
    // Pochettes reçues (Drive) dont aucun kit ne porte le nom : à créer si le style est retenu.
    const knownJpgs = new Set(KIT_DEFS.map((d) => coverFileName(d.name, 'jpg')));
    const orphans = fs.existsSync(coversDir)
      ? fs.readdirSync(coversDir).filter((f) => /\.jpe?g$/i.test(f) && !knownJpgs.has(f)).sort()
      : [];
    if (orphans.length) {
      md.push(
        '## Pochettes reçues sans kit correspondant (à créer dans la fabrique si le style est retenu)',
        '',
        ...orphans.map((f) => `- covers/${f}`),
        ''
      );
    }
    const mdText = md.join('\n');
    const listPath = path.join(coversDir, 'POCHETTES-A-GENERER.md');
    await fsp.writeFile(listPath, mdText, 'utf8');
    console.log(`liste des pochettes écrite : ${path.relative(root, listPath)} (${KIT_DEFS.length} kits)`);
    // Doc de gamme alignée dans le dépôt : un tableau style -> kits.
    const repoDocs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
    const byStyle = new Map<string, string[]>();
    for (const d of KIT_DEFS) {
      const arr = byStyle.get(d.style) ?? [];
      arr.push(d.name);
      byStyle.set(d.style, arr);
    }
    const gamme = [
      '# Gamme de kits batterie AZ — tous styles',
      '',
      `Généré par \`fabrique-pack-batterie.mts --covers-list\` — ${KIT_DEFS.length} kits, chacun 24 pads, timeline 12,00 s pleine, punch intégré, convention de frappe mesurée.`,
      'Pochettes : voir `docs/POCHETTES-KITS.md` (format vendeur) et `covers/POCHETTES-A-GENERER.md` dans la bibliothèque (statut ✅/❌).',
      '',
      'Les kits de batterie ne contiennent que de la batterie ; état réel de chaque kit : `docs/CONVENTION-KITS.md`.',
      '',
      '| Style | Kits |',
      '|---|---|',
      ...[...byStyle.entries()].map(([style, names]) => `| ${style} | ${names.join(', ')} |`),
      '',
      `Total : ${KIT_DEFS.length} kits.`,
      '',
    ].join('\n');
    await fsp.mkdir(repoDocs, { recursive: true });
    await fsp.writeFile(path.join(repoDocs, 'GAMME-KITS.md'), gamme, 'utf8');
    console.log('doc de gamme écrite : docs/GAMME-KITS.md');
    if (!args.includes('--apply') && !args.includes('--check')) return;
  }
  const APPLY = args.includes('--apply');
  const WANT_AIF = args.includes('--aif');
  const CHECK = args.includes('--check');
  const kitsArg = args.indexOf('--kits');
  const machineArg = args.indexOf('--machine');
  const avisArg = args.indexOf('--avis');
  if (avisArg >= 0) listening = JSON.parse(await fsp.readFile(path.resolve(args[avisArg + 1]), 'utf8')) as Listening;
  const MACHINE = machineArg >= 0 ? path.resolve(args[machineArg + 1]) : null;
  // --sortie : écrire ailleurs, pour écouter les kits avant de toucher à la bibliothèque.
  const sortieArg = args.indexOf('--sortie');
  const SORTIE = sortieArg >= 0 ? path.resolve(args[sortieArg + 1]) : null;
  const outDir = SORTIE ?? path.join(root, '03_HARDWARE', 'OP-1_DRUM_PATCHES');
  const journalPath = SORTIE ? path.join(SORTIE, 'journal.ndjson') : path.join(root, '_MANIFEST', 'fabrique-packs.journal.ndjson');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  const named = kitsArg >= 0
    ? KIT_DEFS.filter((d) => args[kitsArg + 1].split(',').map((s) => s.trim()).includes(d.name))
    : KIT_DEFS;
  const defs = args.includes('--batterie') ? named.filter((d) => d.families === FAMILIES) : named;
  if (defs.length === 0) {
    console.error(`aucun kit connu dans --kits (connus: ${KIT_DEFS.map((d) => d.name).join(', ')})`);
    process.exit(2);
  }

  const PURGE = args.includes('--purge-machine');
  if (PURGE && MACHINE) {
    // E07 : préflight exhaustif AVANT toute mutation de la machine — on
    // génère et vérifie tous les kits en mémoire ; si un seul échoue, AUCUNE
    // purge n'a lieu et la machine reste intacte.
    console.log('préflight (E07) : génération + vérification de tous les kits avant purge…');
    let preFail = 0;
    for (const def of defs) {
      try {
        const { pack } = await buildPack(root, def);
        const mat = await materializePack(pack, (rel) => loadSource(root, rel), nodeCreateBuffer, undefined, makeHashResolver(root), makeShaVerifier(root));
        const aif = Buffer.from(await mat.aif.arrayBuffer());
        const check = verifyMaterialized(aif, packConventionTable(pack, mat.convention, distinctOf(aif)));
        const bad = validatePack(pack).length || !check.ok || mat.missing.length > 0 || !mat.quality.ready;
        if (bad) { preFail++; console.log(`  ✘ préflight ${def.name}`); }
      } catch (err) {
        preFail++;
        console.log(`  ✘ préflight ${def.name} : ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (preFail > 0) {
      console.error(`Préflight échoué (${preFail}/${defs.length} kit(s)) : aucune purge effectuée, machine intacte.`);
      process.exit(1);
    }
    console.log(`  préflight OK (${defs.length}/${defs.length}) — purge autorisée.`);
    await purgeMachine(MACHINE);
  } else if (PURGE) console.log('--purge-machine ignoré sans --machine');

  console.log(`fabrique de packs batterie (données) — ${APPLY ? 'APPLY' : CHECK ? 'VÉRIFICATION' : 'ESSAI À BLANC'} sur ${root}`);
  console.log(`packs écrits dans: ${outDir}${MACHINE ? ` · machine: ${MACHINE}` : ''}\n`);

  let failures = 0;
  const t0 = Date.now();

  // N76 : --check seul ne REGÉNÈRE rien — il lit les packs réellement enregistrés
  // sur disque (section « vérification » en fin de run). La boucle de build ne
  // tourne que si on applique ou pousse sur la machine.
  const buildLoop = APPLY || !!MACHINE;

  for (const def of buildLoop ? defs : []) {
    process.stdout.write(`  ${def.name} … `);
    try {
      const { pack, sounds, outside } = await buildPack(root, def);
      const problems = validatePack(pack);
      const rows = Object.entries(pack.convention.rows).map(([r, p]) => `${r}=${p}`).join(' ');
      console.log(`${pack.pads.length} pads référencés (${sounds.length} sources${outside ? `, ${outside} hors du style` : ''}) — ${problems.length === 0 ? 'pack OK' : 'INVALIDE'}`);
      console.log(`    convention (création): ${rows}`);
      if (problems.length) {
        failures++;
        for (const p of problems) console.log(`    ✘ ${p}`);
        continue;
      }

      // Never publish a data pack before a real successful materialization.
      const needAif = APPLY || !!MACHINE || CHECK;
      let check: PackCheck | null = null;
      if (needAif) {
        const mat = await materializePack(pack, (rel) => loadSource(root, rel), nodeCreateBuffer, undefined, makeHashResolver(root), makeShaVerifier(root));
        const aif = Buffer.from(await mat.aif.arrayBuffer());
        const conventionJson = packConventionTable(pack, mat.convention, distinctOf(aif));
        check = verifyMaterialized(aif, conventionJson);
        console.log(
          `    matérialisé: ${mat.missing.length === 0 ? 'toutes sources ok' : 'sources manquantes: ' + mat.missing.join(', ')}, ${check.info.durationSec.toFixed(2)} s, ${check.info.bytes} o, sha ${check.info.sha256} — ${check.ok ? 'OK' : 'PROBLÈMES'}`
        );
        if (mat.missing.length || !mat.quality.ready || !check.ok) {
          failures++;
          for (const p of [...check.problems, ...mat.quality.problems]) console.log(`    ✘ ${p}`);
          continue;
        }

        if (APPLY) {
          await fsp.mkdir(outDir, { recursive: true });
          // L'ancienne version est gardée, comme dans l'application.
          for (const old of [packFileName(def.name), `${pack.name}.convention-pads.json`, `${pack.name}.aif`]) {
            if (!fs.existsSync(path.join(outDir, old))) continue;
            await fsp.mkdir(path.join(outDir, 'anciens', stamp), { recursive: true });
            await fsp.rename(path.join(outDir, old), path.join(outDir, 'anciens', stamp, old));
          }
          await fsp.writeFile(path.join(outDir, packFileName(def.name)), JSON.stringify(pack, null, 2), 'utf8');
          await fsp.writeFile(
            path.join(outDir, `${pack.name}.convention-pads.json`),
            packConventionTable(pack, mat.convention, distinctOf(aif)),
            'utf8'
          );
          if (WANT_AIF) await fsp.writeFile(path.join(outDir, `${pack.name}.aif`), aif);
          console.log(`    écrit aussi: ${pack.name}.convention-pads.json${WANT_AIF ? ' + .aif matérialisé' : ''}`);
          await fsp.mkdir(path.dirname(journalPath), { recursive: true });
          await fsp.appendFile(
            journalPath,
            JSON.stringify({
              at: new Date().toISOString(),
              kit: pack.name,
              packSha: createHash('sha256').update(JSON.stringify(pack)).digest('hex').slice(0, 16),
              aifSha: check.info.sha256,
              aifBytes: check.info.bytes,
              durationSec: +check.info.durationSec.toFixed(3),
              pads: pack.pads.length,
              convention: check.info.conventionRows,
              sources: pack.pads.map((p) => p.source),
            }) + '\n',
            'utf8'
          );
        }

        if (MACHINE) {
          const machinePack = { ...pack, name: pack.name.toLowerCase() };
          const mat = await materializePack(machinePack, (rel) => loadSource(root, rel), nodeCreateBuffer, undefined, makeHashResolver(root), makeShaVerifier(root));
          const aif = Buffer.from(await mat.aif.arrayBuffer());
          const conventionJson = packConventionTable(machinePack, mat.convention, distinctOf(aif));
          if (mat.missing.length || !mat.quality.ready) throw new Error(`Kit incomplet avant envoi: ${mat.quality.problems.join('; ')}`);
          const problems2 = await sendToMachine(MACHINE, machinePack.name, aif, conventionJson);
          if (problems2.length) {
            failures++;
            for (const p of problems2) console.log(`    ✘ machine: ${p}`);
          } else {
            console.log(`    envoyé sur la machine: ${path.join(MACHINE, 'drum', 'user', pack.name + '.aif')} (+ conventions/)`);
          }
        }
      } else {
        console.log('    (matérialisation sautée — relancer avec --aif, --check ou --machine pour la vérifier)');
      }
    } catch (err) {
      failures++;
      console.log(`ÉCHEC — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (CHECK) {
    console.log('\nvérification des packs de données sur disque :');
    for (const def of defs) {
      const packPath = path.join(outDir, packFileName(def.name));
      try {
        const pack = JSON.parse(await fsp.readFile(packPath, 'utf8')) as Op1PackFile;
        const problems = validatePack(pack);
        const mat = await materializePack(pack, (rel) => loadSource(root, rel), nodeCreateBuffer, undefined, makeHashResolver(root), makeShaVerifier(root));
        const aif = Buffer.from(await mat.aif.arrayBuffer());
        const check = verifyMaterialized(aif, packConventionTable(pack, mat.convention, distinctOf(aif)));
        console.log(
          `  ${def.name}: ${problems.length === 0 && check.ok && !mat.missing.length && mat.quality.ready ? 'OK' : 'PROBLÈMES'} — ${pack.pads.length} pads, matérialisé ${check.info.durationSec.toFixed(2)} s, sha ${check.info.sha256}${mat.missing.length ? `, sources manquantes: ${mat.missing.length}` : ''}`
        );
        for (const p of [...problems, ...check.problems, ...mat.quality.problems]) console.log(`    ✘ ${p}`);
        if (problems.length || !check.ok || mat.missing.length || !mat.quality.ready) failures++;
      } catch (err) {
        failures++;
        console.log(`  ${def.name}: LECTURE IMPOSSIBLE — ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n${defs.length} pack(s) en ${seconds} s — ${failures === 0 ? 'tout est conforme' : failures + ' pack(s) en problème'}`);
  if (!APPLY && !CHECK) console.log("(essai à blanc : rien n'a été écrit — relancer avec --apply, et --machine F: pour pousser sur l'OP-1)");
  process.exit(failures === 0 ? 0 : 1);
}

const writesLibrary = process.argv.includes('--apply') && process.argv[2] && !process.argv[2].startsWith('-');
(writesLibrary && !process.argv.includes('--sortie') ? withLibraryLock(path.resolve(process.argv[2]), 'Fabriquer les kits', main) : main()).catch((err) => {
  console.error(err);
  process.exit(1);
});
