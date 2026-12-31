/**
 * Compresseur « punch » hors-ligne, pur et déterministe.
 *
 * Un compresseur feed-forward de studio, pensé pour donner du mord aux sons
 * injectés dans les packs de batterie : détection de crête avec **lookahead**
 * (le gain est déjà baissé quand le transitoire arrive, donc pas de clip),
 * knee doux autour du seuil, attaque/release lissés, makeup manuel, et un
 * plafond de sortie dur (par défaut -0,5 dBFS, la règle de la convention).
 *
 * Pur : Float32Array + sampleRate en entrée, Float32Array en sortie. Le même
 * code tourne dans l'app (aperçu des packs) et dans les outils Node (ce qui
 * est réellement encodé dans le .aif envoyé à la machine) — aucun drift entre
 * ce qu'on écoute et ce qu'on envoie.
 */

export interface PunchSettings {
  /** Seuil en dBFS (détection de crête). */
  thresholdDb: number;
  /** Ratio de compression. */
  ratio: number;
  /** Largeur du knee doux en dB autour du seuil. */
  kneeDb: number;
  /** Attaque en secondes (montée du gain reduction). */
  attackSec: number;
  /** Release en secondes (retombée). */
  releaseSec: number;
  /** Lookahead en secondes : le signal est retardé d'autant. */
  lookaheadSec: number;
  /** Makeup manuel en dB (0 = pas de makeup ; le niveau final est réglé par la normalisation LUFS). */
  makeupDb: number;
  /** Plafond de sortie en dBFS, appliqué en dur après tout le reste. */
  ceilingDb: number;
}

/** Préréglage « punch » utilisé pour les sons des packs de batterie. */
export const PUNCH_PRESET: PunchSettings = {
  thresholdDb: -18,
  ratio: 6,
  kneeDb: 6,
  attackSec: 0.003,
  releaseSec: 0.18,
  lookaheadSec: 0.005,
  makeupDb: 0,
  ceilingDb: -0.5,
};

const DEFAULTS = PUNCH_PRESET;

function resolveSettings(s?: Partial<PunchSettings>): PunchSettings {
  return { ...DEFAULTS, ...(s ?? {}) };
}

/** Courbe statique du gain reduction (dB) pour un niveau d'entrée en dBFS. */
export function gainReductionDb(levelDb: number, s: PunchSettings): number {
  const over = levelDb - s.thresholdDb;
  if (over <= -s.kneeDb / 2) return 0;
  if (over >= s.kneeDb / 2) return over * (1 - 1 / s.ratio);
  // knee doux : parabole entre les deux
  const x = over + s.kneeDb / 2;
  return (x * x) / (2 * s.kneeDb) * (1 - 1 / s.ratio);
}

/**
 * Compresse un canal mono. Retourne un nouveau Float32Array de même longueur.
 */
export function compressPunch(
  input: Float32Array,
  sampleRate: number,
  settings?: Partial<PunchSettings>
): Float32Array {
  const s = resolveSettings(settings);
  const n = input.length;
  const out = new Float32Array(n);
  if (n === 0) return out;

  const look = Math.max(0, Math.min(Math.floor(s.lookaheadSec * sampleRate), Math.floor(n / 2)));
  const attackAlpha = 1 - Math.exp(-1 / Math.max(1e-6, s.attackSec * sampleRate));
  const releaseAlpha = 1 - Math.exp(-1 / Math.max(1e-6, s.releaseSec * sampleRate));
  const makeup = Math.pow(10, s.makeupDb / 20);
  const ceiling = Math.pow(10, s.ceilingDb / 20);

  // 1. gain reduction brut depuis la crête absolue de chaque échantillon
  const gr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const levelDb = input[i] === 0 ? -Infinity : 20 * Math.log10(Math.abs(input[i]));
    gr[i] = gainReductionDb(levelDb, s);
  }

  // 2. lissage attaque/release de l'enveloppe de GR
  const env = new Float32Array(n);
  let e = 0;
  for (let i = 0; i < n; i++) {
    if (gr[i] > e) e += (gr[i] - e) * attackAlpha;
    else e += (gr[i] - e) * releaseAlpha;
    env[i] = e;
  }

  // 3. application au signal retardé du lookahead, makeup, plafond dur
  for (let i = 0; i < n; i++) {
    const src = input[i - look] ?? 0; // le lookahead retarde le signal
    const g = Math.pow(10, (-env[i] / 20)) * makeup;
    let y = src * g;
    if (y > ceiling) y = ceiling;
    else if (y < -ceiling) y = -ceiling;
    out[i] = y;
  }
  return out;
}

/** Mesures avant/après pour les tests et les rapports. */
export function measurePunch(
  input: Float32Array,
  sampleRate: number,
  settings?: Partial<PunchSettings>
): { peakBeforeDb: number; peakAfterDb: number; rmsBeforeDb: number; rmsAfterDb: number; maxGainReductionDb: number } {
  const out = compressPunch(input, sampleRate, settings);
  const s = resolveSettings(settings);
  let peakB = 0;
  let peakA = 0;
  let sumB = 0;
  let sumA = 0;
  let maxGr = 0;
  for (let i = 0; i < input.length; i++) {
    peakB = Math.max(peakB, Math.abs(input[i]));
    peakA = Math.max(peakA, Math.abs(out[i]));
    sumB += input[i] * input[i];
    sumA += out[i] * out[i];
    const levelDb = input[i] === 0 ? -Infinity : 20 * Math.log10(Math.abs(input[i]));
    maxGr = Math.max(maxGr, gainReductionDb(levelDb, s));
  }
  const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
  return {
    peakBeforeDb: db(peakB),
    peakAfterDb: db(peakA),
    rmsBeforeDb: db(Math.sqrt(sumB / Math.max(1, input.length))),
    rmsAfterDb: db(Math.sqrt(sumA / Math.max(1, out.length))),
    maxGainReductionDb: maxGr,
  };
}
