import { expect, it } from 'vitest';
import { auditFiling, collectionOf } from '../../tools/audit-rangement.mts';

const D = '01_ONE_SHOTS/01_DRUMS';

it('signale un son contredit par son nom d’origine, et se tait sur les autres', () => {
  const audit = auditFiling([
    `${D}/04_CLAPS/AZ_Clap_Electroshock_V_VEH3_Percussion_120.wav`,
    `${D}/01_KICKS/AZ_Kick_VFOB1_Kick_089.wav`,
    `${D}/04_CLAPS/AZ_Clap_Slice_07_20.wav`,
    '01_ONE_SHOTS/02_BASS_808/AZ_808_VEC2_Bass_03.wav',
    '02_LOOPS/01_DRUM_LOOPS/AZ_Loop_Kick_128.wav',
  ]);
  expect(audit.suspects).toEqual([
    { fichier: `${D}/04_CLAPS/AZ_Clap_Electroshock_V_VEH3_Percussion_120.wav`, dit: 'percussion', conseille: `${D}/06_PERCS` },
  ]);
  expect(audit.oneShots).toBe(4);
  expect(audit.verite.map((v) => v.type)).toEqual(['percussion', 'kick', 'bass']);
  expect(audit.parDossier[`${D}/04_CLAPS`]).toEqual({ sons: 2, nommes: 1, accord: 0 });
});

it('reconnaît la collection quel que soit le préfixe', () => {
  expect(collectionOf('AZ_Clap_Electroshock_V_VEH3_Percussion_120.wav')).toBe('VEH3');
  expect(collectionOf('AZ_Kick_VEH3_Kick_02.wav')).toBe('VEH3');
  expect(collectionOf('AZ_Kick_XF_KickA_093.wav')).toBe('XF');
  expect(collectionOf('AZ_Lead_Piano18.wav')).toBe('PIANO');
});
