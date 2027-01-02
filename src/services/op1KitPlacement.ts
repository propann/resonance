/**
 * Where each sound of an OP-1 drum kit belongs, decided by measurement.
 *
 * The layout rules come from the firmware workshop's study of real kits
 * (Az-OP-1-firmware-): `tools/op1drumstudy.py` measured 369 slices across the
 * 19 kits of the machine and `tools/op1padconvention.py` turned those
 * measurements into attribution rules. The headline finding was that **no pad
 * placement is universal** — the lowest sound sits on pad 1 in some kits, pad
 * 20 in others — so a kit is played through a per-kit table: one sequencer
 * line, one pad, read off the finished kit.
 *
 * This file is a faithful port of both tools, so a kit built here and a kit
 * measured there speak the same numbers:
 *
 * - `measureSound` mirrors the slice measurement: dominant frequency (FFT
 *   peak, DC removed, nothing below 40 Hz), spectral centroid over
 *   third-octave bands, energy shares under 150 Hz and above 6 kHz, duration.
 * - `classifySound` gives the same coarse families: `grave`, `grave-médium`,
 *   `médium bruité`, `aigu court`, `aigu long`, `perc`, `silence`.
 * - `assignConventionPads` gives the six sequencer lines their pad — kick =
 *   shortest low sound (≤ 450 ms) else the lowest, tom = the next low,
 *   closed hat = shortest high, open hat = longest high, snare = the most
 *   noisy mid (150–2 500 Hz, 80–700 ms), clap = the next one. A line with no
 *   candidate stays 0 and says so: nothing is ever placed at random.
 *
 * The measurement reproduces the reference bin grid exactly: the reference
 * runs NumPy's mixed-radix `rfft` over up to 16 384 samples, so lengths that
 * are not a power of two go through Bluestein's chirp-z here rather than a
 * coarser window — `dominant` is an argmax over that grid, and on noise-heavy
 * slices a coarser grid points at another peak.
 */

/** Coarse families, same thresholds as the reference `classify`. */
export type Op1SoundFamily =
  | 'silence'
  | 'grave'
  | 'grave-médium'
  | 'médium bruité'
  | 'perc'
  | 'aigu court'
  | 'aigu long';

/** What the reference tool measures on every slice of a kit. */
export interface SoundMeasurement {
  /** Peak spectral frequency in Hz, DC removed, nothing under 40 Hz. 0 when too short to tell. */
  dominant: number;
  /** Spectral centroid over third-octave bands, in Hz. */
  centroid: number;
  /** Energy share below 150 Hz (0..1). */
  low: number;
  /** Energy share above 6 kHz (0..1). */
  high: number;
  /** Duration in milliseconds. */
  ms: number;
  /** Linear peak (0..1). */
  peak: number;
  /** RMS level in dBFS (-96 when silent). */
  dbfs: number;
}

/** The six sequencer lines of the `rythmes` plugin, in its order. */
export const CONVENTION_ROLES = ['kick', 'snare', 'chat', 'ohat', 'clap', 'tom'] as const;
export type ConventionRole = (typeof CONVENTION_ROLES)[number];

export const CONVENTION_ROLE_LABELS: Record<ConventionRole, string> = {
  kick: 'grosse caisse',
  snare: 'caisse claire',
  chat: 'charleston fermé',
  ohat: 'charleston ouvert',
  clap: 'clap',
  tom: 'tom bas',
};

/** The measurement that made a role land on a pad. */
export interface ConventionEvidence {
  pad: number;
  dominant: number;
  ms: number;
  dbfs: number;
  high: number;
}

/** One line = one pad. A pad of 0 means the kit has nothing for that line. */
export interface KitConvention {
  rows: Record<ConventionRole, number>;
  evidence: Partial<Record<ConventionRole, ConventionEvidence>>;
  notes: string[];
}

