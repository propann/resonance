/**
 * LA FABRIQUE DE PACKS BATTERIE — rebuild the OP-1 drum packs offline, app closed.
 *
 * For each named kit (the AZ_*_KIT packs of 03_HARDWARE/OP-1_DRUM_PATCHES), the
 * factory picks a pool of one-shots from the library's family folders
 * (optionally narrowed to one source pack by a name pattern), decodes them in
 * pure Node, measures each sound with the app's own DSP port, lays the 24
 * pads by measurement (the six convention roles on their documented pads, the
 * rest low to high), stitches the 12 s composite, encodes the OP-1 AIFF patch
 * and writes the kit's `convention-pads.json` data table next to it.
 *
 * Everything is verified after writing: the .aif is parsed back (44.1 kHz,
 * 16-bit, mono, APPL `op-1`, 24 markers inside the 12 s budget) and the
 * convention table is checked for its six rows. A run is journaled in
 * `_MANIFEST/fabrique-packs.journal.ndjson`.
 *
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique"                 # dry-run: build + verify in memory, write nothing
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply       # write the packs into 03_HARDWARE/OP-1_DRUM_PATCHES
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --check       # verify the packs already on disk
 *   npx tsx tools/fabrique-pack-batterie.mts "C:\MaMusique" --apply --machine F:   # also copy the packs onto a connected OP-1
 *
 * Dry-run is the default: nothing is written without --apply.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { calculateAudioMetrics } from '../src/services/audioAnalyzer';
import {
  autoPopulate24Op1Slots,
  buildOp1Composite,
  encodeOp1AiffPatch,
  kitConventionFromSlices,
  type CreateBuffer,
  type Op1DrumSlice,
} from '../src/services/op1Composite';
import {
  CONVENTION_ROLES,
  CONVENTION_ROLE_LABELS,
  type KitConvention,
} from '../src/services/op1KitPlacement';
import {
  OP1_MARKER_END,
  OP1_MARKER_FACTOR,
  OP1_MAX_DRUM_SEC,
  OP1_SAMPLE_RATE,
  readOp1PatchMeta,
} from '../src/services/hardware/op1og';
import type { SampleItem } from '../src/types/sample';
import { asAudioBuffer, decodeWav, downmixMono, type DecodedWav } from './wav-node.mts';

// ---- the packs -------------------------------------------------------------

/** Family folders of the drum tree, with the standard quota per kit. */
const FAMILIES: Array<[folder: string, quota: number]> = [
  ['01_ONE_SHOTS/01_DRUMS/01_KICKS', 5],
  ['01_ONE_SHOTS/01_DRUMS/02_SNARES', 4],
  ['01_ONE_SHOTS/01_DRUMS/03_HATS', 4],
  ['01_ONE_SHOTS/01_DRUMS/04_CLAPS', 3],
  ['01_ONE_SHOTS/01_DRUMS/05_CYMBALS', 3],
  ['01_ONE_SHOTS/01_DRUMS/06_PERCS', 3],
  ['01_ONE_SHOTS/02_BASS_808', 2],
];

/** Bass-heavy quotas for the bass kit. */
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
  /** Restrict the pool to one source pack by file-name pattern; null = the whole drum tree. */
  pack: RegExp | null;
  families: Array<[folder: string, quota: number]>;
}

/** The named packs that ship to the machine. */
const KIT_DEFS: KitDef[] = [
  { name: 'AZ_808_KIT', pack: /(^|_)808/i, families: FAMILIES },
  { name: 'AZ_VENGE_KIT', pack: /(VDX1|Electroshock|Essential_Club|VEC)/i, families: FAMILIES },
  { name: 'AZ_CYCDH_KIT', pack: /CYCdh/i, families: FAMILIES },
  { name: 'AZ_VDX1_KIT', pack: /VDX1/i, families: FAMILIES },
  { name: 'AZ_BASS_KIT', pack: /(^|_)(bass|sub|808|low)/i, families: BASS_FAMILIES },
  { name: 'AZ_MIX_KIT', pack: null, families: FAMILIES },
];

// ---- convention table (data pack side) --------------------------------------

/** The shape the firmware workshop publishes: one sequencer line = one pad, per kit. */
function conventionTable(kitName: string, convention: KitConvention) {
  return {
    does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
    source:
      'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads du kit',
    rows: [...CONVENTION_ROLES],
    labels: CONVENTION_ROLE_LABELS,
    kits: [
      {
        name: kitName,
        file: `${kitName}.aif`,
        rows: convention.rows,
        evidence: convention.evidence,
        notes: convention.notes,
      },
    ],
  };
}

