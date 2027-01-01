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
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import { encodeWav24, type DecodedWav } from '../../tools/wav-node.mts';
import {
  findDuplicates,
  normalizedPcmBytes,
  qualifyKit,
  type QualiPad,
  type KitQualificationInput,
} from './kitQualification';
import { measureSound, classifySound, PAD_SUGGESTED_FAMILY, ROLE_PADS } from './op1KitPlacement';
import { greenSounds, silenceMs, dcMs, tone, FIXTURE_RATE } from '../../tools/kit-quali-fixtures.mts';

const RATE = FIXTURE_RATE;
const TOOL = 'tools/audit-kits-zones.mts';
const PACK_DIR = '03_HARDWARE/OP-1_DRUM_PATCHES';
const COVERS_DIR = `${PACK_DIR}/covers`;

/** Écrit un WAV 24 bits mono (encodeur partagé, aucun sample tiers). */
const wavBytes = (pcm: Float32Array): Buffer => encodeWav24([pcm], RATE);

/** Signature JPEG synthétique (le contrôle lit les octets, pas le nom). */
const jpegBytes = (): Buffer => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0]);

interface BuildKitOptions {
  sounds?: (Float32Array | null)[];      // null = pad omis
  sources?: string[];                    // chemins relatifs par pad (défaut: son/pad-N.wav)
  packJson?: string | null;              // null = JSON standard ; chaîne = brut (corruption)
  coverBytes?: Buffer | null;            // null = pas de pochette ; Buffer = octets
  conventionRows?: Record<string, number>;
  conventionDistinct?: number | null;
  gainDb?: number;
  extraTrailers?: Record<number, number>; // pad → octets supplémentaires (tailles différentes)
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

  // Pochette par défaut : vraie signature JPEG synthétique. `null` explicite
  // pour le cas « pochette absente ».
  const coverData = opts.coverBytes === null ? null : (opts.coverBytes ?? jpegBytes());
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
    name: 'AZ_GREEN_KIT',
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
  stdout: string;
  stderr: string;
}

/** Lance l'outil réel sur une racine fictive — l'entrée de la recette. */
async function runTool(root: string, extra: string[] = []): Promise<RunResult> {
  const report = join(root, 'report.json');
  const r = spawnSync(
    process.execPath,
    ['--import', 'tsx', TOOL, root, '--json', report, ...extra],
    { encoding: 'utf8', timeout: 120000 }
  );
  let kits: RunResult['kits'] = [];
  try {
    const payload = JSON.parse(await readFile(report, 'utf8'));
    kits = payload.kits ?? [];
  } catch {
    kits = [];
  }
  return { status: r.status, kits, stdout: r.stdout, stderr: r.stderr };
}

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
    packFormat: { format: 'resonance-op1-pack', version: 2, target: 'op-1-drum-24' },
    pads: [],
    conventionDeclared: null,
    cover: null,
    truncatedPads: [],
    missingSources: [],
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
describe('audit-kits-zones — qualification de bout en bout (fixtures)', () => {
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
      await writeFile(join(root, COVERS_DIR, 'AZ_ALIAS_KIT.jpg'), jpegBytes());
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
      const report = JSON.parse(await readFile(join(root, 'report.json'), 'utf8'));
      expect(report.kits[0].distinctPcm).toBe(1);
      expect(report.kits[0].conventionLie.some((c: string) => c.includes('distinct déclaré 24 ≠ mesuré 1'))).toBe(true);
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
      const report = JSON.parse(await readFile(join(root, 'report.json'), 'utf8'));
      expect(report.kits[0].conventionLie.some((c: string) => c.includes('kick=3 ≠ contrat 1'))).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 180000);

  it('gain +12 dB : crête au plafond du limiteur (cible -1 dBFS) → pas qualite', async () => {
    // Le composite limite à -0,5 dBFS : pas d'écrêtabge possible par
    // construction, mais une crête au plafond signifie que le limiteur a
    // été sollicité au lieu de baisser le gain (CONVENTION-KITS-PRO).
    const root = await buildKitRoot({ gainDb: 12 });
    try {
      const r = await runTool(root);
      const kit = r.kits[0];
      expect(kit.verdict).not.toBe('qualite');
      expect(kit.warnings.some((w) => w.includes('plafond du limiteur'))).toBe(true);
      expect(r.status).toBe(3);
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
      const report = JSON.parse(await readFile(join(root, 'report.json'), 'utf8'));
      expect(report.kits[0].distinctPcm).toBe(23); // 24 déclarés, 23 réels
      expect(report.kits[0].conventionLie.some((c: string) => c.includes('distinct déclaré 24 ≠ mesuré 23'))).toBe(true);
      expect(report.kits[0].verdict).not.toBe('qualite');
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
