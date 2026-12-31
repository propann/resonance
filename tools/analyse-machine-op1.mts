/**
 * ANALYSE DE LA MACHINE OP-1 — ce qu'il y a déjà sur le disque monté.
 *
 * Lit chaque `.aif` de `<machine>/drum/user`, le décode (AIFF PCM ou AIFC
 * sowt/NONE, 16 bits), mesure les 24 tranches entre les marqueurs `op-1`
 * avec le même port DSP que l'app (`measureSound` / `assignConventionPads`),
 * et produit :
 *
 *   - un rapport JSON d'analyse (conformité 44,1 kHz/16/mono/APPL op-1,
 *     durée ≤ 12 s, 24 marqueurs, convention de frappe par kit) ;
 *   - la table `convention-pads.json` **dans le format exact du plugin
 *     `rythmes`** du dépôt Az-OP-1-firmware- (does/source/rows/labels/kits[]
 *     avec name/file/distinct/rows/evidence/notes).
 *
 *   npx tsx tools/analyse-machine-op1.mts F:                          # analyse seule, rapport console
 *   npx tsx tools/analyse-machine-op1.mts F: --out <dossier>            # écrit rapport + convention-pads.json
 *   npx tsx tools/analyse-machine-op1.mts F: --write-conventions      # écrit aussi sur la machine (conventions/)
 *   npx tsx tools/analyse-machine-op1.mts F: --import <bibliothèque> # copie les .aif de la machine dans la bibliothèque
 *
 * L'écriture sur la machine ne touche qu'à `conventions/` (jamais drum/user) ;
 * l'analyse est en lecture seule.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import {
  assignConventionPads,
  measureSound,
  CONVENTION_ROLES,
  CONVENTION_ROLE_LABELS,
  type PadCandidate,
} from '../src/services/op1KitPlacement';
import {
  drumMarkerToSeconds,
  extended80ToFloat,
  OP1_MARKER_END,
  OP1_MAX_DRUM_SEC,
  OP1_SAMPLE_RATE,
  readOp1PatchMeta,
} from '../src/services/hardware/op1og';

// ---- décodage AIFF/AIFC minimal (mono 16 bits, PCM BE ou sowt LE) --------

interface DecodedAiff {
  mono: Float32Array;
  sampleRate: number;
  channels: number;
  bits: number;
  frames: number;
  formType: string;
  compression: string;
  applJson: Record<string, unknown> | null;
}

export function decodeAiff(buf: Buffer): DecodedAiff | null {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'FORM') return null;
  const formType = buf.toString('latin1', 8, 12);
  let pos = 12;
  let channels = 0;
  let frames = 0;
  let bits = 0;
  let rate = 0;
  let compression = 'NONE';
  let applJson: Record<string, unknown> | null = null;
  let ssndStart = -1;
  let ssndLen = 0;
  let ssndOffset = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('latin1', pos, pos + 4);
    const size = buf.readUInt32BE(pos + 4);
    const body = pos + 8;
    if (body + size > buf.length) break;
    if (id === 'COMM' && size >= 18) {
      channels = buf.readInt16BE(body);
      frames = buf.readUInt32BE(body + 2);
      bits = buf.readInt16BE(body + 6);
      rate = Math.round(extended80ToFloat(buf.subarray(body + 8, body + 18)));
      if (formType === 'AIFC' && size >= 22) compression = buf.toString('latin1', body + 18, body + 22);
    } else if (id === 'APPL' && size >= 4 && buf.toString('latin1', body, body + 4) === 'op-1') {
      const raw = buf.toString('utf8', body + 4, body + size).replace(/\0+$/, '');
      try {
        applJson = JSON.parse(raw);
      } catch {
        applJson = null;
      }
    } else if (id === 'SSND') {
      ssndOffset = buf.readUInt32BE(body);
      ssndStart = body + 8 + ssndOffset;
      ssndLen = size - 8 - ssndOffset;
    }
    pos = body + size + (size & 1);
  }
  if (ssndStart < 0 || channels < 1 || rate < 1 || bits !== 16) return null;
  const framesToRead = Math.min(frames, Math.floor(ssndLen / 2 / channels));
  const mono = new Float32Array(framesToRead);
  const le = compression === 'sowt';
  for (let i = 0; i < framesToRead; i++) {
    const o = ssndStart + i * channels * 2; // mono ou canal 0
    mono[i] = le ? buf.readInt16LE(o) / 32768 : buf.readInt16BE(o) / 32768;
  }
  return { mono, sampleRate: rate, channels, bits, frames: framesToRead, formType, compression, applJson };
}

// ---- analyse d'un kit ---------------------------------------------------------

export interface KitAnalysis {
  file: string;
  name: string;
  bytes: number;
  conforms: boolean;
  formType: string;
  compression: string;
  sampleRate: number;
  durationSec: number;
  pads: number;
  distinct: number;
  withinBudget: boolean;
  convention: ReturnType<typeof assignConventionPads>;
  problems: string[];
}

export function analyseKit(file: string, buf: Buffer): KitAnalysis {
  const meta = readOp1PatchMeta(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const problems: string[] = [];
  if (!meta.conforms) problems.push('non conforme (rate/bits/canaux/APPL op-1)');
  if (meta.durationSec > OP1_MAX_DRUM_SEC + 0.01) problems.push(`durée ${meta.durationSec.toFixed(2)} s > 12 s`);

  const wav = decodeAiff(buf);
  const json = (meta.json ?? wav?.applJson ?? null) as {
    name?: string;
    start?: number[];
    end?: number[];
  } | null;

  let pads = 0;
  let distinct = 0;
  let withinBudget = true;
  let convention: KitAnalysis['convention'] = assignConventionPads([]);
  const candidates: PadCandidate[] = [];

  if (wav && json && Array.isArray(json.start) && Array.isArray(json.end)) {
    const seen = new Set<string>();
    let timeline = 0;
    for (let i = 0; i < 24; i++) {
      const s = json.start[i] ?? 0;
      const e = json.end[i] ?? 0;
      if (e <= s) continue;
      pads++;
      const key = `${s}:${e}`;
      if (!seen.has(key)) {
        seen.add(key);
        distinct++;
      }
      timeline += (e - s) / (OP1_SAMPLE_RATE * (OP1_MARKER_END / (OP1_SAMPLE_RATE * OP1_MAX_DRUM_SEC)));
      const startSec = drumMarkerToSeconds(s);
      const endSec = drumMarkerToSeconds(e);
      const a = Math.max(0, Math.min(wav.mono.length, Math.floor(startSec * wav.sampleRate)));
      const b = Math.max(a, Math.min(wav.mono.length, Math.ceil(endSec * wav.sampleRate)));
      if (b > a) candidates.push({ pad: i + 1, measurement: measureSound(wav.mono.subarray(a, b), wav.sampleRate) });
    }
    withinBudget = timeline <= OP1_MAX_DRUM_SEC + 0.02;
    if (!withinBudget) problems.push(`timeline ${timeline.toFixed(2)} s > 12 s`);
    convention = assignConventionPads(candidates);
  } else {
    problems.push('pas de marqueurs op-1 exploitables');
  }

  return {
    file: path.basename(file),
    name: String(json?.name ?? path.basename(file, '.aif')),
    bytes: buf.length,
    conforms: meta.conforms,
    formType: meta.formType || wav?.formType || '',
    compression: wav?.compression ?? '',
    sampleRate: meta.sampleRate || wav?.sampleRate || 0,
    durationSec: meta.durationSec,
    pads,
    distinct,
    withinBudget,
    convention,
    problems,
  };
}

/** Table agrégée dans le format exact du plugin rythmes (data/convention-pads.json). */
export function conventionTablePlugin(kits: KitAnalysis[]) {
  return {
    does: 'convention de frappe du séquenceur rythmes : une ligne = un pad, par kit',
    source:
      'mesures Resonance (portage de tools/op1drumstudy.py du dépôt Az-OP-1-firmware-) sur les pads de chaque kit',
    rows: [...CONVENTION_ROLES],
    labels: CONVENTION_ROLE_LABELS,
    kits: kits.map((k) => ({
      name: k.name,
      file: k.file,
      distinct: k.distinct,
      rows: k.convention.rows,
      evidence: k.convention.evidence,
      notes: k.convention.notes,
    })),
  };
}