/**
 * Where each role sits in a kit built by Resonance, so every built kit reads
 * the same: the six convention lines on documented pads, and the rest of the
 * sounds flowing low to high across the keyboard. These match the default
 * pad categories of the kit builder (`OP1_DEFAULT_CATEGORIES`).
 */
export const ROLE_PADS: Record<ConventionRole, number> = {
  kick: 1,
  snare: 3,
  clap: 6,
  tom: 8,
  chat: 9,
  ohat: 11,
};

/**
 * Ce que la mesure peut dire d'un vrai son pour chaque repère. Ce sont les
 * plages de `assignConventionPads` (grosse caisse et tom sous 500 Hz, caisse
 * claire et clap entre 150 et 2 500 Hz, charlestons au-dessus), écrites en
 * familles. Un tom grave est donc un bon tom, pas une erreur.
 */
export const ROLE_FAMILIES: Record<ConventionRole, Op1SoundFamily[]> = {
  kick: ['grave', 'grave-médium'],
  snare: ['grave-médium', 'médium bruité', 'perc'],
  chat: ['aigu court', 'aigu long'],
  ohat: ['aigu long', 'aigu court'],
  clap: ['médium bruité', 'grave-médium', 'perc'],
  tom: ['perc', 'grave', 'grave-médium'],
};

/**
 * Les 24 places, relevées le 02/01/2027 sur les 14 kits échantillonnés du
 * firmware officiel 246 (docs/CONVENTION-KITS.md). Touches 1 à 16 : l'ordre
 * d'usine. Touches 17 à 24 : libres en usine, surtout des percussions.
 */
export const PAD_SUGGESTED_FAMILY: Op1SoundFamily[] = [
  'grave', 'grave', // kicks
  'grave-médium', 'grave-médium', // caisses claires
  'médium bruité', // rimshot
  'médium bruité', // clap
  'aigu court', // tambourin
  'perc', 'aigu court', 'perc', 'aigu long', 'perc', // tom, charleston fermé, tom, ouvert, tom
  'perc', 'aigu long', 'perc', 'aigu long', // perc, ride, perc, crash
  'perc', 'perc', 'perc', 'perc', 'perc', 'perc', 'perc', 'perc',
];

/** Le son de batterie demandé par chaque pad : un kit de batterie ne contient que de la batterie. */
export type DrumKind = 'kick' | 'snare' | 'rim' | 'clap' | 'hihat' | 'open-hat' | 'cymbal' | 'ride' | 'crash' | 'percussion' | 'shaker' | 'tom';
export const PAD_KIND: DrumKind[] = [
  'kick', 'kick', 'snare', 'snare', 'rim', 'clap', 'shaker', 'tom', 'hihat', 'tom', 'open-hat', 'tom',
  'percussion', 'ride', 'percussion', 'crash',
  'percussion', 'percussion', 'percussion', 'percussion', 'percussion', 'percussion', 'percussion', 'percussion',
];
/** Crête de chaque sorte de son dans un kit fini (dB) : l'équilibre médian des kits d'usine, kick et caisse claire devant. */
export const KIND_PEAK_DBFS: Record<DrumKind, number> = {
  kick: -1.5, snare: -1, rim: -3.5, clap: -3.5, tom: -4, percussion: -4.5, 'open-hat': -6, hihat: -6.5, shaker: -7, cymbal: -7, crash: -7, ride: -7.5,
};
/** Le rayon de la bibliothèque où chercher chaque sorte de son. */
export const KIND_TYPE: Record<DrumKind, 'kick' | 'snare' | 'clap' | 'hihat' | 'cymbal' | 'percussion'> = {
  kick: 'kick', snare: 'snare', rim: 'snare', clap: 'clap', hihat: 'hihat', 'open-hat': 'hihat',
  cymbal: 'cymbal', ride: 'cymbal', crash: 'cymbal', percussion: 'percussion', shaker: 'percussion', tom: 'percussion',
};
/** Sans charleston nommé « ouvert », le plus long en tient lieu à partir de cette durée. */
const OPEN_HAT_MIN_MS = 200;

