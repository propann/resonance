import { expect, it } from 'vitest';
import { kitContents } from './kitCatalogue';

const pads = (...sources: string[]) => ({ pads: sources.map((source, i) => ({ pad: i + 1, source })) });
const D = '01_ONE_SHOTS/01_DRUMS';

it('dit ce que contient un kit, sans compter deux fois le même son', () => {
  expect(kitContents(pads(`${D}/01_KICKS/a.wav`, `${D}/01_KICKS/b.wav`, `${D}/02_SNARES/c.wav`, `${D}/01_KICKS/a.wav`)))
    .toBe('2 kicks, 1 caisse claire · 1 pad en doublon');
});
it('range basses, sons mélodiques et dossiers inconnus sans rien inventer', () => {
  expect(kitContents(pads('01_ONE_SHOTS/02_BASS_808/a.wav', '01_ONE_SHOTS/03_MELODIC/b.wav', 'ailleurs/c.wav', 'ailleurs/d.wav')))
    .toBe('1 basse, 1 son mélodique, 2 autres');
  expect(kitContents(pads())).toBe('Aucun son');
});
