import { describe, expect, it } from 'vitest';

import { decide, decideCut } from '../../tools/avis-ia.mts';
import { cutSourceName, fileCuts } from '../../tools/ranger-decoupes.mts';
import { sourceTypeFromName } from './audioAnalyzer';
import { classifySampleForLibrary } from './proFolderOrganizer';
import type { SampleItem } from '../types/sample';

const classes = ['kick', 'snare', 'hihat', 'bass'];

describe('frappes découpées dans une boucle', () => {
  it('le nom de la boucle ne dit jamais quelle frappe c’est', () => {
    expect(sourceTypeFromName('AZ_Snare_BD_Rock_Beat_24_Coupe03')).toBeUndefined();
    expect(sourceTypeFromName('AZ_Clap_Slice_09_Gm_15')).toBeUndefined();
    expect(sourceTypeFromName('AZ_Clap_VEH3_Percussion_120')).toBe('percussion');
  });
  it('il faut l’IA et la mesure d’accord, sinon « à vérifier »', () => {
    expect(decideCut([0.8, 0.1, 0.1, 0], classes, 'grave', 0.3)).toMatchObject({ type: 'kick' });
    expect(decideCut([0.8, 0.1, 0.1, 0], classes, 'aigu court', 0.3)).toHaveProperty('review');
    expect(decideCut([0.6, 0.2, 0.2, 0], classes, 'grave', 0.3)).toHaveProperty('review');
    expect(decideCut([0, 0, 0, 1], classes, 'grave', 0.3)).toHaveProperty('review');
    expect(decideCut([0.8, 0.1, 0.1, 0], classes, 'grave', 4)).toHaveProperty('review');
    expect(decide('AZ_Clap_Slice_09.wav', { classes, sounds: { s: [1, 0, 0, 0] } }, 's')).toHaveProperty('review');
  });
  it('garde le nom de la boucle et refuse les boucles mélodiques', () => {
    const cut = { fichier: '01_ONE_SHOTS/01_DRUMS/04_CLAPS/AZ_Clap_Slice_4_343.wav', entendu: [0.9, 0, 0, 0.1], mesure: 'grave' as const, duree: 0.2 };
    const [drum, melodic, unknown] = fileCuts(classes, [
      { ...cut, boucle: '02_LOOPS/01_DRUM_LOOPS/AZ_Loop_Electroshock_V_VEC2_Loops_Breakbeat_064_Gm_71.wav' },
      { ...cut, boucle: '02_LOOPS/02_MELODIC_LOOPS/AZ_Loop_Piano.wav' }, cut]);
    expect(drum).toMatchObject({ type: 'kick', nom: 'VEC2_Breakbeat_064_71_Coupe04' });
    expect(melodic.type).toBe('other');
    expect(unknown).toMatchObject({ type: 'kick' });
    expect(unknown).not.toHaveProperty('nom');
    expect(cutSourceName(`AZ_Loop_${'Long_'.repeat(30)}07.wav`).length).toBeLessThanOrEqual(37);
  });
  it('« snares off » est un réglage, pas une caisse claire', () => {
    expect(sourceTypeFromName('AZ_Snare_Rack_Tom_Snares_Off_1')).toBe('percussion');
    expect(sourceTypeFromName('AZ_Kick_Kick_Snares_On_3')).toBe('kick');
    expect(sourceTypeFromName('AZ_Snare_Snare_Snares_On_4')).toBe('snare');
  });
  it('un son inconnu a son propre dossier', () => {
    expect(classifySampleForLibrary({ type: 'other', category: 'one-shot', isLoop: false, name: 'x' } as unknown as SampleItem).folderPath).toBe('/01_ONE_SHOTS/07_A_VERIFIER');
  });
});
