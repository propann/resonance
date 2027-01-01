/**
 * Qualification des kits OP-1 Original — tests de la mission Vibe 2
 * (docs/MISSION-VIBE2-QUALIFICATION-KITS-2027-01-01.md §5).
 *
 * ROUGE PUIS VERT : chaque cas de la liste rouge de la mission prouve que
 * l'outil REFUSE. Fixtures 100 % synthétiques — sinusoïdes, bruit
 * déterministe (germe fixe), silence, DC — aucun sample musical, aucun
 * fichier tiers. L'entrée réelle (tools/audit-kits-zones.mts) est testée
 * de bout en bout par spawn sur racines fictives en temporaire.
 *
 * N77 : un pack de 24 pads vers le même WAV texte, une fausse pochette et
 * 19 zones de repli doit être REFUSÉ (exit != 0, verdict invalide).
 * N76 : le contrôle lit le pack réellement stocké — une copie fictive
 * modifiée doit être refusée, sans jamais toucher au stock réel.
 */
import { describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { deflateSync } from 'node:zlib';

import { encodeWav24, decodeWav, asAudioBuffer, type DecodedWav } from '../../tools/wav-node.mts';
import {
  findDuplicates,
  normalizedPcmBytes,
  qualifyKit,
  type QualiPad,
  type KitQualificationInput,
} from './kitQualification';
import { ROLE_PADS } from './op1KitPlacement';
import { materializePack } from './op1Pack';
import { greenSounds, silenceMs, dcMs, tone, FIXTURE_RATE } from '../../tools/kit-quali-fixtures.mts';

const RATE = FIXTURE_RATE;
const TOOL = 'tools/audit-kits-zones.mts';
const PACK_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';
const COVERS_DIR = `${PACK_DIR}/covers`;

/** Écrit un WAV 24 bits mono (encodeur partagé, aucun sample tiers). */
const wavBytes = (pcm: Float32Array): Buffer => encodeWav24([pcm], RATE);

/** CRC-32 (PNG) — table calculée une fois, aucun dépendance externe. */
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Vraie image PNG W×H grise (structure complète : IHDR + IDAT décompressable
 *  + IEND, CRC réels) — le décodeur de l'audit en PRODUIT les pixels. */
function realPngBytes(width = 1, height = 1): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 0; // gris
  // IDAT : scanlines réelles (octet de filtre 0 + W pixels) compressées.
  const raw = Buffer.alloc(height * (1 + width));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width)] = 0; // filtre aucun
    for (let x = 0; x < width; x++) raw[y * (1 + width) + 1 + x] = (x + y) % 256;
  }
  const idat = deflateSync(raw);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** PNG structurellement complet mais SANS IDAT — aucun pixel décodable
 *  (contre-exemple b4d88e6 : structure valide sans image reste invalide). */
function pngWithoutIdat(width = 1, height = 1): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Faux JPEG de signature (20 octets, pas d'image, pas d'EOI) — le contre-exemple
 *  de la contre-recette 45a085d : il doit être REFUSÉ, jamais fixture verte. */
const fakeJpegBytes = (): Buffer => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]);

interface BuildKitOptions {
  sounds?: (Float32Array | null)[];      // null = pad omis
  sources?: string[];                    // chemins relatifs par pad (défaut: son/pad-N.wav)
  packJson?: string | null;              // null = JSON standard ; chaîne = brut (corruption)
  coverBytes?: Buffer | null;            // null = pas de pochette ; Buffer = octets
  conventionRows?: Record<string, number>;
  conventionDistinct?: number | null;
  gainDb?: number;
  extraTrailers?: Record<number, number>; // pad → octets supplémentaires (tailles différentes)
  recordedAif?: boolean;                  // défaut true : écrit le .aif livré (recette app)
  packNameOverride?: string;              // nom interne divergent (contre-exemple N77)
}

/** Materialise le pack (pipeline commun) et écrit le .aif ENREGISTRÉ —
 *  l'export livré tel que la fabrique l'écrirait (N77). Best-effort : les
 *  kits volontairement cassés ne peuvent pas l'être, et c'est attendu. */