/** Families read low to high across the keyboard, leftovers fill in that order. */
const FAMILY_ORDER: Record<Op1SoundFamily, number> = {
  grave: 0,
  'grave-médium': 1,
  'médium bruité': 2,
  perc: 3,
  'aigu court': 4,
  'aigu long': 5,
  silence: 6,
};

/** Largest window the reference measurement ever looks at. */
const MAX_WINDOW = 16384;
const MIN_WINDOW = 64;

/** In-place iterative radix-2 FFT; `re`/`im` carry the complex signal both ways. */
function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

/**
 * The exact DFT of an arbitrary-length real signal, one-sided (bins 0..N/2),
 * the way `np.fft.rfft` computes it. Powers of two go through the radix-2
 * FFT; every other length through Bluestein's chirp-z, which reproduces the
 * reference bin grid exactly — the study's `dominant` is an argmax over that
 * grid, and on noise-heavy slices a coarser grid would point elsewhere.
 * `re` receives |X| and `im` |X|², both of length N/2 + 1.
 */
function rfftMagnitudes(signal: Float64Array, re: Float64Array, im: Float64Array): void {
  const n = signal.length;
  const outBins = (n >> 1) + 1;
  if (n === 1) {
    re[0] = Math.abs(signal[0]);
    im[0] = re[0] * re[0];
    return;
  }

  const isPowerOfTwo = (n & (n - 1)) === 0;
  let fr: Float64Array;
  let fi: Float64Array;
  let bins = outBins;

  if (isPowerOfTwo) {
    fr = new Float64Array(n);
    fi = new Float64Array(n);
    fr.set(signal);
    fftInPlace(fr, fi);
  } else {
    // Bluestein: X[k] = w[k] · Σ (x[n]·w[n]) · w̄[k-n], w[n] = e^{-iπn²/N}.
    // The convolution runs through a power-of-two FFT of size m ≥ 2n-1.
    let m = 1;
    while (m < 2 * n - 1) m <<= 1;
    const chirp = new Float64Array(n);
    const chirpIm = new Float64Array(n);
    // n² mod 2n keeps the angle small, like a good Bluestein should.
    for (let i = 0; i < n; i++) {
      const angle = (-Math.PI * ((i * i) % (2 * n))) / n;
      chirp[i] = Math.cos(angle);
      chirpIm[i] = Math.sin(angle);
    }
    const ar = new Float64Array(m);
    const ai = new Float64Array(m);
    const br = new Float64Array(m);
    const bi = new Float64Array(m);
    for (let i = 0; i < n; i++) {
      ar[i] = signal[i] * chirp[i];
      ai[i] = signal[i] * chirpIm[i];
      // b[i] = conj(w[i]); the kernel is symmetric, negative indices wrap.
      br[i] = chirp[i];
      bi[i] = -chirpIm[i];
      if (i > 0) {
        br[m - i] = chirp[i];
        bi[m - i] = -chirpIm[i];
      }
    }
    fftInPlace(ar, ai);
    fftInPlace(br, bi);
    for (let i = 0; i < m; i++) {
      const rr = ar[i] * br[i] - ai[i] * bi[i];
      const ri = ar[i] * bi[i] + ai[i] * br[i];
      ar[i] = rr;
      ai[i] = ri;
    }
    // Inverse FFT of the product: conjugate trick, forward again, scale by 1/m.
    for (let i = 0; i < m; i++) ai[i] = -ai[i];
    fftInPlace(ar, ai);
    fr = new Float64Array(outBins);
    fi = new Float64Array(outBins);
    for (let k = 0; k < outBins; k++) {
      const xr = ar[k] / m;
      const xi = -ai[k] / m;
      const rr = xr * chirp[k] - xi * chirpIm[k];
      const ri = xr * chirpIm[k] + xi * chirp[k];
      fr[k] = rr;
      fi[k] = ri;
    }
    bins = outBins;
  }

  for (let i = 0; i < bins && i < outBins; i++) {
    const mag = Math.hypot(fr[i], fi[i]);
    re[i] = mag;
    im[i] = mag * mag;
  }
}

