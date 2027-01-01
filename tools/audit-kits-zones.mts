#!/usr/bin/env node
/**
 * QUALIFICATION kit par kit des packs AZ enregistrés — lecture seule stricte
 * (mission Vibe 2 : réparation de l'audit N77, fermeture du contrôle N76).
 *
 * Ce que l'outil fait, dans l'ordre, SANS ÉCRIRE NULLE PART :
 *   1. lit le .pack.json réellement stocké (jamais la fabrique, jamais un
 *      rebuild) — JSON corrompu → kit invalide ;
 *   2. valide le schéma avec le contrat commun (validatePack, lecture seule) ;
 *   3. pour chaque pad : confinement du chemin dans la racine (contrat +
 *      résolution réelle), existence, SHA-256 du fichier, DÉCODAGE PCM réel
 *      (le décodeur partagé refuse un fichier texte nommé .wav), downmix,
 *      empreinte PCM normalisée (kitQualification.normalizedPcmBytes) ;
 *   4. mesure chaque source (measureSound + classifySound partagés) : rôle
 *      MESURÉ, jamais cru sur le nom ou le chemin ;
 *   5. matérialise via le pipeline commun injecté (materializePack, lecture
 *      seule) : composite OG 12 s, marqueurs, pads tronqués, silence, crêtes
 *      et DC par pad dans le composite ;
 *   6. vérifie la pochette référencée (octets JPEG/PNG, pas seulement le nom) ;
 *   7. compare la convention DÉCLARÉE aux mesures (rôles, distinct) ;
 *   8. sort TROIS verdicts distincts — invalide / materialisable / qualite —
 *      et un profil pro/compact/brouillon (jamais « conforme pro » auto).
 *
 * Code retour : 0 tout qualifie · 2 au moins un invalide · 3 aucun invalide
 * mais au moins un kit sous « qualite » · 4 aucun kit trouvé (jamais un
 * succès) · 1 erreur d'usage.
 *
 * Usage :
 *   npx tsx tools/audit-kits-zones.mts "C:\MaMusique" [--json r.json] [--md r.md] [--kit AZ_X_KIT]
 */
import * as fsp from 'node:fs/promises';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

import { decodeWav, downmixMono, asAudioBuffer, type DecodedWav } from './wav-node.mts';
import {
  validatePack,
  materializePack,
  PACK_COVERS_DIR,
  type Op1PackFile,
} from '../src/services/op1Pack';
import { measureSound, classifySound } from '../src/services/op1KitPlacement';
import {
  normalizedPcmBytes,
  qualifyKit,
  type KitQualificationResult,
  type QualiPad,
} from '../src/services/kitQualification';

const args = process.argv.slice(2);
const root = args[0];
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
const mdIdx = args.indexOf('--md');
const mdOut = mdIdx >= 0 ? args[mdIdx + 1] : null;
const kitIdx = args.indexOf('--kit');
const kitFilter = kitIdx >= 0 ? args[kitIdx + 1] : null;

if (!root || !fs.existsSync(root)) {
  console.error('usage: npx tsx tools/audit-kits-zones.mts <bibliothèque> [--json rapport.json] [--md rapport.md] [--kit AZ_X_KIT]');
  process.exit(1);
}

const OUT_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';
const outDir = path.join(root, OUT_DIR);

/** Un chemin relatif reste-t-il dans la racine après résolution réelle ? */
function confined(rel: string): boolean {
  if (typeof rel !== 'string' || !rel) return false;
  if (rel.includes('\\') || rel.includes('..') || /^([a-zA-Z]:|\/)/.test(rel)) return false;
  const resolved = path.resolve(root, rel);
  return resolved === root || resolved.startsWith(root + path.sep);
}

/** Signature d'image réelle : JPEG (FF D8 FF) ou PNG (89 50 4E 47). */
function validImageBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return jpeg || png;
}

/** Crée un AudioBuffer natif côté Node (double du Web Audio, injecté). */
function createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer {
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
}

const packFiles = fs.existsSync(outDir)
  ? fs.readdirSync(outDir).filter((f) => /^AZ_.*_KIT\.pack\.json$/i.test(f)).sort()
  : [];
const selected = kitFilter ? packFiles.filter((f) => f.replace(/\.pack\.json$/i, '') === kitFilter) : packFiles;

const results: KitQualificationResult[] = [];
const readErrors: { kit: string; error: string }[] = [];

