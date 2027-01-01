import { describe, expect, it } from 'vitest';
import {
  assignConventionPads,
  classifySound,
  CONVENTION_ROLES,
  measureSound,
  PAD_SUGGESTED_FAMILY,
  planKitPlacement,
  ROLE_PADS,
  type ConventionRole,
  type Op1SoundFamily,
  type PadCandidate,
  type PlaceableSound,
  type SoundMeasurement,
} from './op1KitPlacement';

/**
 * Everything here mirrors the reference tests of the firmware workshop
 * (Az-OP-1-firmware-: tools/test_op1padconvention.py and the synthetic
 * fixture of tools/op1drumstudy.py), so the two repos cannot drift apart
 * unnoticed.
 */

const RATE = 44100;

/** A decaying sine, like the reference `synthetic_patch` fixture. */
function decayingSine(hz: number, frames: number, amplitude = 0.6): Float32Array {
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    mono[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / RATE) * (1 - i / frames);
  }
  return mono;
}

/** Uniform white noise. */
function noise(frames: number, amplitude = 0.3): Float32Array {
  const mono = new Float32Array(frames);
  let seed = 12345;
  for (let i = 0; i < frames; i++) {
    // Deterministic xorshift: the test must not depend on Math.random.
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    mono[i] = ((seed >>> 0) / 0xffffffff - 0.5) * 2 * amplitude;
  }
  return mono;
}

/** A noisy decaying sine — a snare or a clap is never a pure tone. */
function noisyDecayingSine(hz: number, frames: number, sineAmp: number, noiseAmp: number): Float32Array {
  const tone = decayingSine(hz, frames, sineAmp);
  const grit = noise(frames, noiseAmp);
  const mono = new Float32Array(frames);
  for (let i = 0; i < frames; i++) mono[i] = tone[i] + grit[i] * (1 - i / frames);
  return mono;
}

/** A measurement slot, like the reference test's `slot(pad, dominant, ms)`. */
function slot(pad: number, dominant: number, ms: number, extra: Partial<SoundMeasurement> = {}): PadCandidate {
  return {
    pad,
    measurement: {
      dominant,
      ms,
      centroid: 0,
      low: 0,
      high: 0.1,
      peak: 0.5,
      dbfs: -8,
      ...extra,
    },
  };
}

describe('measureSound', () => {
  it('finds the dominant of a decaying 90 Hz sine, like the reference self-test', () => {
    const m = measureSound(decayingSine(90, 2048), RATE);
    expect(m.dominant).toBeGreaterThanOrEqual(80);
    expect(m.dominant).toBeLessThanOrEqual(100);
    expect(m.ms).toBeCloseTo((2048 / RATE) * 1000, 0);
    expect(m.peak).toBeGreaterThan(0.5);
    expect(m.dbfs).toBeGreaterThan(-30);
  });

  it('finds a 9 kHz sine in the high band', () => {
    const m = measureSound(decayingSine(9000, 2048), RATE);
    expect(m.dominant).toBeGreaterThan(8500);
    expect(m.dominant).toBeLessThan(9500);
    expect(m.high).toBeGreaterThan(0.6);
    expect(m.low).toBeLessThan(0.05);
  });

  it('measures white noise as mostly high energy', () => {
    const m = measureSound(noise(8192), RATE);
    expect(m.high).toBeGreaterThan(0.15);
  });

  it('returns zeros for anything too short to tell', () => {
    const m = measureSound(decayingSine(90, 32), RATE);
    expect(m.dominant).toBe(0);
    expect(m.centroid).toBe(0);
    expect(m.ms).toBeCloseTo((32 / RATE) * 1000, 3);
  });
});