/**
 * Measure one mono slice the way the firmware workshop does: level over the
 * whole sound, colour over a Hann-windowed FFT of its start.
 */
export function measureSound(mono: Float32Array, sampleRate: number): SoundMeasurement {
  const rate = sampleRate > 0 ? sampleRate : 44100;
  const count = mono.length;
  const measurement: SoundMeasurement = { dominant: 0, centroid: 0, low: 0, high: 0, ms: 0, peak: 0, dbfs: -96 };

  if (count === 0) return measurement;
  measurement.ms = (count / rate) * 1000;

  let peak = 0;
  let sumSquares = 0;
  for (let i = 0; i < count; i++) {
    const v = mono[i];
    const a = v < 0 ? -v : v;
    if (a > peak) peak = a;
    sumSquares += v * v;
  }
  const rms = Math.sqrt(sumSquares / count);
  measurement.peak = peak;
  measurement.dbfs = rms > 0 ? 20 * Math.log10(rms) : -96;

  if (count < MIN_WINDOW) return measurement;

  // DC removal over the whole slice first, like the reference (a stray
  // offset was measured up to 1200/32768 on machine kits and flattens
  // everything); the analysed head is truncated after, also like it.
  let mean = 0;
  for (let i = 0; i < count; i++) mean += mono[i];
  mean /= count;

  const window = Math.min(count, MAX_WINDOW);
  const windowed = new Float64Array(window);
  for (let i = 0; i < window; i++) {
    // np.hanning: 0.5 * (1 - cos(2πi/(N-1)))
    windowed[i] = (mono[i] - mean) * 0.5 * (1 - Math.cos((2 * Math.PI * i) / (window - 1)));
  }
  const bins = (window >> 1) + 1;
  const re = new Float64Array(bins);
  const im = new Float64Array(bins);
  rfftMagnitudes(windowed, re, im);

  const binHz = rate / window;

  // Dominant: highest peak at 40 Hz or above; below that the reference returns 0.
  let dominant = 0;
  let best = -1;
  const firstBin = Math.ceil(40 / binHz);
  for (let i = firstBin; i < bins; i++) {
    if (re[i] > best) {
      best = re[i];
      dominant = i * binHz;
    }
  }
  measurement.dominant = Math.round(dominant);

  // Centroid and band shares over third-octave bands, 40 Hz .. 16 kHz.
  const edges: number[] = [];
  for (let k = 0; k < 27; k++) edges.push(40 * Math.pow(2, k / 3));
  let total = 0;
  let weighted = 0;
  let low = 0;
  let high = 0;
  for (let e = 0; e < edges.length - 1; e++) {
    const lowEdge = edges[e];
    const highEdge = edges[e + 1];
    if (lowEdge >= rate / 2) break;
    const from = Math.ceil(lowEdge / binHz);
    const to = Math.min(bins, Math.ceil(highEdge / binHz));
    let energy = 0;
    for (let i = from; i < to; i++) energy += im[i];
    if (to <= from) continue;
    const center = (lowEdge + highEdge) / 2;
    total += energy;
    weighted += energy * center;
    if (center < 150) low += energy;
    if (center > 6000) high += energy;
  }
  if (total > 0) {
    measurement.centroid = weighted / total;
    measurement.low = low / total;
    measurement.high = high / total;
  }
  return measurement;
}

/** Same families, same thresholds as the reference `classify`. */
export function classifySound(m: SoundMeasurement): Op1SoundFamily {
  if (m.peak < 0.004 || m.dbfs < -60) return 'silence';
  const dominant = m.dominant;
  if (dominant && dominant < 150) return 'grave';
  if (dominant && dominant < 500) return 'grave-médium';
  if (dominant && dominant > 6000) return m.ms > 400 ? 'aigu long' : 'aigu court';
  if (dominant && dominant > 2500) return m.ms > 400 ? 'aigu long' : 'aigu court';
  if (m.high > 0.15) return 'médium bruité';
  return 'perc';
}