for (const file of selected) {
  const name = file.replace(/\.pack\.json$/i, '');
  const packPath = path.join(outDir, file);

  // 1. Le pack réellement stocké — lecture seule (N76 : jamais la fabrique).
  let pack: Op1PackFile | null = null;
  let packReadError: string | null = null;
  try {
    pack = JSON.parse(await fsp.readFile(packPath, 'utf8')) as Op1PackFile;
  } catch (e) {
    packReadError = e instanceof Error ? e.message : String(e);
  }

  const schemaProblems: string[] = pack ? validatePack(pack) : packReadError ? ['pack illisible'] : [];
  const packFormat = {
    format: pack?.format,
    version: pack?.version,
    target: pack?.target,
  };

  // 3+4. Chaque pad : confinement, existence, SHA, PCM réel, mesure.
  const pads: QualiPad[] = [];
  const decodedCache = new Map<string, DecodedWav | null>();
  const loadPcm = async (rel: string): Promise<DecodedWav | null> => {
    if (decodedCache.has(rel)) return decodedCache.get(rel)!;
    let wav: DecodedWav | null = null;
    try {
      const buf = await fsp.readFile(path.join(root, rel));
      wav = decodeWav(buf);
    } catch {
      wav = null;
    }
    decodedCache.set(rel, wav);
    return wav;
  };

  for (const pad of pack?.pads ?? []) {
    const rel = pad.source ?? '';
    const conf = confined(rel);
    const exists = conf && fs.existsSync(path.join(root, rel));
    let sha256: string | null = null;
    let wav: DecodedWav | null = null;
    let fingerprint: string | null = null;
    let measurement: ReturnType<typeof measureSound> | null = null;
    let family: ReturnType<typeof classifySound> | null = null;
    let flatTop = false;
    if (exists) {
      try {
        sha256 = createHash('sha256').update(await fsp.readFile(path.join(root, rel))).digest('hex');
      } catch {
        sha256 = null;
      }
      wav = await loadPcm(rel);
      if (wav) {
        const mono = downmixMono(wav);
        fingerprint = createHash('sha256').update(normalizedPcmBytes(mono)).digest('hex');
        measurement = measureSound(mono, wav.sampleRate);
        family = classifySound(measurement);
        // Têtes plates : ≥3 échantillons consécutifs à |x| ≥ 0,999 —
        // écrêtage numérique encodé dans la source (le composite limite
        // à -0,5 dBFS, donc l'écrêtage du rendu ne peut pas se produire).
        flatTop = false;
        let run = 0;
        for (let i = 0; i < mono.length; i++) {
          if (Math.abs(mono[i]) >= 0.999) {
            run++;
            if (run >= 3) {
              flatTop = true;
              break;
            }
          } else {
            run = 0;
          }
        }
      }
    }
    pads.push({
      pad: pad.pad,
      source: rel,
      confined: conf,
      exists: !!exists,
      sha256,
      fingerprint,
      decoded: !!wav,
      channels: wav?.channels.length ?? null,
      sampleRate: wav?.sampleRate ?? null,
      durationSec: wav ? wav.channels[0].length / wav.sampleRate : null,
      measurement,
      family,
      gainDb: pad.gainDb ?? 0,
      compositePeak: null,
      compositeDcRatio: null,
      windowSec: null,
      silent: false,
      sourceClip: flatTop,
    });
  }

  // 5. Matérialisation lecture seule : le pipeline commun, injecté.
  let truncatedPads: number[] = [];
  let missingSources: string[] = [];
  if (pack && !schemaProblems.length) {
    try {
      const mat = await materializePack(pack, async (rel) => {
        const wav = await loadPcm(rel);
        if (!wav) throw new Error('indécodable : ' + rel);
        return asAudioBuffer({ channels: wav.channels, sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
      }, createBuffer);
      truncatedPads = mat.truncatedPads;
      missingSources = mat.missing;
      const silentSet = new Set(mat.quality.silentPads);
      const rate = mat.composite.sampleRate;
      const composite = mat.composite;
      for (const slice of mat.slices) {
        const idx = pads.findIndex((p) => p.pad === Number(slice.id.replace('pad-', '')));
        if (idx < 0) continue;
        const start = Math.max(0, Math.round(slice.startSec * rate));
        const end = Math.min(composite.length, Math.round(slice.endSec * rate));
        let peak = 0;
        let sum = 0;
        const ch = composite.getChannelData(0);
        for (let n = start; n < end; n++) {
          const v = ch[n];
          const a = Math.abs(v);
          if (a > peak) peak = a;
          sum += v;
        }
        const frames = Math.max(1, end - start);
        const dcRatio = peak > 0 ? Math.abs(sum / frames) / peak : 0;
        pads[idx].compositePeak = peak;
        pads[idx].compositeDcRatio = dcRatio;
        pads[idx].windowSec = [slice.startSec, slice.endSec];
        pads[idx].silent = silentSet.has(pads[idx].pad);
      }
    } catch (e) {
      // La matérialisation elle-même échoue : problèmes de schéma déjà pris,
      // ici on ne fait que reporter — jamais reconstruire.
      schemaProblems.push(e instanceof Error ? e.message : String(e));
    }
  }

  // 6. Pochette : octets réels, pas seulement présence.
  const coverRel = pack?.cover ?? `${PACK_COVERS_DIR}/${name}.jpg`;
  const coverPath = path.join(root, coverRel);
  const cover: { declared: string | null; exists: boolean; validImage: boolean } = {
    declared: coverRel,
    exists: false,
    validImage: false,
  };
  if (confined(coverRel) && fs.existsSync(coverPath)) {
    cover.exists = true;
    try {
      cover.validImage = validImageBytes(new Uint8Array(await fsp.readFile(coverPath)));
    } catch {
      cover.validImage = false;
    }
  }

  // 7. Convention déclarée : le pack ET la table déposée à côté.
  let conventionDeclared: { roles: Record<string, number>; distinct: number | null } | null = null;
  try {
    const convPath = packPath.replace(/\.pack\.json$/i, '.convention-pads.json');
    const conv = JSON.parse(await fsp.readFile(convPath, 'utf8')) as {
      kits?: { name?: string; rows?: Record<string, number>; distinct?: number }[];
    };
    const kit = conv.kits?.find((k) => k.name === name) ?? conv.kits?.[0];
    if (kit?.rows) conventionDeclared = { roles: kit.rows, distinct: kit.distinct ?? null };
  } catch {
    // Repli : la convention embarquée du pack (v2) porte les rôles, jamais
    // le compte distinct — celui-ci ne se lit que dans la table déposée.
    if (pack?.convention?.rows) {
      conventionDeclared = { roles: pack.convention.rows, distinct: null };
    }
  }

  const result = qualifyKit({
    kit: name,
    packReadError,
    schemaProblems,
    packFormat,
    pads,
    conventionDeclared,
    cover,
    truncatedPads,
    missingSources,
  });
  results.push(result);
}

// ---- Sortie ----------------------------------------------------------------
let invalid = 0;
let materialisable = 0;
let qualite = 0;
for (const r of results) {
  if (r.verdict === 'invalide') invalid++;
  else if (r.verdict === 'materialisable') materialisable++;
  else qualite++;
}

for (const r of results) {
  const verdictMark = r.verdict === 'qualite' ? '✓' : r.verdict === 'materialisable' ? '◐' : '✘';
  console.log(
    `${verdictMark} ${r.kit} — ${r.verdict} (profil ${r.profile}) · ${r.decodable}/24 décodables · ${r.audible}/24 audibles · ${r.distinctPcm} PCM distincts · ancrages ${r.anchors.filter((a) => a.ok).length}/6 · pochette ${r.cover?.exists ? (r.cover.validImage ? 'ok' : 'CORROMPUE') : 'absente'}`
  );
  for (const p of r.problems) console.log(`    ✘ ${p}`);
  for (const w of r.warnings) console.log(`    ⚠ ${w}`);
  for (const o of r.observations) console.log(`    · ${o}`);
}
console.log(
  `\n${results.length} kits qualifiés — ${qualite} qualite, ${materialisable} materialisable, ${invalid} invalide.`
);
if (readErrors.length) console.log(`Erreurs de lecture : ${readErrors.length} (déjà comptées en invalide).`);
if (results.length === 0) {
  console.log('AUCUN KIT TROUVÉ — ce n’est jamais un succès.');
}

const payload = {
  at: new Date().toISOString(),
  tool: 'tools/audit-kits-zones.mts',
  mission: 'Vibe 2 — qualification indépendante (lecture seule)',
  // Racine anonymisée : aucun chemin personnel dans les rapports Git.
  root: path.basename(root),
  counts: { total: results.length, qualite, materialisable, invalid },
  kits: results,
};
if (jsonOut) {
  await fsp.writeFile(jsonOut, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`rapport JSON : ${jsonOut}`);
}
if (mdOut) {
  const lines: string[] = [
    `# Rapport de qualification des kits — ${new Date().toISOString()}`,
    '',
    `Outil : \`tools/audit-kits-zones.mts\` (lecture seule stricte). Racine auditée : \`${path.basename(root)}\`.`,
    '',
    `**${results.length} kits** : ${qualite} qualite · ${materialisable} materialisable · ${invalid} invalide.`,
    '',
    '| Kit | Verdict | Profil | Décodables | Audibles | PCM distincts | Ancrages | Pochette | Problèmes |',
    '|---|---|---|---:|---:|---:|---:|---|---|',
  ];
  for (const r of results) {
    lines.push(
      `| ${r.kit} | ${r.verdict} | ${r.profile} | ${r.decodable}/24 | ${r.audible}/24 | ${r.distinctPcm} | ${r.anchors.filter((a) => a.ok).length}/6 | ${r.cover?.exists ? (r.cover.validImage ? 'ok' : 'corrompue') : 'absente'} | ${r.problems.length} |`
    );
  }
  lines.push('', '## Détail kit par kit', '');
  for (const r of results) {
    lines.push(`### ${r.kit} — ${r.verdict} (profil ${r.profile})`, '');
    if (r.problems.length) lines.push(...r.problems.map((p) => `- ✘ ${p}`));
    if (r.warnings.length) lines.push(...r.warnings.map((w) => `- ⚠ ${w}`));
    if (r.observations.length) lines.push(...r.observations.map((o) => `- · ${o}`));
    if (r.conventionLie.length) lines.push(...r.conventionLie.map((c) => `- ✘ convention : ${c}`));
    lines.push('');
  }
  await fsp.writeFile(mdOut, lines.join('\n'), 'utf8');
  console.log(`rapport Markdown : ${mdOut}`);
}

process.exit(invalid > 0 ? 2 : results.length === 0 ? 4 : qualite === results.length ? 0 : 3);