describe('classifySound', () => {
  const base: SoundMeasurement = { dominant: 0, centroid: 0, low: 0, high: 0.1, ms: 200, peak: 0.5, dbfs: -8 };

  it('families match the reference thresholds', () => {
    expect(classifySound({ ...base, peak: 0.001 })).toBe('silence');
    expect(classifySound({ ...base, dbfs: -70 })).toBe('silence');
    expect(classifySound({ ...base, dominant: 90 })).toBe('grave');
    expect(classifySound({ ...base, dominant: 300 })).toBe('grave-médium');
    expect(classifySound({ ...base, dominant: 3000, ms: 200 })).toBe('aigu court');
    expect(classifySound({ ...base, dominant: 3000, ms: 600 })).toBe('aigu long');
    expect(classifySound({ ...base, dominant: 9000, ms: 200 })).toBe('aigu court');
    expect(classifySound({ ...base, high: 0.4 })).toBe('médium bruité');
    expect(classifySound({ ...base })).toBe('perc');
  });

  it('classifies the reference synthetic fixtures the same way', () => {
    expect(classifySound(measureSound(decayingSine(90, 2048), RATE))).toBe('grave');
    expect(classifySound(measureSound(decayingSine(9000, 2048), RATE))).toBe('aigu court');
  });
});

describe('assignConventionPads', () => {
  it('fills six distinct pads (reference: test_fills_six_distinct_pads)', () => {
    const kit = [
      slot(1, 60, 300),
      slot(2, 120, 900),
      slot(3, 8000, 90, { high: 0.6 }),
      slot(4, 9000, 600, { high: 0.5 }),
      slot(5, 1200, 200, { high: 0.4 }),
      slot(6, 2000, 300, { high: 0.3 }),
      slot(7, 4000, 250),
      slot(8, 10000, 120, { high: 0.7 }),
    ];
    const { rows } = assignConventionPads(kit);
    const pads = CONVENTION_ROLES.map((role) => rows[role]);

    expect(new Set(pads).size).toBe(6);
    expect(rows.kick).toBe(1); // the short low one, not the held note
    expect([3, 8]).toContain(rows.chat); // a short high one
    expect(pads.every((pad) => pad >= 1 && pad <= 24)).toBe(true);
  });

  it('writes 0 and a note when a line has no candidate (reference: test_missing_candidates)', () => {
    const mapped = assignConventionPads([slot(3, 70, 400)]);
    expect(mapped.rows.kick).toBe(3);
    const zeros = CONVENTION_ROLES.filter((role) => mapped.rows[role] === 0);
    expect(zeros.length).toBeGreaterThan(0);
    expect(mapped.notes.some((note) => note.includes('aucun pad'))).toBe(true);
  });

  it('never puts the tom on the kick pad (reference: test_tom_differs_from_kick)', () => {
    const { rows } = assignConventionPads([slot(1, 80, 300), slot(2, 110, 350)]);
    expect(rows.kick).not.toBe(rows.tom);
    expect(rows.kick).toBe(1);
    expect(rows.tom).toBe(2);
  });

  it('says it plainly when the kit has nothing (reference: test_empty_kit_is_explicit)', () => {
    const mapped = assignConventionPads([]);
    expect(mapped.rows).toEqual({ kick: 0, snare: 0, chat: 0, ohat: 0, clap: 0, tom: 0 });
    expect(mapped.notes).toContain('kit sans son');
  });

  it('keeps the evidence that made each choice', () => {
    const { rows, evidence } = assignConventionPads([
      slot(1, 70, 300),
      slot(2, 5000, 100, { high: 0.5 }),
      slot(3, 1500, 250, { high: 0.3 }),
    ]);
    expect(evidence.kick).toEqual({ pad: 1, dominant: 70, ms: 300, dbfs: -8, high: 0.1 });
    expect(rows.chat).toBe(2);
    expect(evidence.chat?.pad).toBe(2);
    // Sparse kits steal through the fallback chains, in the take order of the
    // reference: the tom is taken before the snare, so the mid becomes the tom.
    expect(rows.tom).toBe(3);
    expect(rows.snare).toBe(0);
  });

  it('ignores silent pads', () => {
    const mapped = assignConventionPads([slot(1, 70, 300), { ...slot(2, 70, 300), measurement: { ...slot(2, 70, 300).measurement, peak: 0.001, dbfs: -70 } }]);
    expect(mapped.rows.tom).toBe(0);
  });
});