/** A pad of a finished kit, with what was measured in it. */
export interface PadCandidate {
  pad: number;
  measurement: SoundMeasurement;
  /** Who sits on the pad, so a caller can trace a role back to its sound. */
  id?: string;
  family?: Op1SoundFamily;
}

/** First candidate whose pad is not taken yet, and take it. */
function pick(candidates: PadCandidate[], used: Set<number>): PadCandidate | undefined {
  for (const candidate of candidates) {
    if (!used.has(candidate.pad)) {
      used.add(candidate.pad);
      return candidate;
    }
  }
  return undefined;
}

const dominantOf = (slot: PadCandidate): number => slot.measurement.dominant || 0;

/** Sort key over pads: dominant ascending, 0 (unmeasurable) last, then pad. */
const byDominantKey = (a: PadCandidate, b: PadCandidate): number =>
  (a.measurement.dominant || 10 ** 6) - (b.measurement.dominant || 10 ** 6) || a.pad - b.pad;

/**
 * The six sequencer lines of a finished kit, each with the pad the
 * measurement points at — the port of `op1padconvention.assign`. A line
 * without a candidate is written 0 and noted; nothing is guessed.
 */
export function assignConventionPads(candidates: PadCandidate[]): KitConvention {
  // The reference excludes silence; the family is derived when not given,
  // so a caller passing bare measurements still gets the reference behaviour.
  const slots = candidates.filter((c) => (c.family ?? classifySound(c.measurement)) !== 'silence');
  if (slots.length === 0) {
    return {
      rows: { kick: 0, snare: 0, chat: 0, ohat: 0, clap: 0, tom: 0 },
      evidence: {},
      notes: ['kit sans son'],
    };
  }

  const byDominant = [...slots].sort(byDominantKey);
  const graves = byDominant.filter((s) => dominantOf(s) > 0 && dominantOf(s) < 500);
  // A held bass note is low too: for striking, a short low sound wins.
  const gravesCourts = graves.filter((s) => s.measurement.ms <= 450);
  const aigus = slots
    .filter((s) => dominantOf(s) > 2500)
    .sort((a, b) => a.measurement.ms - b.measurement.ms || a.pad - b.pad);
  const mid = slots
    .filter((s) => dominantOf(s) >= 150 && dominantOf(s) <= 2500)
    .sort((a, b) => (b.measurement.high || 0) - (a.measurement.high || 0) || a.pad - b.pad);
  const snarePool = mid.filter((s) => s.measurement.ms >= 80 && s.measurement.ms <= 700).length
    ? mid.filter((s) => s.measurement.ms >= 80 && s.measurement.ms <= 700)
    : mid;

  const used = new Set<number>();
  const rows = { kick: 0, snare: 0, chat: 0, ohat: 0, clap: 0, tom: 0 } as Record<ConventionRole, number>;
  const evidence: KitConvention['evidence'] = {};
  const notes: string[] = [];

  const take = (role: ConventionRole, slot: PadCandidate | undefined) => {
    if (!slot) {
      notes.push(`aucun pad pour ${CONVENTION_ROLE_LABELS[role]}`);
      return;
    }
    rows[role] = slot.pad;
    evidence[role] = {
      pad: slot.pad,
      dominant: slot.measurement.dominant,
      ms: Math.round(slot.measurement.ms * 10) / 10,
      dbfs: Math.round(slot.measurement.dbfs * 100) / 100,
      high: Math.round((slot.measurement.high || 0) * 10000) / 10000,
    };
  };

  take('kick', pick(gravesCourts, used) ?? pick(graves, used) ?? pick(byDominant, used));
  take(
    'tom',
    pick(graves.filter((s) => s.measurement.ms <= 900), used) ?? pick(graves, used) ?? pick(byDominant, used)
  );
  take('chat', pick(aigus, used));
  take('ohat', pick([...aigus].reverse(), used));
  take('snare', pick(snarePool, used) ?? pick(mid, used) ?? pick(byDominant, used));
  take('clap', pick(snarePool, used) ?? pick(mid, used) ?? pick(byDominant, used));

  if (!evidence.chat) {
    notes.push("pas d'aigu net : les charlestons retombent sur d'autres pads");
  }
  return { rows, evidence, notes };
}

