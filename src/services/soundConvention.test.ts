import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifySound, PAD_SUGGESTED_FAMILY, ROLE_FAMILIES, ROLE_PADS } from './op1KitPlacement';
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
});
