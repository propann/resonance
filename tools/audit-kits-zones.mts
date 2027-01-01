#!/usr/bin/env node
/**
 * QUALIFICATION kit par kit des packs AZ enregistrés — lecture seule stricte
 * (mission Vibe 2 : réparation de l'audit N77, fermeture du contrôle N76 ;
 *  contre-recettes 45a085d / a99e476 : N77, N86, N37).
 *
 * Ce que l'outil fait, dans l'ordre, SANS ÉCRIRE DANS LE STOCK :
 *   1. lit le .pack.json réellement stocké (jamais la fabrique, jamais un
 *      rebuild) — JSON corrompu → kit invalide ; le schéma est validé AVANT
 *      toute itération (N77 : pads=null ne crashe plus, il invalide) ;
 *   2. IDENTITÉ explicite unique (N77) : nom interne == nom de fichier,
 *      convention sélectionnée par nom EXACT (jamais le premier kit de la
 *      table), rôles embarqués comparés au sidecar ;
 *   3. pour chaque pad : CONFINEMENT RÉEL (N37) — résolution realpath de
 *      chaque composant, liens symboliques et jonctions compris, refus de
 *      tout ce qui s'échappe de la racine ; existence, SHA-256, DÉCODAGE
 *      PCM réel depuis les MÊMES octets que le hash (contrat single-read
 *      partagé avec la PR #15 : bytes et décodage liés, une seule lecture
 *      par fichier) ; downmix, empreinte PCM normalisée ;
 *   4. mesure chaque source (measureSound + classifySound partagés) : rôle
 *      MESURÉ, jamais cru sur le nom ou le chemin ;
 *   5. matérialise via le pipeline commun injecté (materializePack) en
 *      fournissant sha256Of (E06) : un pad qui déclare sourceSha256 est
 *      vérifié, jamais substitué ;
 *   6. vérifie la pochette par DÉCODAGE STRUCTUREL BORNÉ (N77) : JPEG avec
 *      SOF et EOI, PNG avec IHDR et IEND, WebP avec canvas — dimensions
 *      non nulles, fichier tronqué refusé ;
 *   7. vérifie le .aif ENREGISTRÉ (N77) : l'export livré, pas la recette —
 *      format OG 16 bits mono 44,1 kHz ≤ 12 s, chunk APPL op-1, 24 marqueurs,
 *      marqueurs == fenêtres de la recette matérialisée. Un kit sans .aif
 *      livré n'est JAMAIS « qualite » (recette vérifiable ≠ export testé) ;
 *   8. compare la convention DÉCLARÉE aux mesures (rôles, distinct) ;
 *   9. sort TROIS verdicts distincts — invalide / materialisable / qualite —
 *      et un profil pro/compact/brouillon (jamais « conforme pro » auto).
 *
 * SORTIES (N86) : un rapport est une SORTIE, jamais une écriture dans le
 * stock audité. Cible résolue en chemin réel, refus si elle est dans la
 * racine auditée, refus si le fichier existe déjà (pack, source, index ou
 * alias — un rapport n'écrase rien), création exclusive (flag wx) :
 * l'écrasement d'un pack par un rapport est IMPOSSIBLE.
 *
 * Code retour : 0 tout qualifie · 2 au moins un invalide · 3 aucun invalide
 * mais au moins un kit sous « qualite » · 4 aucun kit trouvé (jamais un
 * succès) · 1 erreur d'usage (y compris rapport refusé).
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
import {
  readOp1PatchMeta,
  sanitizeOp1Name,
  secondsToDrumMarker,
  OP1_SAMPLE_RATE,
  OP1_MAX_DRUM_SEC,
} from '../src/services/hardware/op1og';
import { measureSound, classifySound } from '../src/services/op1KitPlacement';
import {
  normalizedPcmBytes,
  qualifyKit,
  type KitQualificationResult,
  type QualiPad,
  type KitAifDelivery,
} from '../src/services/kitQualification';

const args = process.argv.slice(2);
const root = args[0];
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : null;
const mdIdx = args.indexOf('--md');
const mdOut = mdIdx >= 0 ? args[mdIdx + 1] : null;
const kitIdx = args.indexOf('--kit');
const kitFilter = kitIdx >= 0 ? args[kitIdx + 1] : null;

function usage(): never {
  console.error('usage: npx tsx tools/audit-kits-zones.mts <bibliothèque> [--json rapport.json] [--md rapport.md] [--kit AZ_X_KIT]');
  process.exit(1);
}

if (!root || !fs.existsSync(root)) usage();

const OUT_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';
const outDir = path.join(root, OUT_DIR);

// N37 — la racine RÉELLE : tous les confinements comparent les chemins
// RÉSOLUS (liens symboliques et jonctions compris). Un test purement
// lexical laisse passer un lien vers l'extérieur : c'était le défaut.
const rootReal = fs.realpathSync(root);

/** Garde lexicographique du contrat (séparateurs, traversée, absolus). */
function confinedLexical(rel: string): boolean {
  if (typeof rel !== 'string' || !rel) return false;
  if (rel.includes('\\') || rel.includes('..') || /^([a-zA-Z]:|\/)/.test(rel)) return false;
  const resolved = path.resolve(root, rel);
  return resolved === root || resolved.startsWith(root + path.sep);
}

