/**
 * Tests du format synth patch OP-1 Field (aeoner) — structure mesurée sur
 * les 25 fichiers officiels (docs/PACKS-OFFICIELS-OP1.md) :
 * FORM/AIFC, FVER 0xA2805140, COMM 64 o « sowt » 2 canaux 264 596 frames,
 * APPL 1 028 o « op-1 » + JSON complété d'espaces à 1 024 o, SSND 1 058 392 o.
 */
import { describe, expect, it } from 'vitest';
import {
  AIFC_VERSION,
  OP1_APPL_SIGNATURE,
  OP1_SYNTH_FRAMES,
  OP1_SYNTH_JSON_BYTES,
  clampSynthParam,
  decodeSynthPatchAudio,
  defaultSynthPatchJson,
  encodeOp1SynthPatch,
  encodeSynthPatchJson,
  fitSynthFrames,
  readOp1SynthPatchInfo,
} from './op1SynthPatch';

const view = (blob: Blob) =>
  blob.arrayBuffer().then((b) => new Uint8Array(b));

describe('clampSynthParam', () => {
  it('adsorbe dans la plage machine 0..32767', () => {
    expect(clampSynthParam(-5)).toBe(0);
    expect(clampSynthParam(40000)).toBe(32767);
    expect(clampSynthParam(1234.6)).toBe(1235);
    expect(clampSynthParam(Number.NaN)).toBe(0);
  });
});

describe('encodeSynthPatchJson', () => {
  it('complète le JSON par des espaces à exactement 1024 octets', () => {
    const meta = defaultSynthPatchJson('test', 261.625375);
    const bytes = encodeSynthPatchJson(meta);
    expect(bytes.length).toBe(OP1_SYNTH_JSON_BYTES);
    const json = JSON.parse(new TextDecoder().decode(bytes));
    expect(json.name).toBe('test');
    // le remplissage est fait d'espaces, pas de zéros
    expect(bytes[bytes.length - 1]).toBe(0x20);
  });

  it('refuse un JSON plus long que 1024 octets', () => {
    const meta = { ...defaultSynthPatchJson('a', 440), name: 'x'.repeat(2000) };
    expect(() => encodeSynthPatchJson(meta)).toThrow();
  });
});

describe('encodeOp1SynthPatch', () => {
  const left = new Float32Array(OP1_SYNTH_FRAMES).fill(0.5);
  const right = new Float32Array(OP1_SYNTH_FRAMES).fill(-0.25);
  const meta = defaultSynthPatchJson('mon patch', 220);

  it('écrit la structure exacte des fichiers officiels', async () => {
    const bytes = await view(encodeOp1SynthPatch(left, right, meta));
    const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
    const be32 = (o: number) => new DataView(bytes.buffer).getUint32(o, false);

    expect(bytes.length).toBe(1059532); // taille exacte d'un aeoner
    expect(tag(0)).toBe('FORM');
    expect(be32(4)).toBe(1059524); // FORM payload
    expect(tag(8)).toBe('AIFC');
    expect(tag(12)).toBe('FVER');
    expect(be32(16)).toBe(4);
    expect(be32(20)).toBe(AIFC_VERSION); // 0xA2805140
    expect(tag(24)).toBe('COMM');
    expect(be32(28)).toBe(64); // COMM AIFC complet
    expect(tag(96)).toBe('APPL');
    expect(be32(100)).toBe(1028); // 'op-1' + 1024 de JSON
    expect(tag(104)).toBe(OP1_APPL_SIGNATURE);
    expect(tag(1132)).toBe('SSND');
    expect(be32(1136)).toBe(1058392); // 8 + 264596 × 2 × 2
  });

  it('écrit le COMM AIFC : 2 canaux, 264 596 frames, 16 bits, sowt', async () => {
    const bytes = await view(encodeOp1SynthPatch(left, right, meta));
    const dv = new DataView(bytes.buffer);
    const comm = 32; // payload COMM
    expect(dv.getInt16(comm, false)).toBe(2); // canaux
    expect(dv.getUint32(comm + 2, false)).toBe(OP1_SYNTH_FRAMES);
    expect(dv.getInt16(comm + 6, false)).toBe(16); // bits
    // 44 100 Hz en IEEE 754 80 bits étendu : exposant 0x400E, mantisse 0x44AC
    expect(dv.getUint16(comm + 8, false)).toBe(0x400e);
    expect(dv.getUint16(comm + 10, false)).toBe(0xac44);
    expect(String.fromCharCode(bytes[comm + 18], bytes[comm + 19], bytes[comm + 20], bytes[comm + 21])).toBe('sowt');
    expect(bytes[comm + 22]).toBe(41); // pstring
  });

  it('écrit le PCM petit-boutiste (sowt)', async () => {
    const bytes = await view(encodeOp1SynthPatch(left, right, meta));
    const dv = new DataView(bytes.buffer);
    const data = 1140 + 8; // payload SSND : offset + blockSize + données
    expect(dv.getInt16(data, true)).toBe(0x3fff); // 0.5 × 0x7FFF → petit-boutiste
    expect(dv.getInt16(data + 2, true)).toBe(-0x2000); // -0.25
  });

  it('refuse des buffers qui ne font pas le budget exact', () => {
    expect(() => encodeOp1SynthPatch(new Float32Array(10), right, meta)).toThrow();
    expect(() =>
      encodeOp1SynthPatch(new Float32Array(OP1_SYNTH_FRAMES + 1), right, meta)
    ).toThrow();
  });
});

