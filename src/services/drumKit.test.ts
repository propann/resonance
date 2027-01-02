// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { kitContents, kitShelf, AIFF_GROUP, DRUM_GROUP, MIXED_GROUP } from './kitCatalogue';
import { writeOp1Aiff, secondsToDrumMarker } from './hardware/op1og';
import { autoPopulate24Op1Slots, drumKind, OP1_DEFAULT_CATEGORIES } from './op1Composite';
import { KIND_PEAK_DBFS, KIND_TYPE, PAD_KIND, type DrumKind } from './op1KitPlacement';
import { validatePack } from './op1Pack';
import { listPackFiles, readPackFile } from './op1PackTransfer';
import type { DesktopFS } from './desktopBridge';
import type { SampleItem, SampleType } from '../types/sample';

const sound = (id: string, type: SampleType, isLoop = false) =>
  ({ id, name: id, type, isLoop, category: isLoop ? 'loop' : 'one-shot' }) as SampleItem;

it('les 24 pads ne demandent que de la batterie, et les deux tables disent la même chose', () => {
  expect(OP1_DEFAULT_CATEGORIES.map((pad) => drumKind({ name: pad.label, type: pad.suggestedType, category: 'one-shot', isLoop: false }))).toEqual(PAD_KIND);
});

it('un kit automatique laisse de côté instruments, voix, effets et boucles', () => {
  const others = (['bass', '808', 'lead', 'pad', 'vocal', 'fx'] as SampleType[]).map((type) => sound(`x-${type}`, type));
  const drums = PAD_KIND.map((kind, i) => sound(`${kind === 'open-hat' ? 'Open_Hat' : kind}-${i}`, KIND_TYPE[kind]));
  const slots = autoPopulate24Op1Slots([...others, sound('x-boucle', 'kick', true), ...drums]);
  expect(slots.map((slot) => drumKind(slot.sampleItem!))).toEqual(PAD_KIND);
  expect(new Set(slots.map((slot) => slot.sampleItem!.id)).size).toBe(24);
  expect(autoPopulate24Op1Slots(others).some((slot) => slot.sampleItem)).toBe(false);
  // Choisis exprès par l'utilisateur, ils sont gardés.
  expect(autoPopulate24Op1Slots(others, true).some((slot) => slot.sampleItem)).toBe(true);
});

it('le rayon dépend du contenu', () => {
  const pack = (...sources: string[]) => ({ pads: sources.map((source, i) => ({ pad: i + 1, source })) });
  const kick = '01_ONE_SHOTS/01_DRUMS/01_KICKS/a.wav';
  expect(kitShelf(pack(kick))).toBe(DRUM_GROUP);
  expect(kitShelf(pack(kick, '02_LOOPS/02_MELODIC_LOOPS/b.wav'))).toBe(MIXED_GROUP);
  expect(kitShelf(pack('03_HARDWARE/k.aif'))).toBe(AIFF_GROUP);
  expect(kitShelf(pack())).toBe(MIXED_GROUP);
});

afterEach(() => Reflect.deleteProperty(window, 'resonanceFS'));
it('un kit .aif de la machine est listé et s’ouvre touche par touche', async () => {
  const at = (...seconds: number[]) => seconds.map(secondsToDrumMarker);
  const aif = await writeOp1Aiff(new Float32Array(44100).fill(0.1), {
    type: 'drum', name: 'essai', start: at(0, 0.25, 0.5), end: at(0.2, 0.45, 0.5), volume: [8192, 4096, 8192], pitch: [0, 3, 0], playmode: [8192, 8192, 8192], reverse: [8192, 8192, 8192],
  }).arrayBuffer();
  const dir = '03_HARDWARE/OP-1_DRUM_PATCHES';
  const file = (name: string) => ({ name, isFile: true }), folder = (name: string) => ({ name, isFile: false });
  window.resonanceFS = {
    readDir: async (rel: string) => (rel === dir ? [file('AZ_A_KIT.pack.json'), file('AZ_A_KIT.aif'), file('seul.aif'), folder('from-machine-F'), folder('anciens')] : [file('1.aif'), file('notes.txt')]),
    readFile: async () => aif,
  } as unknown as DesktopFS;
  expect(await listPackFiles()).toEqual([`${dir}/AZ_A_KIT.pack.json`, `${dir}/from-machine-F/1.aif`, `${dir}/seul.aif`]);
  const pack = await readPackFile(`${dir}/from-machine-F/1.aif`);
  expect(validatePack(pack, { draft: true })).toEqual([]);
  expect(pack.pads).toHaveLength(2); // la troisième touche est vide
  expect(pack.pads[1]).toMatchObject({ pad: 2, volume: 4096, pitch: 3, source: `${dir}/from-machine-F/1.aif` });
  expect(pack.pads[1].sourceStartSec).toBeCloseTo(0.25, 3);
  expect(kitContents(pack)).toContain('2 touches');
});

it('les places suivent les kits d’usine : toms entre les charlestons, ride et crash à part', () => {
  const at = (kind: DrumKind) => PAD_KIND.flatMap((k, i) => (k === kind ? [i + 1] : []));
  expect({ kick: at('kick'), snare: at('snare'), rim: at('rim'), clap: at('clap'), shaker: at('shaker'), chat: at('hihat'), ohat: at('open-hat'), tom: at('tom'), ride: at('ride'), crash: at('crash') })
    .toEqual({ kick: [1, 2], snare: [3, 4], rim: [5], clap: [6], shaker: [7], chat: [9], ohat: [11], tom: [8, 10, 12], ride: [14], crash: [16] });
  const named = (name: string, type: SampleType) => drumKind(sound(name, type));
  expect([named('AZ_Snare_Rimshot_2', 'snare'), named('AZ_Percussion_FloorTom', 'percussion'), named('AZ_Percussion_Custom', 'percussion'), named('AZ_Cymbal_Ride_1', 'cymbal'), named('AZ_Cymbal_Override', 'cymbal')])
    .toEqual(['rim', 'tom', 'percussion', 'ride', 'cymbal']);
});

it('les volumes suivent l’équilibre d’usine : le charleston reste derrière le kick, sans toucher au son d’origine', () => {
  const pcm = Float32Array.from({ length: 4410 }, (_, i) => 0.5 * Math.sin(i / 20));
  const audioBuffer = { numberOfChannels: 1, length: pcm.length, sampleRate: 44100, duration: 0.1, getChannelData: () => pcm } as unknown as AudioBuffer;
  const sources = [{ ...sound('Kick_A', 'kick'), audioBuffer, loudnessGainDb: 3 }, { ...sound('Hat_A', 'hihat'), audioBuffer, loudnessGainDb: 3 }];
  const slots = autoPopulate24Op1Slots(sources);
  const final = (pad: number) => 20 * Math.log10(0.5) + slots[pad - 1].sampleItem!.loudnessGainDb!;
  expect(final(1)).toBeCloseTo(KIND_PEAK_DBFS.kick, 1);
  expect(final(9)).toBeCloseTo(KIND_PEAK_DBFS.hihat, 1);
  expect(sources.map((s) => s.loudnessGainDb)).toEqual([3, 3]);
});