/** Confinement RÉEL (N37) : chaque composant est résolu, liens compris.
 *  Un fichier ABSENT reste confiné si son dossier parent résolu l'est —
 *  « absent » et « non confiné » sont deux défauts différents. */
function confinedReal(rel: string): boolean {
  if (!confinedLexical(rel)) return false;
  const abs = path.join(root, rel);
  let resolved: string;
  try {
    resolved = fs.realpathSync(abs);
  } catch {
    try {
      resolved = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
    } catch {
      return false; // même le dossier parent est inatteignable
    }
  }
  return resolved === rootReal || resolved.startsWith(rootReal + path.sep);
}

// ---- N77 : décodage structurel BORNÉ des pochettes --------------------------
// Un fichier d'image n'est pas validé sur sa signature : sa STRUCTURE est
// parcourue en entier (borné), ses dimensions lues, et la marque de FIN est
// exigée — un fichier tronqué est refusé, quoi que dise son nom.

interface ImageVerdict {
  valid: boolean;
  width: number;
  height: number;
  format: string;
  reason: string | null;
}

const BOUNDED_SCAN = 65536;

function invalidImage(format: string, reason: string): ImageVerdict {
  return { valid: false, width: 0, height: 0, format, reason };
}

function decodeJpegStructure(bytes: Uint8Array): ImageVerdict {
  const format = 'jpeg';
  let off = 2; // après SOI
  let width = 0;
  let height = 0;
  let scans = 0;
  while (off + 4 <= bytes.length && scans++ < BOUNDED_SCAN) {
    if (bytes[off] !== 0xff) return invalidImage(format, 'structure JPEG cassée (octet non-marqueur)');
    const marker = bytes[off + 1];
    if (marker === 0xd9) {
      // EOI trouvé : le fichier est complet.
      if (!width || !height) return invalidImage(format, 'dimensions absentes (pas de SOF)');
      if (width < 1 || height < 1) return invalidImage(format, 'dimensions nulles');
      return { valid: true, width, height, format, reason: null };
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      off += 2; // marqueurs sans charge utile
      continue;
    }
    const len = (bytes[off + 2] << 8) | bytes[off + 3];
    if (len < 2 || off + 2 + len > bytes.length) return invalidImage(format, 'JPEG tronqué (marqueur coupé)');
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // SOF : hauteur puis largeur en gros-boutiste.
      height = (bytes[off + 5] << 8) | bytes[off + 6];
      width = (bytes[off + 7] << 8) | bytes[off + 8];
    }
    if (marker === 0xda) {
      // SOS : les données entropiques suivnent — chercher EOI directement.
      off += 2 + len;
      let found = -1;
      for (let i = off; i + 1 < bytes.length && i < off + BOUNDED_SCAN * 8; i++) {
        if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) {
          found = i;
          break;
        }
      }
      if (found < 0) return invalidImage(format, 'JPEG tronqué (pas d’EOI après les données)');
      if (!width || !height) return invalidImage(format, 'dimensions absentes (pas de SOF)');
      if (width < 1 || height < 1) return invalidImage(format, 'dimensions nulles');
      return { valid: true, width, height, format, reason: null };
    }
    off += 2 + len;
  }
  return invalidImage(format, 'JPEG tronqué (pas d’EOI)');
}

