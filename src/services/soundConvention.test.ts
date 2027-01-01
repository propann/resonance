import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifySound, PAD_SUGGESTED_FAMILY, ROLE_FAMILIES, ROLE_PADS } from './op1KitPlacement';
import { generateStandardSampleName } from './sampleNamingConvention';
import { audioBufferToWavBlob } from './audioConverter';
import { decodeWav } from '../../tools/wav-node.mts';
import { calculateTruePeakDb, measureLufs } from './audioLoudnessStandard';
import type { SampleItem } from '../types/sample';
import { conventionTables, fillConvention, soundConvention } from './soundConvention';

const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

describe('convention des sons : le document dit ce que fait le code', () => {
  it('CONVENTION.md est à jour (sinon : npm run convention)', () => {
    const doc = read('CONVENTION.md');
    expect(doc.match(/<!-- convention:\w+ -->/g)).toHaveLength(Object.keys(conventionTables()).length);
    expect(doc).toBe(fillConvention(doc, conventionTables()));
  });
  it('docs/convention-sons.json est à jour (sinon : npm run convention)', () => {
    expect(JSON.parse(read('docs/convention-sons.json'))).toEqual(JSON.parse(JSON.stringify(soundConvention())));
  });
  it('les valeurs écrites dans le texte sont celles du code', () => {
    const c = soundConvention();
    const doc = read('CONVENTION.md').replaceAll(',', '.');
    for (const value of [`**${c.levels.oneShotLufs} LUFS**`, `**${c.levels.loopLufs} LUFS**`, `**${c.levels.libraryTruePeakDb} dB**`, `**${c.levels.kitPeakDbfs} dB**`,
      `**${c.drum.format.maxSeconds} secondes pour`, `**${c.synth.format.maxSeconds} secondes au plus**`,
      `| ${c.drum.distinctSounds.pro} sons différents`, `au moins ${c.drum.distinctSounds.compact} sons différents`]) expect(doc).toContain(value);
  });
  it('chaque repère accepte la famille conseillée pour son pad', () => {
    expect(soundConvention().drum.pads).toHaveLength(24);
    for (const role of Object.keys(ROLE_PADS) as (keyof typeof ROLE_PADS)[]) {
      expect(ROLE_FAMILIES[role]).toContain(PAD_SUGGESTED_FAMILY[ROLE_PADS[role] - 1]);
    }
  });
  it('un tom grave est un bon tom, un son aigu n’en est pas un', () => {
    const sound = (dominant: number) => classifySound({ dominant, ms: 300, dbfs: -12, high: 0, peak: 0.5 } as Parameters<typeof classifySound>[0]);
    expect(ROLE_FAMILIES.tom).toContain(sound(110));
    expect(ROLE_FAMILIES.tom).not.toContain(sound(7000));
  });
  it('le nom ne porte une note que pour un son accordé, un tempo que pour une boucle', () => {
    const name = (type: string, isLoop = false) => generateStandardSampleName({ name: 'Essai', type, isLoop, category: isLoop ? 'loop' : 'one-shot', key: 'F# min', bpm: 120 } as SampleItem);
    expect(name('kick')).toBe('AZ_Kick_Essai');
    expect(name('bass')).toBe('AZ_Bass_Essai_F#m');
    expect(name('kick', true)).toBe('AZ_Kick_Essai_120');
  });
  it('un fichier exporté arrive au volume et sous la crête annoncés', async () => {
    const data = Float32Array.from({ length: 44100 }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 80 * i) / 44100));
    const buffer = { length: data.length, sampleRate: 44100, duration: 1, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
    const wav = decodeWav(Buffer.from(await audioBufferToWavBlob(buffer, { loudnessMatch: true, targetLufs: -18 }).arrayBuffer()))!;
    const out = { length: wav.channels[0].length, sampleRate: wav.sampleRate, numberOfChannels: 1, getChannelData: () => wav.channels[0] } as unknown as AudioBuffer;
    expect(Math.abs(measureLufs(out) + 18)).toBeLessThanOrEqual(0.2);
    expect(calculateTruePeakDb(out)).toBeLessThanOrEqual(soundConvention().levels.libraryTruePeakDb);
  });
});