async function writeRecordedAif(root: string, packObj: Record<string, unknown>): Promise<void> {
  try {
    const nodeCreateBuffer = (channels: number, length: number, sampleRate: number): AudioBuffer => {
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
    const mat = await materializePack(
      packObj as never,
      async (rel: string) => {
        const wav = decodeWav(await readFile(join(root, rel))) as DecodedWav;
        return asAudioBuffer({ channels: wav.channels, sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
      },
      nodeCreateBuffer
    );
    const bytes = Buffer.from(await mat.aif.arrayBuffer());
    await writeFile(join(root, PACK_DIR, `${String(packObj.name)}.aif`), bytes);
  } catch {
    // kit volontairement cassé : pas d'export possible, l'audit le verra.
  }
}

/** Construit une racine fictive complète avec un kit AZ_GREEN_KIT. */
async function buildKitRoot(opts: BuildKitOptions = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'resonance-quali-'));
  const sounds = opts.sounds ?? greenSounds();
  const sources =
    opts.sources ??
    Array.from({ length: 24 }, (_, i) => `01_ONE_SHOTS/FIXTURES/pad-${String(i + 1).padStart(2, '0')}.wav`);

  for (let i = 0; i < 24; i++) {
    if (!sources[i]) continue;
    const dir = join(root, sources[i], '..');
    await mkdir(dir, { recursive: true });
    const pcm = sounds[i];
    if (pcm == null) continue;
    const bytes = wavBytes(pcm);
    const trailer = opts.extraTrailers?.[i] ?? 0;
    const payload = trailer > 0 ? Buffer.concat([bytes, Buffer.alloc(trailer)]) : bytes;
    await writeFile(join(root, sources[i]), payload);
  }

  await mkdir(join(root, PACK_DIR, 'covers'), { recursive: true });
  await mkdir(join(root, '01_ONE_SHOTS/FIXTURES'), { recursive: true });

  // Pochette par défaut : VRAIE image PNG 1×1 (structure complète) — la
  // contre-recette 45a085d refuse les fixtures « vertes » à base de faux
  // JPEG de signature. `null` explicite pour le cas « pochette absente ».
  const coverData = opts.coverBytes === null ? null : (opts.coverBytes ?? realPngBytes());
  if (coverData) {
    await writeFile(join(root, COVERS_DIR, 'AZ_GREEN_KIT.jpg'), coverData);
  }

  const pads = Array.from({ length: 24 }, (_, i) => ({
    pad: i + 1,
    source: sources[i] ?? `01_ONE_SHOTS/FIXTURES/pad-${i + 1}.wav`,
    gainDb: opts.gainDb ?? 0,
  }));
  const packObj = {
    format: 'resonance-op1-pack',
    version: 2,
    name: opts.packNameOverride ?? 'AZ_GREEN_KIT',
    target: 'op-1-drum-24',
    createdAt: '2027-01-01T00:00:00.000Z',
    loudnessTargetLufs: -18,
    cover: coverData ? `${COVERS_DIR}/AZ_GREEN_KIT.jpg` : undefined,
    convention: {
      rows: opts.conventionRows ?? {
        kick: ROLE_PADS.kick, snare: ROLE_PADS.snare, clap: ROLE_PADS.clap,
        chat: ROLE_PADS.chat, ohat: ROLE_PADS.ohat, tom: ROLE_PADS.tom,
      },
      evidence: {},
      notes: [],
    },
    pads,
  };
  const packJson =
    opts.packJson === undefined || opts.packJson === null
      ? JSON.stringify(packObj)
      : opts.packJson;
  await writeFile(join(root, PACK_DIR, 'AZ_GREEN_KIT.pack.json'), packJson);

  // N77 : le kit livré porte son .aif enregistré (export réel, recette de
  // l'app) SAUF contre-exemple explicite `recordedAif: false`.
  if (opts.recordedAif !== false && (opts.packJson === undefined || opts.packJson === null)) {
    await writeRecordedAif(root, packObj);
  }

  const convPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.convention-pads.json');
  await writeFile(
    convPath,
    JSON.stringify({
      kits: [
        {
          name: 'AZ_GREEN_KIT',
          distinct: opts.conventionDistinct === undefined ? 24 : opts.conventionDistinct,
          rows: packObj.convention.rows,
        },
      ],
    })
  );
  return root;
}

interface RunResult {
  status: number | null;
  kits: { kit: string; verdict: string; profile: string; problems: string[]; warnings: string[] }[];
  report: {
    kits: {
      kit: string;
      verdict: string;
      profile: string;
      problems: string[];
      warnings: string[];
      observations?: string[];
      distinctPcm?: number;
      conventionLie?: string[];
      aif?: { exists: boolean; problems: string[]; matchesRecipe: boolean | null };
    }[];
  } | null;
  stdout: string;
  stderr: string;
}

/** Sans bloquer : chaque test a son propre dossier, plusieurs tournent ensemble. */
const launch = (args: string[]) => new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
  const child = execFile(process.execPath, ['--import', 'tsx', TOOL, ...args], { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 },
    (_error, stdout, stderr) => done({ status: child.exitCode, stdout, stderr }));
});

/** Lance l'outil réel sur une racine fictive — l'entrée de la recette.
 *  N86 : le rapport est une SORTIE hors stock — il vit hors de la racine
 *  auditée, exactement comme l'outil l'exige désormais. */