function decodePngStructure(bytes: Uint8Array): ImageVerdict {
  const format = 'png';
  if (bytes.length < 8 + 8 + 13 + 4) return invalidImage(format, 'PNG tronqué (IHDR absent)');
  if (bytes[8 + 4] !== 0x49 || bytes[8 + 5] !== 0x48 || bytes[8 + 6] !== 0x44 || bytes[8 + 7] !== 0x52) {
    return invalidImage(format, 'PNG sans IHDR');
  }
  const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
  const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
  if (width < 1 || height < 1) return invalidImage(format, `dimensions nulles (${width}×${height})`);
  // Marche des chunks jusqu'à IEND : borné par la taille réelle du fichier.
  let off = 8;
  let hops = 0;
  while (off + 12 <= bytes.length && hops++ < BOUNDED_SCAN) {
    const len = (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    if (type === 'IEND') return { valid: true, width, height, format, reason: null };
    if (len < 0 || off + 12 + len > bytes.length) return invalidImage(format, 'PNG tronqué (chunk coupé, pas d’IEND)');
    off += 12 + len;
  }
  return invalidImage(format, 'PNG tronqué (pas d’IEND)');
}

function decodeWebpStructure(bytes: Uint8Array): ImageVerdict {
  const format = 'webp';
  if (bytes.length < 16) return invalidImage(format, 'WebP tronqué');
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'RIFF'
    || String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) !== 'WEBP') {
    return invalidImage(format, 'conteneur RIFF/WEBP absent');
  }
  let off = 12;
  let hops = 0;
  while (off + 8 <= bytes.length && hops++ < BOUNDED_SCAN) {
    const type = String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);
    const len = bytes[off + 4] | (bytes[off + 5] << 8) | (bytes[off + 6] << 16) | (bytes[off + 7] << 24);
    if (type === 'VP8X' && off + 8 + 10 <= bytes.length) {
      const width = 1 + (bytes[off + 12] | (bytes[off + 13] << 8) | (bytes[off + 14] << 16));
      const height = 1 + (bytes[off + 15] | (bytes[off + 16] << 8) | (bytes[off + 17] << 16));
      if (width < 1 || height < 1) return invalidImage(format, 'dimensions nulles');
      return { valid: true, width, height, format, reason: null };
    }
    if (type === 'VP8 ' && off + 8 + 10 <= bytes.length) {
      const width = bytes[off + 14] | (bytes[off + 15] << 8);
      const height = bytes[off + 16] | (bytes[off + 17] << 8);
      if (width < 1 || height < 1) return invalidImage(format, 'dimensions nulles');
      return { valid: true, width, height, format, reason: null };
    }
    if (type === 'VP8L' && off + 8 + 5 <= bytes.length && bytes[off + 8] === 0x2f) {
      const bits = bytes[off + 9] | (bytes[off + 10] << 8) | (bytes[off + 11] << 16) | (bytes[off + 12] << 24);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width < 1 || height < 1) return invalidImage(format, 'dimensions nulles');
      return { valid: true, width, height, format, reason: null };
    }
    off += 8 + len + (len % 2);
  }
  return invalidImage(format, 'WebP sans image (pas de VP8/VP8L/VP8X)');
}

/** Décode la structure d'une pochette (borné, sans bibliothèque externe). */
function decodeImageStructure(bytes: Uint8Array): ImageVerdict {
  if (bytes.length < 16) return invalidImage('?', 'fichier trop court (moins de 16 octets)');
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return decodeJpegStructure(bytes);
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return decodePngStructure(bytes);
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return decodeWebpStructure(bytes);
  return invalidImage('?', 'signature JPEG/PNG/WebP absente');
}