describe('readOp1SynthPatchInfo + decodeSynthPatchAudio', () => {
  const left = new Float32Array(OP1_SYNTH_FRAMES);
  const right = new Float32Array(OP1_SYNTH_FRAMES);
  for (let i = 0; i < OP1_SYNTH_FRAMES; i++) {
    left[i] = Math.sin((i / 100) * Math.PI) * 0.8;
    right[i] = -left[i];
  }
  const meta = defaultSynthPatchJson('roundtrip', 261.625375);

  it("relit le JSON et l'en-tête écrits", async () => {
    const bytes = await view(encodeOp1SynthPatch(left, right, meta));
    const info = readOp1SynthPatchInfo(bytes)!;
    expect(info).not.toBeNull();
    expect(info.meta.name).toBe('roundtrip');
    expect(info.meta.base_freq).toBeCloseTo(261.625375, 4);
    expect(info.meta.type).toBe('sampler');
    expect(info.meta.synth_version).toBe(3);
    expect(info.meta.knobs).toHaveLength(8);
    expect(info.meta.adsr).toHaveLength(8);
    expect(info.channels).toBe(2);
    expect(info.frames).toBe(OP1_SYNTH_FRAMES);
    expect(info.compression).toBe('sowt');
    expect(info.sampleRate).toBeCloseTo(44100, 0);
  });

  it("décode l'audio petit-boutiste à l'identique", async () => {
    const bytes = await view(encodeOp1SynthPatch(left, right, meta));
    const audio = decodeSynthPatchAudio(bytes)!;
    expect(audio.frames).toBe(OP1_SYNTH_FRAMES);
    expect(audio.left[150]).toBeCloseTo(left[150], 4);
    expect(audio.right[150]).toBeCloseTo(right[150], 4);
  });

  it('retourne null sur un fichier sans chunk APPL op-1', () => {
    expect(readOp1SynthPatchInfo(new Uint8Array(64))).toBeNull();
  });
});

describe('fitSynthFrames', () => {
  it('tranche ou complète au budget exact, mono → stéréo', () => {
    const mono = {
      sampleRate: 44100,
      length: 1000,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(1000).fill(0.7),
    };
    const fitted = fitSynthFrames(mono);
    expect(fitted.left.length).toBe(OP1_SYNTH_FRAMES);
    expect(fitted.right.length).toBe(OP1_SYNTH_FRAMES);
    expect(fitted.left[0]).toBeCloseTo(0.7, 5);
    expect(fitted.right[0]).toBeCloseTo(0.7, 5); // canal dupliqué
    expect(fitted.left[OP1_SYNTH_FRAMES - 1]).toBe(0); // silence
  });

  it('rééchantillonne 22,05 kHz vers 44,1 kHz', () => {
    const src = {
      sampleRate: 22050,
      length: 2205,
      numberOfChannels: 2,
      getChannelData: (c: number) => new Float32Array(2205).fill(c === 0 ? 0.9 : -0.9),
    };
    const fitted = fitSynthFrames(src);
    // 2205 frames à 22,05 kHz → 4410 frames à 44,1 kHz
    expect(fitted.left[4409]).toBeCloseTo(0.9, 5);
    expect(fitted.right[4409]).toBeCloseTo(-0.9, 5);
    expect(fitted.left[4410]).toBe(0); // fin du son → silence
  });
});