// ---- verification ------------------------------------------------------------

interface PackCheck {
  ok: boolean;
  problems: string[];
  info: {
    name: string;
    bytes: number;
    durationSec: number;
    pads: number;
    filledPads: number;
    conventionRows: Record<string, number>;
    sha256: string;
  };
}

function verifyPack(aif: Buffer, conventionJson: string | null, expectName: string): PackCheck {
  const problems: string[] = [];
  const ab = aif.buffer.slice(aif.byteOffset, aif.byteOffset + aif.byteLength);
  const meta = readOp1PatchMeta(ab as ArrayBuffer);

  if (!meta.conforms) {
    problems.push(
      `non conforme: ${meta.sampleRate} Hz, ${meta.bits} bits, ${meta.channels} ch, APPL op-1 ${meta.json ? 'présent' : 'absent'}${meta.error ? ' — ' + meta.error : ''}`
    );
  }
  if (meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) {
    problems.push(`durée ${meta.durationSec.toFixed(2)} s > ${OP1_MAX_DRUM_SEC} s`);
  }

  const json = meta.json as Record<string, unknown> | null;
  let pads = 0;
  let filledPads = 0;
  let timelineSec = 0;
  if (json && Array.isArray(json.start) && Array.isArray(json.end)) {
    const start = json.start as number[];
    const end = json.end as number[];
    pads = Math.min(24, start.length, end.length);
    if (start.length !== 24 || end.length !== 24) problems.push(`marqueurs: ${start.length}/${end.length} au lieu de 24`);
    for (let i = 0; i < pads; i++) {
      if (start[i] < 0 || end[i] < start[i] || end[i] > OP1_MARKER_END) {
        problems.push(`pad ${i + 1}: marqueurs invalides (${start[i]}..${end[i]})`);
      }
      timelineSec += (end[i] - start[i]) / (OP1_SAMPLE_RATE * OP1_MARKER_FACTOR);
      if (end[i] > start[i]) filledPads++;
    }
    if (timelineSec > OP1_MAX_DRUM_SEC + 0.02) {
      problems.push(`timeline des pads ${timelineSec.toFixed(2)} s > ${OP1_MAX_DRUM_SEC} s`);
    }
    if ((json.type as string) !== 'drum') problems.push(`type APPL = ${json.type}, attendu "drum"`);
    const name = String(json.name ?? '');
    if (!name || name.length > 24) problems.push(`nom de patch invalide: "${name}"`);
  } else {
    problems.push('pas de tableaux start/end dans le chunk APPL');
  }

  let conventionRows: Record<string, number> = {};
  if (conventionJson) {
    try {
      const table = JSON.parse(conventionJson) as { kits?: Array<{ rows?: Record<string, number> }> };
      conventionRows = table.kits?.[0]?.rows ?? {};
      for (const role of CONVENTION_ROLES) {
        if (typeof conventionRows[role] !== 'number') problems.push(`convention: ligne "${role}" absente`);
      }
    } catch {
      problems.push('convention-pads.json illisible');
    }
  } else {
    problems.push('convention-pads.json manquant');
  }

  if (expectName && json && String(json.name ?? '') !== expectName.replace(/[^A-Za-z0-9 #_-]/g, '').slice(0, 24)) {
    // sanitizeOp1Name keeps only a small charset; compare loosely
    if (!String(json.name ?? '').includes(expectName.slice(0, 10))) {
      problems.push(`nom du patch "${json.name}" ne correspond pas au kit ${expectName}`);
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    info: {
      name: json ? String(json.name ?? '') : '',
      bytes: aif.length,
      durationSec: meta.durationSec,
      pads,
      filledPads,
      conventionRows,
      sha256: createHash('sha256').update(aif).digest('hex').slice(0, 16),
    },
  };
}

// ---- the build ---------------------------------------------------------------

/** Node-side AudioBuffer factory: plain Float32Arrays, no AudioContext. */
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

/** EBU R128 target of the convention for one-shots (CONVENTION.md §8), clamped like the tri machine. */
const TARGET_LUFS_ONE_SHOT = -18.0;
const MAX_GAIN_DB = 12;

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

interface PoolSound {
  file: string;
  buffer: AudioBuffer;
  item: SampleItem;
}

/** Pick the pool for a kit: family quotas over the sorted wav list, narrowed by the pack pattern. */
async function pickPool(root: string, def: KitDef): Promise<PoolSound[]> {
  const pool: PoolSound[] = [];
  for (const [folder, quota] of def.families) {
    if (pool.length >= 24) break;
    const files = (await listWavs(path.join(root, folder))).filter(
      (f) => !def.pack || def.pack.test(path.basename(f))
    );
    for (const file of files.slice(0, quota)) {
      if (pool.length >= 24) break;
      let wav: DecodedWav | null = null;
      try {
        wav = decodeWav(await fsp.readFile(file));
      } catch {
        wav = null;
      }
      if (!wav) continue;
      const mono = downmixMono(wav);
      const buffer = asAudioBuffer({ channels: [mono], sampleRate: wav.sampleRate, bitDepth: wav.bitDepth, codec: wav.codec });
      const metrics = calculateAudioMetrics(buffer);
      const loudnessGainDb = Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, TARGET_LUFS_ONE_SHOT - metrics.lufs));
      const item = {
        id: file,
        name: path.basename(file, path.extname(file)),
        fileName: path.basename(file),
        originalFileName: path.basename(file),
        type: 'other',
        category: 'one-shot',
        format: 'wav',
        audioBuffer: buffer,
        loudnessGainDb,
      } as unknown as SampleItem;
      pool.push({ file, buffer, item });
    }
  }
  return pool;
}

interface BuiltKit {
  def: KitDef;
  aif: Buffer;
  conventionJson: string;
  convention: KitConvention;
  slices: Op1DrumSlice[];
  sounds: string[];
}

async function buildKit(root: string, def: KitDef): Promise<BuiltKit> {
  const pool = await pickPool(root, def);
  if (pool.length < 6) {
    throw new Error(`trop peu de sons pour ${def.name} (${pool.length} trouvés, 6 minimum)`);
  }

  const slots = autoPopulate24Op1Slots(pool.map((p) => p.item));
  const { audioBuffer, calculatedSlices } = buildOp1Composite(slots, {
    useMono: true,
    loudnessMatch: true,
    maxTotalDurationSec: OP1_MAX_DRUM_SEC,
    createBuffer: nodeCreateBuffer,
  });

  const blob = encodeOp1AiffPatch(audioBuffer, calculatedSlices, def.name);
  const aif = Buffer.from(await blob.arrayBuffer());
  const convention = kitConventionFromSlices(audioBuffer, calculatedSlices);
  const conventionJson = JSON.stringify(conventionTable(def.name, convention), null, 2);

  return {
    def,
    aif,
    conventionJson,
    convention,
    slices: calculatedSlices,
    sounds: calculatedSlices.filter((s) => s.audioBuffer).map((s) => s.name),
  };
}

/** Copy a verified pack onto an OP-1 disk: .aif into drum/user, the table into conventions/. */
async function sendToMachine(machineRoot: string, kit: BuiltKit): Promise<string[]> {
  const problems: string[] = [];
  const drumUser = path.join(machineRoot, 'drum', 'user');
  const conventions = path.join(machineRoot, 'conventions');
  if (!fs.existsSync(drumUser)) problems.push(`pas de dossier drum/user sous ${machineRoot}`);
  if (problems.length) return problems;

  await fsp.mkdir(drumUser, { recursive: true });
  await fsp.mkdir(conventions, { recursive: true });

  const aifName = `${kit.def.name}.aif`;
  await fsp.writeFile(path.join(drumUser, aifName), kit.aif);
  await fsp.writeFile(path.join(conventions, `${kit.def.name}.convention-pads.json`), kit.conventionJson, 'utf8');

  // verify what actually landed on the device
  const reread = await fsp.readFile(path.join(drumUser, aifName));
  if (reread.length !== kit.aif.length) problems.push(`${aifName}: taille relue ${reread.length} != ${kit.aif.length}`);
  const check = verifyPack(reread, kit.conventionJson, kit.def.name);
  if (!check.ok) problems.push(...check.problems.map((p) => `${aifName}: ${p}`));
  return problems;
}

// ---- main --------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const root = path.resolve(args[0] ?? '');
  if (!root || !fs.existsSync(root)) {
    console.error('usage: npx tsx tools/fabrique-pack-batterie.mts <bibliothèque> [--apply] [--check] [--kits A,B] [--machine F:]');
    process.exit(2);
  }
  const APPLY = args.includes('--apply');
  const CHECK = args.includes('--check');
  const kitsArg = args.indexOf('--kits');
  const machineArg = args.indexOf('--machine');
  const MACHINE = machineArg >= 0 ? path.resolve(args[machineArg + 1]) : null;
  const outDir = path.join(root, '03_HARDWARE', 'OP-1_DRUM_PATCHES');
  const journalPath = path.join(root, '_MANIFEST', 'fabrique-packs.journal.ndjson');

  const defs = kitsArg >= 0
    ? KIT_DEFS.filter((d) => args[kitsArg + 1].split(',').map((s) => s.trim()).includes(d.name))
    : KIT_DEFS;
  if (defs.length === 0) {
    console.error(`aucun kit connu dans --kits (connus: ${KIT_DEFS.map((d) => d.name).join(', ')})`);
    process.exit(2);
  }

  console.log(`fabrique de packs batterie — ${APPLY ? 'APPLY (écriture réelle)' : CHECK ? 'VÉRIFICATION' : 'ESSAI À BLANC'} sur ${root}`);
  console.log(`sortie: ${outDir}${MACHINE ? ` · machine: ${MACHINE}` : ''}\n`);

  let failures = 0;
  const t0 = Date.now();

  for (const def of defs) {
    process.stdout.write(`  ${def.name} … `);
    try {
      const kit = await buildKit(root, def);
      const check = verifyPack(kit.aif, kit.conventionJson, def.name);
      const rows = Object.entries(check.info.conventionRows).map(([r, p]) => `${r}=${p}`).join(' ');
      console.log(
        `${kit.sounds.length} sons, ${check.info.filledPads}/24 pads, ${check.info.durationSec.toFixed(2)} s, ${check.info.bytes} o, sha ${check.info.sha256} — ${check.ok ? 'OK' : 'PROBLÈMES'}`
      );
      console.log(`    convention: ${rows}${kit.convention.notes.length ? ' · notes: ' + kit.convention.notes.join('; ') : ''}`);
      if (!check.ok) {
        failures++;
        for (const p of check.problems) console.log(`    ✘ ${p}`);
        continue;
      }

      if (APPLY) {
        await fsp.mkdir(outDir, { recursive: true });
        await fsp.writeFile(path.join(outDir, `${def.name}.aif`), kit.aif);
        await fsp.writeFile(path.join(outDir, `${def.name}.convention-pads.json`), kit.conventionJson, 'utf8');
        // verify the written file, not the in-memory one
        const reread = await fsp.readFile(path.join(outDir, `${def.name}.aif`));
        const rereadJson = await fsp.readFile(path.join(outDir, `${def.name}.convention-pads.json`), 'utf8');
        const check2 = verifyPack(reread, rereadJson, def.name);
        if (!check2.ok) {
          failures++;
          for (const p of check2.problems) console.log(`    ✘ après écriture: ${p}`);
          continue;
        }
        console.log(`    écrit et relu: ${path.join(outDir, def.name + '.aif')} (+ convention-pads.json)`);

        await fsp.mkdir(path.dirname(journalPath), { recursive: true });
        await fsp.appendFile(
          journalPath,
          JSON.stringify({
            at: new Date().toISOString(),
            kit: def.name,
            sha256: check2.info.sha256,
            bytes: check2.info.bytes,
            durationSec: +check2.info.durationSec.toFixed(3),
            filledPads: check2.info.filledPads,
            convention: check2.info.conventionRows,
            sounds: kit.sounds,
          }) + '\n',
          'utf8'
        );

        if (MACHINE) {
          const problems = await sendToMachine(MACHINE, kit);
          if (problems.length) {
            failures++;
            for (const p of problems) console.log(`    ✘ machine: ${p}`);
          } else {
            console.log(`    envoyé sur la machine: ${path.join(MACHINE, 'drum', 'user', def.name + '.aif')}`);
          }
        }
      }
    } catch (err) {
      failures++;
      console.log(`ÉCHEC — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (CHECK) {
    console.log('\nvérification des packs déjà sur disque :');
    for (const def of defs) {
      const aifPath = path.join(outDir, `${def.name}.aif`);
      const jsonPath = path.join(outDir, `${def.name}.convention-pads.json`);
      try {
        const aif = await fsp.readFile(aifPath);
        const json = fs.existsSync(jsonPath) ? await fsp.readFile(jsonPath, 'utf8') : null;
        const check = verifyPack(aif, json, def.name);
        console.log(
          `  ${def.name}: ${check.ok ? 'OK' : 'PROBLÈMES'} — ${check.info.filledPads}/24 pads, ${check.info.durationSec.toFixed(2)} s, sha ${check.info.sha256}`
        );
        for (const p of check.problems) console.log(`    ✘ ${p}`);
        if (!check.ok) failures++;
      } catch (err) {
        failures++;
        console.log(`  ${def.name}: LECTURE IMPOSSIBLE — ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n${defs.length} kit(s) en ${seconds} s — ${failures === 0 ? 'tout est conforme' : failures + ' kit(s) en problème'}`);
  if (!APPLY && !CHECK) console.log("(essai à blanc : rien n'a été écrit — relancer avec --apply, et --machine F: pour pousser sur l'OP-1)");
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