// ---- N77 : intégrité structurelle du .aif (le SSND doit être ENTIER) -------
// Un AIF coupé en deux garde un chunk APPL intact : ses marqueurs disent
// la vérité mais l'AUDIO est absent. La marche IFF vérifie que le SSND
// existe, tient dans le fichier et couvre exactement les frames déclarées.
function verifyAifSoundData(bytes: Buffer, frames: number, channels: number): string | null {
  if (bytes.length < 12) return 'AIF tronqué (moins de 12 octets)';
  if (bytes.toString('ascii', 0, 4) !== 'FORM') return 'AIF : chunk FORM absent';
  const formType = bytes.toString('ascii', 8, 12);
  if (formType !== 'AIFF' && formType !== 'AIFC') return `AIF : type « ${formType} » ≠ AIFF`;
  let off = 12;
  let hops = 0;
  let ssnd: { off: number; size: number } | null = null;
  while (off + 8 <= bytes.length && hops++ < BOUNDED_SCAN) {
    const size = bytes.readUInt32BE(off + 4);
    if (off + 8 + size > bytes.length) return `AIF tronqué : chunk « ${bytes.toString('ascii', off, off + 4)} » coupé`;
    if (bytes.toString('ascii', off, off + 4) === 'SSND') {
      ssnd = { off, size };
      break; // SSND est le dernier chunk utile (données brutes ensuite)
    }
    off += 8 + size + (size % 2);
  }
  if (!ssnd) return 'AIF : chunk SSND absent';
  if (ssnd.size < 8) return 'AIF : SSND vide (pas de données audio)';
  const dataBytes = ssnd.size - 8; // offset + blockSize
  const expected = frames * channels * 2; // 16 bits
  if (dataBytes + 8 + ssnd.off > bytes.length) return 'AIF tronqué : SSND coupé avant la fin';
  if (dataBytes < expected) return `AIF tronqué : ${dataBytes} octets audio < ${expected} attendus (${frames} frames)`;
  return null;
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

  // N37 : le pack lui-même doit vivre RÉELLEMENT dans la racine (un pack
  // aliasé depuis l'extérieur n'est pas un pack du stock).
  if (!confinedReal(`${OUT_DIR}/${file}`)) {
    const result = qualifyKit({
      kit: name,
      packReadError: `pack non confiné dans la racine (résolution réelle) : ${file}`,
      schemaProblems: [],
      identityProblems: [],
      packFormat: {},
      pads: [],
      conventionDeclared: null,
      cover: null,
      truncatedPads: [],
      missingSources: [],
      aif: null,
    });
    results.push(result);
    continue;
  }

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

  // ---- N77 : identité explicite unique -------------------------------------
  // Nom interne == nom de fichier ; convention par nom EXACT (jamais le
  // premier kit) ; rôles embarqués comparés au sidecar.
  const identityProblems: string[] = [];
  if (pack && !packReadError && pack.name !== name) {
    identityProblems.push(`identité divergente : nom interne « ${String(pack.name)} » ≠ fichier « ${name} »`);
  }

  // Convention sidecar : sélection par nom EXACT, repli premier kit interdit.
  // (Le chemin relatif est reconstruit avec des `/` — path.relative produirait
  // des séparateurs natifs que le contrat de confinement refuse.)
  let sidecarKit: { name?: string; rows?: Record<string, number>; distinct?: number } | null = null;
  try {
    const convRel = `${OUT_DIR}/${name}.convention-pads.json`;
    if (confinedReal(convRel)) {
      const conv = JSON.parse(await fsp.readFile(path.join(root, convRel), 'utf8')) as {
        kits?: { name?: string; rows?: Record<string, number>; distinct?: number }[];
      };
      if (Array.isArray(conv.kits)) {
        sidecarKit = conv.kits.find((k) => k?.name === name) ?? null;
        if (!sidecarKit && conv.kits.length > 0) {
          identityProblems.push(`convention-pads.json : aucun kit nommé « ${name} » (le repli sur le premier kit est interdit)`);
        }
      }
    }
  } catch {
    sidecarKit = null; // sidecar illisible : la convention embarquée servira
  }
  // Rôles embarqués ET sidecar doivent raconter la même histoire.
  if (sidecarKit?.rows && pack?.convention?.rows) {
    const roles = Object.keys(pack.convention.rows);
    for (const role of roles) {
      if (sidecarKit.rows[role] !== pack.convention.rows[role]) {
        identityProblems.push(
          `rôles divergents « ${role} » : embarqué ${String(pack.convention.rows[role])} ≠ sidecar ${String(sidecarKit.rows[role])}`
        );
      }
    }
  }

  // ---- lecture unique vérifiée (contrat single-read, PR #15) ----------------
  // Bytes et décodage LIÉS : un fichier est lu UNE fois, le SHA se calcule
  // sur CES octets, le décodage décode CES octets. Une modification entre
  // le hash et le décodage est impossible par construction.
  const readOnceCache = new Map<string, { bytes: Buffer; sha256: string } | null>();
  const readOnce = async (rel: string): Promise<{ bytes: Buffer; sha256: string } | null> => {
    if (readOnceCache.has(rel)) return readOnceCache.get(rel)!;
    let entry: { bytes: Buffer; sha256: string } | null = null;
    try {
      if (!confinedReal(rel)) throw new Error('non confiné');
      const bytes = await fsp.readFile(path.join(root, rel));
      entry = { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
    } catch {
      entry = null;
    }
    readOnceCache.set(rel, entry);
    return entry;
  };
  const decodedCache = new Map<string, DecodedWav | null>();
  const loadPcm = async (rel: string): Promise<DecodedWav | null> => {
    if (decodedCache.has(rel)) return decodedCache.get(rel)!;
    const entry = await readOnce(rel);
    const wav = entry ? decodeWav(entry.bytes) : null;
    decodedCache.set(rel, wav);
    return wav;
  };

  // ---- 3+4 : chaque pad ----------------------------------------------------
  // N77 : l'itération ne démarre que si chaque pad est un OBJET — un pads
  // null ne crashe plus, il invalide (validatePack l'a déjà signalé). Les
  // défauts de schéma n'empêchent pas de relever les pads bien formés.
  const pads: QualiPad[] = [];
  const padsIterable =
    !!pack && Array.isArray(pack.pads) && pack.pads.every((p) => !!p && typeof p === 'object');
  if (padsIterable) {
    for (const pad of pack.pads) {
      const rel = pad?.source ?? '';
      const conf = confinedReal(rel);
      const entry = conf ? await readOnce(rel) : null;
      const exists = !!entry;
      const sha256: string | null = entry?.sha256 ?? null;
      const wav: DecodedWav | null = entry ? decodeWav(entry.bytes) : null;
      let fingerprint: string | null = null;
      let measurement: ReturnType<typeof measureSound> | null = null;
      let family: ReturnType<typeof classifySound> | null = null;
      let flatTop = false;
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
      pads.push({
        pad: pad.pad,
        source: rel,
        confined: conf,
        exists,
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
  }

  // ---- 5. Matérialisation lecture seule + sha256Of (E06, contrat PR #15) ---
  let truncatedPads: number[] = [];
  let missingSources: string[] = [];
  let recipeWindows: Map<number, [number, number]> | null = null;
  if (pack && !schemaProblems.length) {
    try {
      const mat = await materializePack(
        pack,
        async (rel) => {
          const wav = await loadPcm(rel);
          if (!wav) throw new Error('indécodable : ' + rel);
          return asAudioBuffer({ channels: wav.channels, sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
        },
        createBuffer,
        undefined, // resolveByHash : pas de manifeste dans l'audit kits
        // Contrat single-read : le SHA vient des MÊMES octets que le décodage.
        async (rel) => (await readOnce(rel))?.sha256 ?? null
      );
      truncatedPads = mat.truncatedPads;
      missingSources = mat.missing;
      recipeWindows = new Map(
        mat.slices.map((s) => {
          const idx = Number(s.id.replace('pad-', ''));
          return [idx, [s.startSec, s.endSec] as [number, number]];
        })
      );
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

  // ---- 6. Pochette : décodage structurel réel (N77) ------------------------
  const coverRel = pack?.cover ?? `${PACK_COVERS_DIR}/${name}.jpg`;
  const cover: { declared: string | null; exists: boolean; validImage: boolean } = {
    declared: coverRel,
    exists: false,
    validImage: false,
  };
  if (confinedReal(coverRel)) {
    const entry = await readOnce(coverRel);
    if (entry) {
      cover.exists = true;
      const verdict = decodeImageStructure(new Uint8Array(entry.bytes));
      cover.validImage = verdict.valid;
    }
  }

  // ---- 7. Le .aif ENREGISTRÉ : l'export livré (N77) ------------------------
  // La recette est vérifiable en mémoire ; l'export livré, lui, doit être
  // présent et conforme pour prétendre à « qualite ». Jamais de verdict
  // « qualifié » sur un export absent.
  const aif: KitAifDelivery = { exists: false, rel: null, problems: [], matchesRecipe: null };
  const aifCandidates = [...new Set([pack?.name, name])].filter((n): n is string => typeof n === 'string' && /^[A-Za-z0-9_-]+$/.test(n));
  for (const candidate of aifCandidates) {
    const rel = `${OUT_DIR}/${candidate}.aif`;
    if (!confinedReal(rel)) continue;
    const entry = await readOnce(rel);
    if (!entry) continue;
    aif.exists = true;
    aif.rel = rel;
    const meta = readOp1PatchMeta(entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength) as ArrayBuffer);
    if (!meta.conforms) {
      aif.problems.push(
        `AIF livré non conforme OG : ${meta.sampleRate} Hz, ${meta.bits} bits, ${meta.channels} canal(aux), APPL op-1 ${meta.json ? 'présent' : 'absent'}${meta.error ? ' — ' + meta.error : ''}`
      );
    }
    // N77 : l'audio livré doit être ENTIER — un APPL intact ne suffit pas.
    const soundProblem = verifyAifSoundData(entry.bytes, meta.frames || 0, meta.channels || 1);
    if (soundProblem) aif.problems.push(`AIF livré : ${soundProblem}`);
    if (meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) {
      aif.problems.push(`AIF livré : durée ${meta.durationSec.toFixed(2)} s > ${OP1_MAX_DRUM_SEC} s`);
    }
    const json = meta.json as Record<string, unknown> | null;
    if (!json || json.type !== 'drum') {
      aif.problems.push(`AIF livré : type APPL = ${String(json?.type)}, attendu « drum »`);
    } else if (!Array.isArray(json.start) || !Array.isArray(json.end) || (json.start as unknown[]).length !== 24 || (json.end as unknown[]).length !== 24) {
      aif.problems.push(`AIF livré : marqueurs ${(json.start as unknown[])?.length ?? 0}/${(json.end as unknown[])?.length ?? 0} au lieu de 24`);
    } else if (recipeWindows) {
      // Correspondance à la recette : les marqueurs livrés doivent être les
      // fenêtres EXACTES de la matérialisation (entiers déterministes).
      const start = json.start as number[];
      const end = json.end as number[];
      const mismatch: number[] = [];
      for (let i = 0; i < 24; i++) {
        const window = recipeWindows.get(i + 1);
        if (!window) continue;
        if (secondsToDrumMarker(window[0]) !== start[i] || secondsToDrumMarker(window[1]) !== end[i]) {
          mismatch.push(i + 1);
        }
      }
      if (mismatch.length) {
        aif.problems.push(`AIF livré : marqueurs ≠ recette aux pads ${mismatch.join(', ')}`);
        aif.matchesRecipe = false;
      } else {
        aif.matchesRecipe = true;
      }
      const expectedName = sanitizeOp1Name(String(pack?.name ?? name));
      if (json.name !== expectedName) {
        aif.problems.push(`AIF livré : nom « ${String(json.name)} » ≠ attendu « ${expectedName} »`);
      }
    }
    break; // premier candidat existant : un seul export par kit
  }

  // ---- 8. Convention déclarée (sidecar exact, sinon embarquée) -------------
  let conventionDeclared: { roles: Record<string, number>; distinct: number | null } | null = null;
  if (sidecarKit?.rows) {
    conventionDeclared = { roles: sidecarKit.rows, distinct: sidecarKit.distinct ?? null };
  } else if (pack?.convention?.rows) {
    // Repli : la convention embarquée du pack (v2) porte les rôles, jamais
    // le compte distinct — celui-ci ne se lit que dans la table déposée.
    conventionDeclared = { roles: pack.convention.rows, distinct: null };
  }

  const result = qualifyKit({
    kit: name,
    packReadError,
    schemaProblems,
    identityProblems,
    packFormat,
    pads,
    conventionDeclared,
    cover,
    truncatedPads,
    missingSources,
    aif,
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
    `${verdictMark} ${r.kit} — ${r.verdict} (profil ${r.profile}) · ${r.decodable}/24 décodables · ${r.audible}/24 audibles · ${r.distinctPcm} PCM distincts · ancrages ${r.anchors.filter((a) => a.ok).length}/6 · pochette ${r.cover?.exists ? (r.cover.validImage ? 'ok' : 'CORROMPUE') : 'absente'} · aif ${r.aif?.exists ? (r.aif.problems.length ? 'DÉFAILLANT' : 'vérifié') : 'absent'}`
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

/**
 * N86 — un rapport est une SORTIE hors stock. La cible est résolue en chemin
 * RÉEL (alias compris) : refus si elle vit dans la racine auditée, refus si
 * quoi que ce soit y existe déjà (lien pendant compris), création exclusive
 * (wx). Écraser un pack, une source, un index ou n'importe quel fichier par
 * un rapport est IMPOSSIBLE — même via un alias.
 */
async function writeReport(target: string, content: string): Promise<void> {
  const dir = path.dirname(target);
  const base = path.basename(target);
  let realDir: string;
  try {
    realDir = fs.realpathSync(dir);
  } catch {
    console.error(`RAPPORT REFUSÉ — répertoire de rapport inexistant : ${dir}`);
    process.exit(1);
  }
  const realTarget = path.join(realDir, base);
  const inStock = realTarget === rootReal || realTarget.startsWith(rootReal + path.sep);
  if (inStock) {
    console.error(`RAPPORT REFUSÉ — ${target} est DANS le stock audité (${root}) : les rapports vivent hors du stock.`);
    process.exit(1);
  }
  try {
    // lstat ne suit PAS les liens : un alias vers un fichier existant (ou un
    // lien pendant) est vu pour ce qu'il est — un fichier déjà présent.
    fs.lstatSync(realTarget);
    console.error(`RAPPORT REFUSÉ — ${target} existe déjà : un rapport n'écrase jamais un fichier existant.`);
    process.exit(1);
  } catch {
    // rien à cet emplacement : création exclusive possible
  }
  try {
    await fsp.writeFile(realTarget, content, { flag: 'wx', encoding: 'utf8' });
  } catch (e) {
    console.error(`RAPPORT REFUSÉ — écriture impossible : ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
  console.log(`rapport : ${realTarget}`);
}

if (jsonOut) await writeReport(jsonOut, JSON.stringify(payload, null, 2));
if (mdOut) {
  const lines: string[] = [
    `# Rapport de qualification des kits — ${new Date().toISOString()}`,
    '',
    `Outil : \`tools/audit-kits-zones.mts\` (lecture seule stricte). Racine auditée : \`${path.basename(root)}\`.`,
    '',
    `**${results.length} kits** : ${qualite} qualite · ${materialisable} materialisable · ${invalid} invalide.`,
    '',
    '| Kit | Verdict | Profil | Décodables | Audibles | PCM distincts | Ancrages | Pochette | AIF | Problèmes |',
    '|---|---|---|---:|---:|---:|---:|---|---|---:|',
  ];
  for (const r of results) {
    lines.push(
      `| ${r.kit} | ${r.verdict} | ${r.profile} | ${r.decodable}/24 | ${r.audible}/24 | ${r.distinctPcm} | ${r.anchors.filter((a) => a.ok).length}/6 | ${r.cover?.exists ? (r.cover.validImage ? 'ok' : 'corrompue') : 'absente'} | ${r.aif?.exists ? (r.aif.problems.length ? 'défaillant' : 'vérifié') : 'absent'} | ${r.problems.length} |`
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
  await writeReport(mdOut, lines.join('\n'));
}

void OP1_SAMPLE_RATE;
process.exit(invalid > 0 ? 2 : results.length === 0 ? 4 : qualite === results.length ? 0 : 3);