describe('planKitPlacement', () => {
  const measuredSound = (id: string, hz: number, frames: number): PlaceableSound => ({
    id,
    measurement: measureSound(decayingSine(hz, frames), RATE),
  });

  it('lands the six roles on their documented pads', () => {
    const sounds = [
      measuredSound('kick', 60, 2048), // grave court (46 ms)
      measuredSound('tom', 110, 22050), // grave long (500 ms)
      {
        id: 'snare',
        // a snare is a noisy mid: more grit than the clap, or the mid sort
        // cannot tell them apart (the reference sorts by noise share).
        measurement: measureSound(noisyDecayingSine(1200, 8192, 0.5, 0.25), RATE),
      },
      {
        id: 'clap',
        measurement: measureSound(noisyDecayingSine(1800, 8192, 0.5, 0.08), RATE),
      },
      measuredSound('chat', 9000, 2048), // aigu court
      measuredSound('ohat', 7000, 22050), // aigu long (500 ms)
    ];
    const { pads, convention } = planKitPlacement(sounds);

    expect(pads[ROLE_PADS.kick - 1]).toBe('kick');
    expect(pads[ROLE_PADS.snare - 1]).toBe('snare');
    expect(pads[ROLE_PADS.clap - 1]).toBe('clap');
    expect(pads[ROLE_PADS.chat - 1]).toBe('chat');
    expect(pads[ROLE_PADS.ohat - 1]).toBe('ohat');
    expect(pads[ROLE_PADS.tom - 1]).toBe('tom');
    // The shipped table matches the layout.
    expect(convention.rows.kick).toBe(ROLE_PADS.kick);
    expect(convention.rows.snare).toBe(ROLE_PADS.snare);
    expect(convention.rows.tom).toBe(ROLE_PADS.tom);
  });

  it('makes the second low sound the tom, never a second kick', () => {
    const sounds = [
      measuredSound('kick', 60, 2048), // grave court
      measuredSound('sub', 45, 22050), // grave long: a held bass note
      measuredSound('hat', 10000, 2048),
    ];
    const { pads, convention } = planKitPlacement(sounds);

    expect(pads[ROLE_PADS.kick - 1]).toBe('kick');
    expect(pads[ROLE_PADS.tom - 1]).toBe('sub');
    expect(pads[ROLE_PADS.chat - 1]).toBe('hat');
    expect(convention.rows.kick).toBe(1);
    expect(convention.rows.tom).toBe(12);
    expect(convention.rows.chat).toBe(8);
    expect(convention.rows.snare).toBe(0);
    expect(convention.rows.ohat).toBe(0);
  });

  it('notes the sounds placed without a measurement', () => {
    const sounds: PlaceableSound[] = [
      { id: 'tagged', fallbackFamily: 'grave' },
      measuredSound('kick', 60, 2048),
    ];
    const { convention, pads } = planKitPlacement(sounds);
    expect(convention.notes.some((note) => note.includes('sans mesure'))).toBe(true);
    // The measured kick still wins its pad over the tag guess.
    expect(pads[ROLE_PADS.kick - 1]).toBe('kick');
  });

  it('drops the overflow instead of squeezing sounds out of the pads', () => {
    const sounds = Array.from({ length: 30 }, (_, i) => measuredSound(`s${i}`, 50 + i * 500, 2048));
    const { pads, unplaced } = planKitPlacement(sounds);
    expect(pads.filter(Boolean)).toHaveLength(24);
    expect(unplaced).toHaveLength(6);
  });

  it('writes 0 for the roles it cannot fill, and fills every pad with a real slice', () => {
    const { convention, pads } = planKitPlacement([measuredSound('only', 90, 2048)]);
    // Firmware convention: a pad without a sound points at another pad's slice,
    // so all 24 pads ring — none stays null.
    expect(pads).toHaveLength(24);
    expect(pads.every((p) => p === 'only')).toBe(true);
    // …but the sequencer table still documents only what was measured: the
    // unfillable roles stay 0, never a random pad.
    expect(convention.rows.kick).toBeGreaterThan(0);
    expect(convention.rows.snare).toBe(0);
    expect(convention.rows.chat).toBe(0);
  });

  it('fills leftover pads from the pad’s own family, rotating through it', () => {
    const sounds = [
      measuredSound('kick', 60, 2048),
      measuredSound('hat1', 9000, 2048),
      measuredSound('hat2', 8000, 2048),
    ];
    const { pads } = planKitPlacement(sounds);
    expect(pads).toHaveLength(24);
    expect(pads.every(Boolean)).toBe(true);
    // Only real sounds are referenced, the kick keeps its role pad, and the
    // hats fill several pads (rotation), never all 24 on one slice.
    expect(new Set(pads)).toEqual(new Set(['kick', 'hat1', 'hat2']));
    expect(pads[ROLE_PADS.kick - 1]).toBe('kick');
    expect(pads.filter((p) => p === 'hat1' || p === 'hat2').length).toBeGreaterThan(1);
  });
});

