import { expect, it } from 'vitest';
import { decide, vendorWord, type Hearing } from '../../tools/avis-ia.mts';
import { countAttacks, detectLoopVsOneShot } from './audioAnalyzer';

const hearing = (p: number[]): Hearing => ({ classes: ['bass', 'cymbal', 'hihat', 'kick', 'snare'], sounds: { s: p } });

it('lit le mot du fabricant dans le nom, puis dans un dossier précis, jamais dans un fourre-tout', () => {
  expect(vendorWord('Roland TR-909/Hi Hats/x1.wav')).toBe('hihat');
  expect(vendorWord('Roland MC-303/Snaredrums/Rimsd1.wav')).toBe('snare');
  expect(vendorWord('Synthesized Drums/SN2_DNC.WAV')).toBe('snare');
  expect(vendorWord('Cymbals/606ch.wav')).toBe('hihat');
  expect(vendorWord('Drums & Percussion/SGOCGA26-.wav')).toBeUndefined();
  expect(vendorWord('Synthesized Drums/17PC01.WAV')).toBeUndefined();
  expect(vendorWord('Bass Drums/B12.wav')).toBe('kick');
});

it('range quand le nom et l’IA sont d’accord, sinon demande une vérification', () => {
  expect(decide('Snares/a.wav', hearing([0, 0, 0.1, 0.1, 0.8]), 's')).toMatchObject({ type: 'snare', confidence: 0.8 });
  expect(decide('a/808 01.wav', hearing([0.7, 0, 0, 0.3, 0]), 's')).toMatchObject({ type: '808' });
  expect(decide('Snares/a.wav', hearing([0, 0.9, 0.05, 0, 0.05]), 's')).toHaveProperty('review');
  expect(decide('a/B12.wav', hearing([0, 0, 0, 0.95, 0.05]), 's')).toMatchObject({ type: 'kick' });
  expect(decide('a/B12.wav', hearing([0, 0, 0, 0.7, 0.3]), 's')).toHaveProperty('review');
  // Le réseau v7 dit lui-même à partir de quand il peut décider seul.
  expect(decide('a/B12.wav', { ...hearing([0, 0, 0, 0.7, 0.3]), alone: { kick: 0.7 } }, 's')).toMatchObject({ type: 'kick' });
  expect(decide('a/B12.wav', { ...hearing([0, 0, 0, 0.95, 0.05]), alone: { snare: 0.7 } }, 's')).toHaveProperty('review');
  // L'IA confond trop le charleston pour décider seule.
  expect(decide('a/B12.wav', hearing([0, 0, 0.99, 0, 0]), 's')).toHaveProperty('review');
  expect(decide('a/B12.wav', hearing([0, 0, 0, 1, 0]), 'inconnu')).toBeUndefined();
});

const sound = (seconds: number, every?: number) => {
  const rate = 8000, data = Float32Array.from({ length: seconds * rate }, (_, i) => {
    const t = every ? (i / rate) % every : i / rate;
    return Math.exp(-t * (every ? 25 : 2)) * Math.sin(i * 1.3);
  });
  return { duration: seconds, sampleRate: rate, length: data.length, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer;
};

it('une cymbale dont la durée tombe sur une mesure n’est pas une boucle', () => {
  expect(countAttacks(sound(2))).toBe(1);
  expect(detectLoopVsOneShot(sound(2), 'Crash_001.wav', 120).isLoop).toBe(false);
  expect(countAttacks(sound(2, 0.25))).toBe(8);
  expect(detectLoopVsOneShot(sound(2, 0.25), 'x.wav', 120).isLoop).toBe(true);
});