async function runTool(root: string, extra: string[] = []): Promise<RunResult> {
  const reportDir = await mkdtemp(join(tmpdir(), 'resonance-quali-report-'));
  const reportFile = join(reportDir, 'report.json');
  const r = await launch([root, '--json', reportFile, ...extra]);
  let kits: RunResult['kits'] = [];
  let report: RunResult['report'] = null;
  try {
    const payload = JSON.parse(await readFile(reportFile, 'utf8'));
    kits = payload.kits ?? [];
    report = payload;
  } catch {
    kits = [];
  }
  return { status: r.status, kits, report, stdout: r.stdout, stderr: r.stderr };
}

/** Lance l'outil avec un chemin de rapport IMPOSÉ (contre-exemples N86). */
const runToolRaw = (root: string, reportTarget: string) => launch([root, '--json', reportTarget]);

// ------------------------------------------------------------- tests purs
describe('normalizedPcmBytes — empreinte documentée', () => {
  it('deux contenus identiques → même empreinte, même via des tailles de fichier différentes', async () => {
    const { createHash } = await import('node:crypto');
    const a = new Float32Array([0, 0.5, -0.5, 0.25]);
    const b = new Float32Array([0, 0.5, -0.5, 0.25]); // même contenu, « autre fichier »
    const h1 = createHash('sha256').update(normalizedPcmBytes(a)).digest('hex');
    const h2 = createHash('sha256').update(normalizedPcmBytes(b)).digest('hex');
    expect(h1).toBe(h2);
  });

  it('une variante réelle (gain différent) → empreinte différente', async () => {
    const { createHash } = await import('node:crypto');
    const a = new Float32Array([0, 0.5, -0.5]);
    const b = a.map((x) => x * 0.8);
    const h1 = createHash('sha256').update(normalizedPcmBytes(a)).digest('hex');
    const h2 = createHash('sha256').update(normalizedPcmBytes(b)).digest('hex');
    expect(h1).not.toBe(h2);
  });
});

describe('findDuplicates — alias vs variantes légitimes', () => {
  const pad = (n: number, source: string, fingerprint: string): QualiPad => ({
    pad: n, source, confined: true, exists: true, sha256: 'x', fingerprint,
    decoded: true, channels: 1, sampleRate: RATE, durationSec: 0.1,
    measurement: null, family: 'perc', gainDb: 0, compositePeak: 0.5,
    compositeDcRatio: 0, windowSec: [0, 0.1], silent: false, sourceClip: false,
  });

  it('24 alias de même PCM via des fichiers différents → un groupe pcm-identique', () => {
    const pads = Array.from({ length: 24 }, (_, i) => pad(i + 1, `fichier-${i}.wav`, 'MÊME'));
    const dupes = findDuplicates(pads);
    expect(dupes.some((d) => d.kind === 'pcm-identique' && d.pads.length === 24)).toBe(true);
  });

  it('même source, fenêtres différentes (empreintes différentes) → source-identique, pas pcm-identique', () => {
    const pads = [pad(1, 'src.wav', 'AAA'), pad(2, 'src.wav', 'BBB')];
    const dupes = findDuplicates(pads);
    expect(dupes.some((d) => d.kind === 'source-identique')).toBe(true);
    expect(dupes.some((d) => d.kind === 'pcm-identique')).toBe(false);
  });

  it('deux sources réellement différentes → aucun groupe', () => {
    const pads = [pad(1, 'a.wav', 'AAA'), pad(2, 'b.wav', 'BBB')];
    expect(findDuplicates(pads)).toHaveLength(0);
  });
});

describe('qualifyKit — verdicts du moteur pur', () => {
  const baseInput = (over: Partial<KitQualificationInput> = {}): KitQualificationInput => ({
    kit: 'AZ_T',
    packReadError: null,
    schemaProblems: [],
    identityProblems: [],
    packFormat: { format: 'resonance-op1-pack', version: 2, target: 'op-1-drum-24' },
    pads: [],
    conventionDeclared: null,
    cover: null,
    truncatedPads: [],
    missingSources: [],
    aif: null,
    ...over,
  });

  it('JSON illisible → invalide, profil invalide', () => {
    const r = qualifyKit(baseInput({ packReadError: 'Unexpected token' }));
    expect(r.verdict).toBe('invalide');
    expect(r.profile).toBe('invalide');
  });

  it('cible Field → invalide (aucun Field, OG uniquement)', () => {
    const r = qualifyKit(baseInput({ packFormat: { format: 'resonance-op1-pack', version: 2, target: 'op-1-field' } }));
    expect(r.verdict).toBe('invalide');
    expect(r.problems.some((p) => p.includes('non OG'))).toBe(true);
  });
});