describe('zone convention (locked: every kit we fabricate uses this placement)', () => {
  it('PAD_SUGGESTED_FAMILY documents the 24 zones, low to high', () => {
    expect(PAD_SUGGESTED_FAMILY).toEqual([
      'grave', 'grave', 'grave', // kicks 1-3
      'grave-médium', 'grave-médium', // snares 4-5
      'médium bruité', 'médium bruité', // claps 6-7
      'aigu court', 'aigu court', 'aigu long', // hats 8-10
      'aigu long', // cymbal 11
      'perc', 'perc', 'perc', // percs 12-14
      'perc', 'perc', // toms 15-16
      'grave', 'grave-médium', 'médium bruité', // kick, snare, clap 17-19
      'aigu court', 'aigu long', // hats 20-21
      'aigu long', 'aigu long', // cymbals 22-23
      'perc', // perc 24
    ]);
  });

  it('every sequencer role pad sits in its own zone', () => {
    const ROLE_ZONE: Record<ConventionRole, Op1SoundFamily> = {
      kick: 'grave',
      snare: 'grave-médium',
      clap: 'médium bruité',
      chat: 'aigu court',
      ohat: 'aigu long',
      tom: 'perc',
    };
    for (const role of CONVENTION_ROLES) {
      expect(PAD_SUGGESTED_FAMILY[ROLE_PADS[role] - 1]).toBe(ROLE_ZONE[role]);
    }
  });

  it('a synthetic kit lands every sound in its own zone, 24/24 pads filled', () => {
    const counts: [Op1SoundFamily, number][] = [
      ['grave', 4], // kicks 1-3, 17
      ['grave-médium', 3], // snares 4-5, 18
      ['médium bruité', 3], // claps 6-7, 19
      ['aigu court', 3], // hats fermés 8-9, 20
      ['aigu long', 5], // hats ouverts 10, 21, cymbales 11, 22-23
      ['perc', 6], // percs et toms 12-16, 24
    ];
    const sounds: PlaceableSound[] = [];
    for (const [fam, count] of counts) {
      for (let i = 0; i < count; i++) sounds.push({ id: `${fam}#${i}`, fallbackFamily: fam });
    }
    const { pads } = planKitPlacement(sounds);
    expect(pads).toHaveLength(24);
    expect(pads.every(Boolean)).toBe(true);
    const familyOf = (id: string | null) => sounds.find((s) => s.id === id)?.fallbackFamily;
    pads.forEach((id, i) => {
      expect(familyOf(id)).toBe(PAD_SUGGESTED_FAMILY[i]);
    });
  });
});