// ---- main ---------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const machineRoot = path.resolve(args[0] ?? '');
  const outArg = args.indexOf('--out');
  const OUT = outArg >= 0 ? path.resolve(args[outArg + 1]) : null;
  const WRITE_CONVENTIONS = args.includes('--write-conventions');
  const importArg = args.indexOf('--import');
  const IMPORT_TO = importArg >= 0 ? path.resolve(args[importArg + 1]) : null;

  if (!machineRoot || !fs.existsSync(path.join(machineRoot, 'drum', 'user'))) {
    console.error('usage: npx tsx tools/analyse-machine-op1.mts <racine-machine> [--out dossier] [--write-conventions] [--import bibliothèque]');
    process.exit(2);
  }

  const drumUser = path.join(machineRoot, 'drum', 'user');
  const files = (await fsp.readdir(drumUser)).filter((f) => /\.aif$/i.test(f)).sort();
  console.log(`analyse de la machine ${machineRoot} — ${files.length} kits dans drum/user\n`);

  const kits: KitAnalysis[] = [];
  for (const f of files) {
    const buf = await fsp.readFile(path.join(drumUser, f));
    const a = analyseKit(path.join(drumUser, f), buf);
    kits.push(a);
    const rows = CONVENTION_ROLES.map((r) => `${r}=${a.convention.rows[r]}`).join(' ');
    console.log(
      `  ${a.file.padEnd(22)} ${a.conforms ? 'conforme' : 'NON conforme'}  ${a.formType}/${a.compression} ${a.sampleRate} Hz  ${a.durationSec.toFixed(2)} s  pads ${a.pads} (distinct ${a.distinct})  ${a.problems.length ? '⚠ ' + a.problems.join('; ') : ''}`
    );
    console.log(`      nom="${a.name}"  convention: ${rows}`);
  }

  const table = conventionTablePlugin(kits);
  const report = {
    machine: machineRoot,
    at: new Date().toISOString(),
    kits: kits.map((k) => ({ ...k, convention: undefined, rows: k.convention.rows, evidence: k.convention.evidence, notes: k.convention.notes })),
    conventionTable: table,
  };

  if (OUT) {
    await fsp.mkdir(OUT, { recursive: true });
    await fsp.writeFile(path.join(OUT, `analyse-machine-${path.basename(machineRoot)}-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(report, null, 2), 'utf8');
    await fsp.writeFile(path.join(OUT, 'convention-pads.json'), JSON.stringify(table, null, 2), 'utf8');
    console.log(`\nrapport + convention-pads.json écrits dans ${OUT}`);
  }

  if (WRITE_CONVENTIONS) {
    const convDir = path.join(machineRoot, 'conventions');
    await fsp.mkdir(convDir, { recursive: true });
    for (const k of kits) {
      const one = conventionTablePlugin([k]);
      await fsp.writeFile(path.join(convDir, `${k.file.replace(/\.aif$/i, '')}.convention-pads.json`), JSON.stringify(one, null, 2), 'utf8');
    }
    await fsp.writeFile(path.join(convDir, 'convention-pads.json'), JSON.stringify(table, null, 2), 'utf8');
    console.log(`conventions écrites sur la machine: ${convDir} (${kits.length} par kit + agrégé convention-pads.json)`);
  }

  if (IMPORT_TO) {
    const label = machineRoot.replace(/[:\\]/g, '') || 'machine';
    const dest = path.join(IMPORT_TO, '03_HARDWARE', 'OP-1_DRUM_PATCHES', `from-machine-${label}-${new Date().toISOString().slice(0, 10)}`);
    await fsp.mkdir(dest, { recursive: true });
    const originaux = files.filter((f) => !/^az_/i.test(f));
    for (const f of originaux) {
      await fsp.copyFile(path.join(drumUser, f), path.join(dest, f));
    }
    console.log(`kits originaux de la machine importés: ${dest} (${originaux.length}/${files.length} fichiers, az_* ignorés — déjà nôtres)`);
  }

  const nonConformes = kits.filter((k) => !k.conforms).length;
  console.log(`\n${kits.length} kits analysés, ${nonConformes} non conformes, ${kits.filter((k) => k.withinBudget).length} dans le budget 12 s`);
  process.exit(nonConformes > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
