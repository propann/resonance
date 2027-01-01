import { it, expect } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { encodeWav24, decodeWav } from '../../tools/wav-node.mts';
it('real CLI dry-run touches nothing, apply writes only derived copies, repeat no overwrite', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'resonance-slice-fixture-'));
  try {
    const input = path.join(root, '02_LOOPS', '01_DRUM_LOOPS');
    mkdirSync(input, { recursive: true });
    const source = path.join(input, 'Probe.wav');
    const rate = 24000;
    const data = Float32Array.from({ length: rate * 2 }, (_, i) => {
      const t = i / rate;
      return [0.2, 0.7, 1.3].some((s) => t >= s && t < s + 0.05) ? 0.3 * Math.sin(i / 9) : 0;
    });
    const bytes = encodeWav24([new Float32Array(data.length), data], rate);
    writeFileSync(source, bytes);
    const run = (...args: string[]) =>
      spawnSync(process.execPath, ['--import', 'tsx', 'tools/decoupe-loops.mts', root, ...args], {
        encoding: 'utf8',
      });
    expect(run().status).toBe(0);
    expect(existsSync(path.join(root, '00_RECEPTION'))).toBe(false);
    expect(readFileSync(source)).toEqual(bytes);
    const first = run('--apply');
    expect(first.status, first.stderr).toBe(0);
    const output = path.join(root, '00_RECEPTION', 'LOOP_SLICES');
    const dest = path.join(output, readdirSync(output)[0]);
    const manifest = JSON.parse(readFileSync(path.join(dest, 'MANIFEST.json'), 'utf8'));
    expect(manifest.outputs).toHaveLength(3);
    expect(manifest.source.channels).toBe(2);
    expect(decodeWav(readFileSync(path.join(dest, manifest.outputs[0].fileName)))?.bitDepth).toBe(
      32
    );
    const snapshot = readdirSync(dest).map((f) => readFileSync(path.join(dest, f)));
    expect(run('--apply').status).toBe(0);
    expect(readdirSync(dest).map((f) => readFileSync(path.join(dest, f)))).toEqual(snapshot);
    expect(readFileSync(source)).toEqual(bytes);
    expect(run('--from', '../', '--apply').status).not.toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
