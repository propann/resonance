#!/usr/bin/env node
/**
 * Audit kit par kit des packs AZ prêts pour l'OP-1.
 *
 * Pour chaque `AZ_*_KIT.pack.json` de la bibliothèque, vérifie :
 *   1. 24 pads remplis (aucun pad vide, numéros 1..24) ;
 *   2. chaque source existe bien sur disque ;
 *   3. chaque pad est dans sa zone (famille déclarée par le dossier de la
 *      bibliothèque == PAD_SUGGESTED_FAMILY[pad]) — les remplissages par
 *      famille voisine (zone épuisée) sont listés ;
 *   4. la table de convention livrée == pads de rôles (kick=1, snare=4,
 *      clap=6, chat=8, ohat=10, tom=12) ;
 *   5. une pochette existe dans covers/.
 *
 * Usage :
 *   npx tsx tools/audit-kits-zones.mts "C:\MaMusique"
 *   npx tsx tools/audit-kits-zones.mts "C:\MaMusique" --json rapport.json
 */
import * as fsp from 'node:fs/promises';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PAD_SUGGESTED_FAMILY, ROLE_PADS, CONVENTION_ROLES, type Op1SoundFamily } from '../src/services/op1KitPlacement';
import { decodeWav, downmixMono } from './wav-node.mts';
import { createHash } from 'node:crypto';

const args = process.argv.slice(2);
const root = args[0];
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
if (!root) {
  console.error('usage: npx tsx tools/audit-kits-zones.mts <bibliothèque> [--json rapport.json]');
  process.exit(1);
}

const OUT_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';
const COVERS_DIR = path.join(OUT_DIR, 'covers');

/** Dossier de la bibliothèque triée → famille de zone (même table que la fabrique). */
function familyFromFolder(rel: string): Op1SoundFamily {
  const parts = rel.split('/');
  const base = (parts[parts.length - 2] ?? '').toUpperCase();
  if (base.includes('KICK')) return 'grave';
  if (base.includes('SNARE')) return 'grave-médium';
  if (base.includes('CLAP')) return 'médium bruité';
  if (base.includes('HAT')) return 'aigu court';
  if (base.includes('CYMBAL') || base.includes('CRASH') || base.includes('RIDE')) return 'aigu long';
  if (base.includes('PERC')) return 'perc';
  if (base.includes('808') || base.includes('BASS')) return 'grave';
  if (base.includes('LOOP')) return 'aigu long';
  if (base.includes('VOCAL') || base.includes('FX') || base.includes('MELODIC') || base.includes('TEXTURE')) return 'aigu long';
  return 'perc';
}

interface KitReport {
  name: string;
  ok: boolean;
  problems: string[];
  zoneFallbacks: { pad: number; want: string; got: string }[];
  roles: Record<string, number>;
  distinct: number | null;
  cover: boolean;
}

const outDir = path.join(root, OUT_DIR);
const coversDir = path.join(root, COVERS_DIR);
const covers = new Set(fs.existsSync(coversDir) ? fs.readdirSync(coversDir).map((f) => f.toLowerCase().replace(/ \(\d+\)\.(jpg|png)$/i, '.$1')) : []);

const packFiles = fs.readdirSync(outDir).filter((f) => /^AZ_.*_KIT\.pack\.json$/i.test(f)).sort();
const reports: KitReport[] = [];