// ------------------------------------------------- tests CLI rouge → vert
describe.concurrent('audit-kits-zones — qualification de bout en bout (fixtures)', () => {
  it('VERT : kit synthétique complet → verdict qualite, profil pro, exit 0', async () => {
    const root = await buildKitRoot();
    try {
      const r = await runTool(root);
      expect(r.status).toBe(0);
      const kit = r.kits[0];
      expect(kit.verdict).toBe('qualite');
      expect(kit.profile).toBe('pro');
      expect(kit.problems).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : 24 pads vers le même WAV texte + fausse pochette → invalide, exit 2', async () => {
    // Le WAV est du texte (indécodable), la pochette n'est pas une image.
    const root = await mkdtemp(join(tmpdir(), 'resonance-n77-'));
    try {
      await mkdir(join(root, PACK_DIR, 'covers'), { recursive: true });
      await mkdir(join(root, '01_ONE_SHOTS/FIXTURES'), { recursive: true });
      const sound = '01_ONE_SHOTS/FIXTURES/not-a-wave.wav';
      await writeFile(join(root, sound), 'not a wave');
      await writeFile(join(root, COVERS_DIR, 'AZ_N77_KIT.jpg'), 'not an image');
      const pads = Array.from({ length: 24 }, (_, i) => ({ pad: i + 1, source: sound }));
      await writeFile(
        join(root, PACK_DIR, 'AZ_N77_KIT.pack.json'),
        JSON.stringify({ format: 'resonance-op1-pack', version: 2, name: 'AZ_N77_KIT', target: 'op-1-drum-24', createdAt: 'x', loudnessTargetLufs: -18, pads, convention: { rows: {}, evidence: {}, notes: [] } })
      );
      await writeFile(
        join(root, PACK_DIR, 'AZ_N77_KIT.convention-pads.json'),
        JSON.stringify({ kits: [{ name: 'AZ_N77_KIT', distinct: 1, rows: { kick: 1, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 } }] })
      );
      const r = await runTool(root);
      expect(r.status).toBe(2);
      const kit = r.kits[0];
      expect(kit.verdict).toBe('invalide');
      expect(kit.problems.some((p) => p.includes('indécodable'))).toBe(true);
      expect(kit.problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('pack JSON corrompu → invalide (N76 : le fichier stocké est lu tel quel)', async () => {
    const root = await buildKitRoot({ packJson: '{"format": "resonance-op1-pack", TRUNCATED' });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('source introuvable → invalide avec pad précis', async () => {
    const sources = Array.from({ length: 24 }, (_, i) =>
      i === 5 ? '01_ONE_SHOTS/FIXTURES/manquant.wav' : `01_ONE_SHOTS/FIXTURES/pad-${String(i + 1).padStart(2, '0')}.wav`
    );
    const sounds = greenSounds();
    sounds[5] = null; // le fichier du pad 6 n'est jamais ecrit
    const root = await buildKitRoot({ sources, sounds });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('pad 6 : source absente'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('chemin qui échappe à la racine (..) → invalide', async () => {
    const sources = Array.from({ length: 24 }, (_, i) =>
      i === 0 ? '../exterieur.wav' : `01_ONE_SHOTS/FIXTURES/pad-${String(i + 1).padStart(2, '0')}.wav`
    );
    const root = await buildKitRoot({ sources });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('non confinée'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('24 alias de même PCM, noms et tailles différents → refus de la certification (pas qualite)', async () => {
    const same = greenSounds()[0];
    const root = await mkdtemp(join(tmpdir(), 'resonance-alias-'));
    try {
      await mkdir(join(root, PACK_DIR, 'covers'), { recursive: true });
      await mkdir(join(root, '01_ONE_SHOTS/FIXTURES'), { recursive: true });
      await writeFile(join(root, COVERS_DIR, 'AZ_ALIAS_KIT.jpg'), realPngBytes()); // vraie image : le refus doit venir des ALIAS, pas de la pochette
      const sources: string[] = [];
      for (let i = 0; i < 24; i++) {
        const rel = `01_ONE_SHOTS/FIXTURES/autre-nom-${i}-taille-${i * 10}.wav`;
        sources.push(rel);
        // même PCM, octets annexes différents → tailles différentes
        await writeFile(join(root, rel), Buffer.concat([wavBytes(same), Buffer.alloc(i * 10)]));
      }
      const pads = sources.map((source, i) => ({ pad: i + 1, source }));
      await writeFile(
        join(root, PACK_DIR, 'AZ_ALIAS_KIT.pack.json'),
        JSON.stringify({ format: 'resonance-op1-pack', version: 2, name: 'AZ_ALIAS_KIT', target: 'op-1-drum-24', createdAt: 'x', loudnessTargetLufs: -18, cover: `${COVERS_DIR}/AZ_ALIAS_KIT.jpg`, pads, convention: { rows: {}, evidence: {}, notes: [] } })
      );
      await writeFile(
        join(root, PACK_DIR, 'AZ_ALIAS_KIT.convention-pads.json'),
        JSON.stringify({ kits: [{ name: 'AZ_ALIAS_KIT', distinct: 24, rows: { kick: 1, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 } }] })
      );
      const r = await runTool(root);
      const kit = r.kits[0];
      // 24 pads décodables et confinés → pas invalide, mais JAMAIS qualite :
      expect(r.status).not.toBe(0);
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.profile).toBe('brouillon');
      // la convention déclare 24 distincts, la mesure dit 1 :
      expect(r.report?.kits[0].distinctPcm).toBe(1);
      expect(r.report?.kits[0].conventionLie?.some((c) => c.includes('distinct déclaré 24 ≠ mesuré 1'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('masse silencieuse → invalide (PCM vide accidentel)', async () => {
    const root = await buildKitRoot({ sounds: Array.from({ length: 24 }, () => silenceMs(200)) });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('silencieuse'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('masse DC (constante) → refus de la certification, pas qualite', async () => {
    const root = await buildKitRoot({ sounds: Array.from({ length: 24 }, () => dcMs(200)) });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.verdict).toBe('materialisable'); // décodable — mais pas certifiable
      expect(r.status).toBe(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('conflit de marqueurs (sourceEnd ≤ sourceStart) → schéma invalide', async () => {
    const root = await buildKitRoot();
    try {
      const packPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.pack.json');
      const pack = JSON.parse(await readFile(packPath, 'utf8'));
      pack.pads[3].sourceStartSec = 0.5;
      pack.pads[3].sourceEndSec = 0.1;
      await writeFile(packPath, JSON.stringify(pack));
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('table de rôles mensongère (kick déclaré pad 3) → convention ≠ contrat, pas qualite', async () => {
    const root = await buildKitRoot({ conventionRows: { kick: 3, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 } });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).not.toBe('qualite');
      expect(r.report?.kits[0].conventionLie?.some((c) => c.includes('kick=3 ≠ contrat 1'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('gain +12 dB : le rendu baisse le pad entier et tient la cible -1 dBFS', async () => {
    // Le rendu et le contrôle partagent KIT_PEAK_DBFS. Avant, le rendu
    // s'arrêtait à -0,5 et le contrôle refusait tout au-dessus de -1 : un kit
    // fort ne pouvait jamais être « pro ».
    const root = await buildKitRoot({ gainDb: 12 });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.warnings.some((w) => w.includes('plafond du limiteur'))).toBe(false);
      expect(kit.verdict).toBe('qualite');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('source écrêtée (têtes plates encodées) → signalée, pas qualite', async () => {
    // Une sinusoïde durcie : l'écrêtabge est DANS le fichier source.
    const sounds = greenSounds();
    sounds[0] = tone(55, 250, 12, 1.4).map((x) => Math.max(-1, Math.min(1, x)));
    const root = await buildKitRoot({ sounds });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.warnings.some((w) => w.includes('têtes plates'))).toBe(true);
      expect(r.status).toBe(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('source modifiée après création (N76 : le stock réel change) → qualification invalidée', async () => {
    // La convention déposée décrit l'état à la création (24 distincts) ;
    // un fichier source est ensuite modifié → la mesure contredit la déclaration.
    const root = await buildKitRoot();
    try {
      const target = join(root, '01_ONE_SHOTS/FIXTURES/pad-02.wav');
      const sameAsPad01 = greenSounds()[0];
      await writeFile(target, wavBytes(sameAsPad01)); // pad 2 devient un doublon du pad 1
      const r = await runTool(root);
      expect(r.report?.kits[0].distinctPcm).toBe(23); // 24 déclarés, 23 réels
      expect(r.report?.kits[0].conventionLie?.some((c) => c.includes('distinct déclaré 24 ≠ mesuré 23'))).toBe(true);
      expect(r.report?.kits[0].verdict).not.toBe('qualite');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('fausse pochette sans octets image → invalide', async () => {
    const root = await buildKitRoot({ coverBytes: Buffer.from('definitively not an image') });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('pochette absente → materialisable mais JAMAIS qualite (profil borné)', async () => {
    const root = await buildKitRoot({ coverBytes: null });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.profile).toBe('compact'); // sain, ancrages OK, distincts — pochette absente
      expect(r.status).toBe(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('aucun kit trouvé → exit 4 (jamais un succès)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'resonance-vide-'));
    try {
      await mkdir(join(root, PACK_DIR), { recursive: true });
      const r = await runTool(root);
      expect(r.status).toBe(4);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 120000);
});

// ------------------ contre-recette 45a085d : N77 / N86 / N37 -----------------
describe.concurrent('audit-kits-zones — contre-recette Vibe 2 (N77, N86, N37)', () => {
  it('N77 : le faux JPEG de 20 octets (signature sans image, sans EOI) est REFUSÉ', async () => {
    const root = await buildKitRoot({ coverBytes: fakeJpegBytes() });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : un PNG tronqué (IEND coupé) est REFUSÉ — pas seulement la signature', async () => {
    const full = realPngBytes(2, 2);
    const root = await buildKitRoot({ coverBytes: full.subarray(0, full.length - 12) });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : identité divergente (nom interne ≠ fichier) → invalide, cause nommée', async () => {
    const root = await buildKitRoot({ packNameOverride: 'AZ_IMPOSTEUR_KIT' });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('identité divergente'))).toBe(true);
      expect(r.kits[0].problems.some((p) => p.includes('AZ_IMPOSTEUR_KIT') && p.includes('AZ_GREEN_KIT'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : convention d’un AUTRE kit → aucun repli sur le premier kit de la table', async () => {
    const root = await buildKitRoot();
    try {
      const convPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.convention-pads.json');
      await writeFile(
        convPath,
        JSON.stringify({ kits: [{ name: 'AZ_OTHER_KIT', distinct: 24, rows: { kick: 1, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 } }] })
      );
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('repli sur le premier kit est interdit'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : pads=null → rapport PAR KIT, invalide, et les AUTRES kits restent contrôlés', async () => {
    // Deux kits : le premier porte pads[0]=null, le second est sain.
    const root = await buildKitRoot();
    try {
      const badPackPath = join(root, PACK_DIR, 'AZ_BROKEN_KIT.pack.json');
      const good = JSON.parse(await readFile(join(root, PACK_DIR, 'AZ_GREEN_KIT.pack.json'), 'utf8'));
      const bad = { ...good, name: 'AZ_BROKEN_KIT', pads: good.pads.map((p: { pad: number }, i: number) => (i === 0 ? null : p)) };
      await writeFile(badPackPath, JSON.stringify(bad));
      const badConv = { kits: [{ name: 'AZ_BROKEN_KIT', distinct: 24, rows: { kick: 1, snare: 4, clap: 6, chat: 8, ohat: 10, tom: 12 } }] };
      await writeFile(join(root, PACK_DIR, 'AZ_BROKEN_KIT.convention-pads.json'), JSON.stringify(badConv));
      const r = await runTool(root);
      // l'outil ne crashe pas : un rapport complet sort (exit 2, pas 1)
      expect(r.status).toBe(2);
      expect(r.kits).toHaveLength(2);
      const broken = r.kits.find((k) => k.kit === 'AZ_BROKEN_KIT');
      expect(broken?.verdict).toBe('invalide');
      expect(broken?.problems.some((p) => p.includes('pad illisible'))).toBe(true);
      // l'autre kit est toujours qualifié à part
      const green = r.kits.find((k) => k.kit === 'AZ_GREEN_KIT');
      expect(green?.verdict).toBe('qualite');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N86 : un rapport ne peut JAMAIS écraser le pack (cible = .pack.json)', async () => {
    const root = await buildKitRoot();
    try {
      const packPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.pack.json');
      const before = await readFile(packPath, 'utf8');
      const r = await runToolRaw(root, packPath);
      expect(r.status).toBe(1); // refus propre, erreur d'usage
      expect(r.stderr).toContain('RAPPORT REFUSÉ');
      const after = await readFile(packPath, 'utf8');
      expect(after).toBe(before); // le pack est INTACT, octet pour octet
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N86 : rapport dans le stock audité → refus, même sur un chemin libre', async () => {
    const root = await buildKitRoot();
    try {
      const r = await runToolRaw(root, join(root, 'rapport-dans-le-stock.json'));
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('DANS le stock audité');
      // rien n'a été écrit dans le stock
      const { existsSync } = await import('node:fs');
      expect(existsSync(join(root, 'rapport-dans-le-stock.json'))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N86 : rapport sur un fichier EXISTANT hors stock → refus (aucun écrasement par défaut)', async () => {
    const root = await buildKitRoot();
    const outsideDir = await mkdtemp(join(tmpdir(), 'resonance-outside-'));
    try {
      const existing = join(outsideDir, 'existant.json');
      await writeFile(existing, 'NE PAS ÉCRASER');
      const r = await runToolRaw(root, existing);
      expect(r.status).toBe(1);
      expect((await readFile(existing, 'utf8')).trim()).toBe('NE PAS ÉCRASER');
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outsideDir, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : AIF enregistré ABSENT → materialisable, JAMAIS qualite, cause explicite', async () => {
    const root = await buildKitRoot({ recordedAif: false });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).toBe('materialisable');
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.problems).toHaveLength(0); // sain : le plafond n'est pas une panne
      expect(r.report?.kits[0].observations?.some((o: string) => o.includes('AIF livré absent'))).toBe(true);
      expect(r.status).toBe(3);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : AIF enregistré CORROMPU (tronqué) → invalide', async () => {
    const root = await buildKitRoot();
    try {
      const aifPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.aif');
      const full = await readFile(aifPath);
      await writeFile(aifPath, full.subarray(0, Math.floor(full.length / 2))); // tronqué
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('AIF livré'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N77 : AIF conforme mais marqueurs ≠ recette → invalide (l’export ment)', async () => {
    const root = await buildKitRoot();
    try {
      // Le pad 1 s’allonge APRÈS l’enregistrement du .aif : la recette
      // matérialisée bouge, l’export livré ne bouge pas — l’écart est mesuré.
      const longer = tone(55, 900, 12, 0.9);
      await writeFile(join(root, '01_ONE_SHOTS/FIXTURES/pad-01.wav'), wavBytes(Float32Array.from(longer)));
      const r = await runTool(root);
      expect(r.status).toBe(2);
      // le différentiel canonique NOMME l'écart : fenêtres = réglages APPL
      expect(r.kits[0].problems.some((p) => p.includes('AIF livré : réglages APPL ≠ recette'))).toBe(true);
      expect(r.kits[0].problems.some((p) => p.includes('AIF livré : PCM ≠ recette'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('E06 (contrat PR #15) : pad avec sourceSha256, octets remplacés → missing, JAMAIS substitué', async () => {
    const root = await buildKitRoot();
    try {
      // Le pack déclare l’empreinte du son original au pad 1…
      const packPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.pack.json');
      const pack = JSON.parse(await readFile(packPath, 'utf8'));
      const original = await readFile(join(root, '01_ONE_SHOTS/FIXTURES/pad-01.wav'));
      const sha = (await import('node:crypto')).createHash('sha256').update(original).digest('hex');
      pack.pads[0].sourceSha256 = sha;
      await writeFile(packPath, JSON.stringify(pack));
      // …puis le fichier est REMPLACÉ par un autre son au même chemin.
      const imposteur = wavBytes(greenSounds()[7]);
      await writeFile(join(root, '01_ONE_SHOTS/FIXTURES/pad-01.wav'), imposteur);
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      // le pad imposteur est signalé manquant à la matérialisation — jamais décodé en silence
      expect(r.report?.kits[0].problems?.some((p: string) => p.includes('source introuvable à la matérialisation : 01_ONE_SHOTS/FIXTURES/pad-01.wav'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('N37 : source aliasée hors racine (jonction de dossier) → non confinée, invalide', async () => {
    // Une jonction Windows ne demande ni mode développeur ni admin : le
    // contre-exemple « lien vers l’extérieur » est testable ici.
    const root = await buildKitRoot();
    let linkedRoot = '';
    try {
      linkedRoot = await mkdtemp(join(tmpdir(), 'resonance-hors-racine-'));
      const externalDir = join(linkedRoot, 'pochette-externe');
      await mkdir(externalDir, { recursive: true });
      // Le dossier FIXTURES devient une jonction vers l’extérieur.
      await rm(join(root, '01_ONE_SHOTS/FIXTURES'), { recursive: true, force: true });
      try {
        await symlink(externalDir, join(root, '01_ONE_SHOTS/FIXTURES'), 'junction');
      } catch (e) {
        // Plateforme sans jonctions : le cas est couvert par la contre-recette
        // officielle (lien symbolique) sur un OS qui les permet.
        if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
        return;
      }
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('non confinée'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
      if (linkedRoot) await rm(linkedRoot, { recursive: true, force: true });
    }
  }, 180000);
});

// ------------- contre-recette b4d88e6 : AIF/PCM vs recette -------------------
describe.concurrent('audit-kits-zones — l’export enregistré est comparé à la recette (N77)', () => {
  /** Localise le chunk SSND d'un AIF (aucune validation : le garde OG juge). */
  function ssndRange(bytes: Buffer): { start: number; end: number } {
    let off = 12;
    while (off + 8 <= bytes.length) {
      const size = bytes.readUInt32BE(off + 4);
      if (bytes.toString('ascii', off, off + 4) === 'SSND') return { start: off + 8, end: off + 8 + size };
      off += 8 + size + (size % 2);
    }
    throw new Error('SSND introuvable');
  }

  it('AIF exact → SHA identique à la recette, matchesRecipe=true, qualite', async () => {
    const root = await buildKitRoot();
    try {
      const r = await runTool(root);
      expect(r.status).toBe(0);
      expect(r.kits[0].verdict).toBe('qualite');
      expect(r.report?.kits[0].aif?.matchesRecipe).toBe(true);
      expect(r.report?.kits[0].aif?.problems).toHaveLength(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('AIF livré au PCM silencieux (SSND zéro, en-tête intact) → invalide', async () => {
    const root = await buildKitRoot();
    try {
      const aifPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.aif');
      const bytes = await readFile(aifPath);
      const silent = Buffer.from(bytes);
      const ssnd = ssndRange(silent);
      silent.fill(0, ssnd.start + 8, ssnd.end); // PCM zéro, taille et APPL intacts
      await writeFile(aifPath, silent);
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      // le garde OG PR #16 refuse le pad sans signal alternatif
      expect(r.kits[0].problems.some((p) => p.includes('garde OG'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('AIF au type FORM AIFC (cible interdite) → invalide par le garde OG', async () => {
    const root = await buildKitRoot();
    try {
      const aifPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.aif');
      const bytes = await readFile(aifPath);
      const aifc = Buffer.from(bytes);
      aifc.write('AIFC', 8, 'ascii');
      await writeFile(aifPath, aifc);
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('garde OG') && p.includes('AIFF'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('AIF conforme mais au RÉGLAGE APPL changé → différentiel canonique, invalide', async () => {
    const root = await buildKitRoot();
    try {
      const aifPath = join(root, PACK_DIR, 'AZ_GREEN_KIT.aif');
      const bytes = await readFile(aifPath);
      // même PCM, même marqueurs — UN SEUL réglage change (volume du pad 1).
      const modified = await (async () => {
        const { readOp1PatchMeta, writeOp1Aiff } = await import('./hardware/op1og');
        const meta = readOp1PatchMeta(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
        const json = meta.json as Record<string, unknown> & { volume: number[] };
        const volume = [...json.volume];
        volume[0] = volume[0] === 12345 ? 54321 : 12345;
        const ssnd = ssndRange(bytes);
        const frames = (ssnd.end - ssnd.start - 8) / 2;
        const mono = new Float32Array(frames);
        for (let i = 0; i < frames; i++) mono[i] = bytes.readInt16BE(ssnd.start + 8 + i * 2) / 32768;
        const rebuilt = Buffer.from(await writeOp1Aiff(mono, { ...json, volume }).arrayBuffer());
        return rebuilt;
      })();
      await writeFile(aifPath, modified);
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].problems.some((p) => p.includes('réglages APPL ≠ recette : volume'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('PNG structurellement complet mais SANS IDAT → pochette corrompue, invalide', async () => {
    const root = await buildKitRoot({ coverBytes: pngWithoutIdat(2, 2) });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('vraie image PNG 2×2 (pixels réellement décodés) → pochette acceptée', async () => {
    const root = await buildKitRoot({ coverBytes: realPngBytes(2, 2) });
    try {
      const r = await runTool(root);
      expect(r.kits[0].verdict).toBe('qualite');
      expect(r.status).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);
});

// -------- contre-recette 60adf13 : décodage réel des trois formats ----------
describe.concurrent('audit-kits-zones — les pochettes sont DÉCODÉES, pas devinées (N77)', () => {
  it('WebP VP8X seul (30 octets, aucun flux image) → invalide', async () => {
    const fakeWebp = Buffer.alloc(30);
    fakeWebp.write('RIFF', 0);
    fakeWebp.writeUInt32LE(22, 4);
    fakeWebp.write('WEBPVP8X', 8);
    fakeWebp.writeUInt32LE(10, 16);
    const root = await buildKitRoot({ coverBytes: fakeWebp });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('JPEG SOI/SOF/SOS + un octet de scan + EOI (flux inexploitable) → invalide', async () => {
    const fakeJpeg = Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9', 'hex');
    const root = await buildKitRoot({ coverBytes: fakeJpeg });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('PNG au CRC d’IHDR altéré (pixels intacts) → invalide', async () => {
    const invalidCrc = Buffer.from(realPngBytes(2, 2));
    invalidCrc[29] ^= 0xff; // CRC du chunk IHDR
    const root = await buildKitRoot({ coverBytes: invalidCrc });
    try {
      const r = await runTool(root);
      expect(r.status).toBe(2);
      expect(r.kits[0].verdict).toBe('invalide');
      expect(r.kits[0].problems.some((p) => p.includes('pochette corrompue') && p.includes('CRC'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('vraie image JPEG encodée (dépends du décodeur maintenu) → pochette acceptée', async () => {
    // Une vraie miniature JPEG produite par le décodeur de référence
    // (sharp lui-même) : l'aller-retour encode→décode prouve la chaîne.
    const { default: sharp } = await import('sharp');
    const jpeg = await sharp({
      create: { width: 3, height: 3, channels: 3, background: { r: 90, g: 40, b: 20 } },
    }).jpeg().toBuffer();
    const root = await buildKitRoot({ coverBytes: jpeg });
    try {
      const r = await runTool(root);
      expect(r.kits[0].verdict).toBe('qualite');
      expect(r.status).toBe(0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);
});