/** A sound offered to the kit builder, measured or not. */
export interface PlaceableSound {
  id: string;
  measurement?: SoundMeasurement;
  /** Family from the type tag, used when no buffer was ever decoded. */
  fallbackFamily?: Op1SoundFamily;
  /** Son de batterie connu : il va d'abord sur un pad qui demande ce son. */
  kind?: DrumKind;
}

/** Family order used to lay the leftovers out low to high across the keyboard. */
export function soundSortKey(sound: PlaceableSound): number {
  const family = sound.measurement ? classifySound(sound.measurement) : sound.fallbackFamily || 'perc';
  // Measured sounds sort before tag-guessed ones inside their family.
  return FAMILY_ORDER[family] * 2 + (sound.measurement ? 0 : 1);
}

/**
 * Plan a whole kit: the six convention roles on their documented pads, then
 * every remaining sound from low to high across the free pads. Returns the
 * sound id for each of the 24 pads (null = empty pad) and the convention
 * table of the finished layout, ready for the sequencer.
 */
export function planKitPlacement(sounds: PlaceableSound[]): {
  pads: (string | null)[];
  convention: KitConvention;
  unplaced: string[];
} {
  const pads: (string | null)[] = new Array(24).fill(null);
  if (sounds.length === 0) {
    return { pads, convention: assignConventionPads([]), unplaced: [] };
  }

  // Measured candidates in a provisional order, so the role rules can pick
  // their sounds exactly like they would over a finished kit.
  const measured = sounds
    .filter((s) => s.measurement && classifySound(s.measurement) !== 'silence')
    .sort(
      (a, b) =>
        soundSortKey(a) - soundSortKey(b) ||
        (a.measurement!.dominant || 0) - (b.measurement!.dominant || 0) ||
        a.measurement!.ms - b.measurement!.ms
    )
    .map((s, index): PadCandidate => ({
      pad: index + 1,
      measurement: s.measurement!,
      id: s.id,
      // The declared family (library folder / type tag) is the musical
      // intent: it wins over the raw measurement classification.
      family: s.fallbackFamily ?? classifySound(s.measurement!),
    }));

  const familyOf = (s: PlaceableSound): Op1SoundFamily =>
    // Declared family first (library folder / type tag), measurement as fallback.
    s.fallbackFamily ?? (s.measurement ? classifySound(s.measurement) : 'perc');

  // Role sounds land on their documented pads. The global convention picks
  // each role's best sound; when that sound is not from the role pad's zone
  // family (a tom landing as a second kick on pad 8), the role re-picks from
  // its own zone family — a tom is a perc on pad 8 — and only keeps the
  // global pick when the zone has nothing to offer.
  const roles = assignConventionPads(measured);
  const placed = new Set<string>();
  // D'abord le bon instrument sur le bon pad, les six repères en premier.
  const rolePads = CONVENTION_ROLES.map((role) => ROLE_PADS[role] - 1);
  for (const index of new Set([...rolePads, ...PAD_KIND.keys()])) {
    const kind = PAD_KIND[index];
    let pool = sounds.filter((s) => s.kind === kind && !placed.has(s.id));
    // Une ride, un tom ou un rimshot non nommé : un autre son du même rayon, jamais d'un autre.
    if (!pool.length && (kind === 'ride' || kind === 'crash')) {
      pool = sounds
        .filter((s) => s.kind === 'cymbal' && !placed.has(s.id))
        .sort((a, b) => (b.measurement?.ms ?? 0) - (a.measurement?.ms ?? 0));
    } else if (!pool.length && (kind === 'tom' || kind === 'shaker' || kind === 'rim' || kind === 'percussion')) {
      pool = sounds.filter((s) => s.kind && KIND_TYPE[s.kind] === KIND_TYPE[kind] && !placed.has(s.id));
    }
    if (!pool.length && kind === 'open-hat') {
      pool = sounds
        .filter((s) => s.kind === 'hihat' && !placed.has(s.id) && (s.measurement?.ms ?? 0) >= OPEN_HAT_MIN_MS)
        .sort((a, b) => b.measurement!.ms - a.measurement!.ms)
        .slice(0, 1);
    }
    if (!pool.length) continue;
    const role = CONVENTION_ROLES.find((r) => ROLE_PADS[r] - 1 === index);
    const ids = new Set(pool.map((s) => s.id));
    const inPool = measured.filter((c) => ids.has(c.id!));
    const best = role ? assignConventionPads(inPool).rows[role] : 0;
    const chosen = (best ? inPool.find((c) => c.pad === best)?.id : undefined) ?? pool[0].id;
    pads[index] = chosen;
    placed.add(chosen);
  }
  for (const role of CONVENTION_ROLES) {
    const padIndex = ROLE_PADS[role] - 1;
    if (pads[padIndex]) continue;
    const zoneFam = PAD_SUGGESTED_FAMILY[padIndex];
    const globalPad = roles.rows[role];
    let chosen = globalPad ? measured.find((c) => c.pad === globalPad) : undefined;
    if (chosen && (chosen.family ?? classifySound(chosen.measurement)) !== zoneFam) {
      const inZone = measured.filter(
        (c) => !placed.has(c.id!) && (c.family ?? classifySound(c.measurement)) === zoneFam
      );
      if (inZone.length > 0) {
        const sub = assignConventionPads(inZone).rows[role];
        const cand = sub ? inZone.find((c) => c.pad === sub) : undefined;
        if (cand) chosen = cand;
      }
    }
    if (chosen?.id && !placed.has(chosen.id)) {
      pads[padIndex] = chosen.id;
      placed.add(chosen.id);
    }
  }

  // Les trois toms montent du grave vers l'aigu.
  const tomPads = [...PAD_KIND.keys()].filter((i) => PAD_KIND[i] === 'tom' && pads[i]);
  const pitchOf = (id: string) => sounds.find((s) => s.id === id)?.measurement?.dominant ?? 0;
  tomPads.map((i) => pads[i]!).sort((a, b) => pitchOf(a) - pitchOf(b)).forEach((id, n) => { pads[tomPads[n]] = id; });

  // Remaining pads are filled zone by zone — every pad gets a useful, real
  // sound of its own family, best candidate first. Only when a family runs
  // out do we take the nearest family with sounds left; aliasing (below) is
  // the last resort, never the first move.
  const pools = new Map<Op1SoundFamily, PlaceableSound[]>();
  for (const s of sounds) {
    if (placed.has(s.id)) continue;
    const fam = familyOf(s);
    if (fam === 'silence') continue;
    const arr = pools.get(fam) ?? [];
    arr.push(s);
    pools.set(fam, arr);
  }
  for (const arr of pools.values()) arr.sort((a, b) => soundSortKey(a) - soundSortKey(b));
  for (let i = 0; i < 24; i++) {
    if (pads[i] !== null) continue;
    const want = PAD_SUGGESTED_FAMILY[i] ?? 'perc';
    let fam: Op1SoundFamily | undefined = pools.get(want)?.length ? want : undefined;
    if (!fam) {
      let bestDist = Infinity;
      for (const candidate of pools.keys()) {
        if (!pools.get(candidate)?.length) continue;
        const d = Math.abs(FAMILY_ORDER[candidate] - FAMILY_ORDER[want]);
        if (d < bestDist) {
          bestDist = d;
          fam = candidate;
        }
      }
    }
    const pool = fam ? pools.get(fam)! : [];
    if (pool.length === 0) continue; // left for the alias fill below
    pads[i] = pool.shift()!.id;
    placed.add(pads[i]!);
  }

  // The convention of the layout as it will ship: measured pads, real numbers.
  // Computed BEFORE the alias fill below: the six sequencer lines document
  // the role pads, aliases are just "this pad points at that slice".
  const finalPads: PadCandidate[] = [];
  pads.forEach((soundId, index) => {
    if (!soundId) return;
    const sound = sounds.find((s) => s.id === soundId);
    if (sound?.measurement) {
      finalPads.push({ pad: index + 1, measurement: sound.measurement });
    }
  });
  const convention = assignConventionPads(finalPads);
  // The shipped table documents the six sequencer lines as placed: each role
  // keeps its documented pad (kick=1, snare=3, clap=6, tom=8, chat=9,
  // ohat=11) whenever that pad is filled — the pads were arranged for exactly
  // this. Evidence follows the sound that sits on the pad.
  for (const role of CONVENTION_ROLES) {
    const padIndex = ROLE_PADS[role] - 1;
    if (!pads[padIndex]) continue;
    convention.rows[role] = ROLE_PADS[role];
    const sound = sounds.find((s) => s.id === pads[padIndex]);
    if (sound?.measurement) {
      convention.evidence[role] = {
        pad: ROLE_PADS[role],
        dominant: sound.measurement.dominant,
        ms: Math.round(sound.measurement.ms * 10) / 10,
        dbfs: Math.round(sound.measurement.dbfs * 100) / 100,
        high: Math.round((sound.measurement.high || 0) * 10000) / 10000,
      };
    }
  }
  const unmeasured = sounds.filter((s) => !s.measurement).length;
  if (unmeasured > 0) {
    convention.notes.push(
      `${unmeasured} son${unmeasured > 1 ? 's' : ''} placé${unmeasured > 1 ? 's' : ''} sans mesure (tampon audio absent)`
    );
  }

  // No pad ships empty: the firmware convention is that a pad without a
  // sound points at another pad's slice, so a short kit reuses its best sounds
  // on the leftover pads — the family each pad asks for first, rotating through
  // that family so the pads don't all land on the same slice.
  const byFamily = new Map<Op1SoundFamily, PlaceableSound[]>();
  for (const s of sounds) {
    const fam = familyOf(s);
    if (fam === 'silence') continue;
    const arr = byFamily.get(fam) ?? [];
    arr.push(s);
    byFamily.set(fam, arr);
  }
  for (const arr of byFamily.values()) arr.sort((a, b) => soundSortKey(a) - soundSortKey(b));
  const rotation = new Map<Op1SoundFamily, number>();
  for (let i = 0; i < 24; i++) {
    if (pads[i] !== null) continue;
    const want = PAD_SUGGESTED_FAMILY[i] ?? 'perc';
    let fam: Op1SoundFamily | undefined = byFamily.has(want) ? want : undefined;
    if (!fam) {
      let bestDist = Infinity;
      for (const candidate of byFamily.keys()) {
        const d = Math.abs(FAMILY_ORDER[candidate] - FAMILY_ORDER[want]);
        if (d < bestDist) {
          bestDist = d;
          fam = candidate;
        }
      }
    }
    const pool = (fam && byFamily.get(fam)) || sounds.filter((s) => familyOf(s) !== 'silence');
    if (pool.length === 0) break;
    const n = rotation.get(fam ?? want) ?? 0;
    rotation.set(fam ?? want, n + 1);
    pads[i] = pool[n % pool.length].id;
  }

  return { pads, convention, unplaced: sounds.filter((s) => !pads.includes(s.id)).map((s) => s.id) };
}