for (const file of packFiles) {
  const name = file.replace(/\.pack\.json$/i, '');
  const problems: string[] = [];
  const zoneFallbacks: KitReport['zoneFallbacks'] = [];
  // N77 : un pack illisible ou sans schéma est refusé, pas accepté.
  let pack: { name?: string; pads?: { pad: number; source?: string }[] } | null = null;
  try {
    pack = JSON.parse(await fsp.readFile(path.join(outDir, file), 'utf8'));
  } catch {
    problems.push('pack.json illisible');
  }
  if (pack) {
    if (pack.name !== name) problems.push(`schéma: name=${pack.name} ≠ fichier ${name}`);
    if (!Array.isArray(pack.pads)) problems.push('schéma: pads[] absent');
  }
  const pads: { pad: number; source?: string }[] = pack?.pads ?? [];

  if (pads.length !== 24) problems.push(`${pads.length} pads (24 attendus)`);
  const padNums = pads.map((p) => p.pad).sort((a, b) => a - b);
  if (padNums.some((p, i) => p !== i + 1)) problems.push('numéros de pads non 1..24');
  if (pads.some((p) => !p.source)) problems.push('pad sans source');

  // N77/DK05 : chaque source doit exister, se décoder en vrai WAV, et le PCM
  // décodé doit être distinct d'un pad à l'autre (24 pads sur le même PCM = refus).
  const pcmHashes = new Set<string>();
  for (const p of pads) {
    if (!p.source) continue;
    const abs = path.join(root, p.source);
    if (!fs.existsSync(abs)) {
      problems.push(`pad ${p.pad}: source absente ${p.source}`);
      continue;
    }
    let pcm: string | null = null;
    try {
      const wav = decodeWav(await fsp.readFile(abs));
      if (!wav) throw new Error('non décodable');
      const mono = downmixMono(wav);
      pcm = createHash('sha256').update(Buffer.from(mono.buffer as ArrayBuffer)).digest('hex');
    } catch {
      problems.push(`pad ${p.pad}: source non décodable (faux WAV ?) ${p.source}`);
      continue;
    }
    pcmHashes.add(pcm);
    const fam = familyFromFolder(p.source);
    const want = PAD_SUGGESTED_FAMILY[p.pad - 1];
    if (fam !== want) zoneFallbacks.push({ pad: p.pad, want, got: fam });
  }
  if (pads.length === 24 && pcmHashes.size < 6) {
    problems.push(`PCM distincts: ${pcmHashes.size}/24 (minimum 6 sources réelles — 24 pads sur le même PCM = refus)`);
  }

  // Table de convention livrée avec le kit.
  let roles: Record<string, number> = {};
  let distinct: number | null = null;
  try {
    const conv = JSON.parse(await fsp.readFile(path.join(outDir, file.replace(/\.pack\.json$/i, '.convention-pads.json')), 'utf8'));
    const kit = conv.kits?.find((k: { name?: string }) => k.name === name) ?? conv.kits?.[0];
    roles = kit?.rows ?? {};
    distinct = kit?.distinct ?? null;
    for (const role of CONVENTION_ROLES) {
      if ((roles[role] ?? 0) !== ROLE_PADS[role]) problems.push(`convention ${role}=${roles[role] ?? 0} (attendu ${ROLE_PADS[role]})`);
    }
  } catch {
    problems.push('convention-pads.json illisible');
  }

  // N77/DK05 : la pochette doit exister ET avoir un vrai magic number image.
  const coverName = [name.toLowerCase() + '.jpg', name.toLowerCase() + '.png'].find((c) => covers.has(c));
  let cover = false;
  if (!coverName) {
    problems.push('pochette manquante');
  } else {
    try {
      const head = await fsp.readFile(path.join(coversDir, coverName));
      const isJpeg = head[0] === 0xff && head[1] === 0xd8;
      const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      if (!isJpeg && !isPng) problems.push(`pochette invalide (pas une vraie image JPEG/PNG): ${coverName}`);
      else cover = true;
    } catch {
      problems.push('pochette illisible');
    }
  }

  reports.push({ name, ok: problems.length === 0, problems, zoneFallbacks, roles, distinct, cover });
}

let ko = 0;
for (const r of reports) {
  const zoneNote = r.zoneFallbacks.length ? `, zones ${24 - r.zoneFallbacks.length}/24 exactes (fallback: ${r.zoneFallbacks.map((z) => `pad${z.pad}:${z.got}≠${z.want}`).join(', ')})` : ', zones 24/24';
  const roleNote = CONVENTION_ROLES.every((role) => r.roles[role] === ROLE_PADS[role]) ? 'rôles OK' : `rôles ${JSON.stringify(r.roles)}`;
  console.log(`${r.ok ? '✓' : '✘'} ${r.name} — 24 pads, ${roleNote}, distinct=${r.distinct ?? '?'}, pochette ${r.cover ? 'ok' : 'NON'}${zoneNote}`);
  for (const p of r.problems) console.log(`    ✘ ${p}`);
  if (!r.ok) ko++;
}
console.log(`\n${reports.length} kits audités — ${reports.length - ko} conformes, ${ko} à corriger.`);
if (jsonOut) {
  await fsp.writeFile(jsonOut, JSON.stringify({ at: new Date().toISOString(), root, kits: reports }, null, 2), 'utf8');
  console.log(`rapport JSON: ${jsonOut}`);
}
process.exit(ko === 0 ? 0 : 2);
