/**
 * Le seul changement de fréquence d'échantillonnage de l'application (E12, N73).
 *
 * Une interpolation linéaire laisse revenir, dans les graves, les sons trop
 * aigus pour la fréquence de sortie (repliement). Ici un filtre (sinus cardinal
 * fenêtré par Kaiser) les retire avant. Aucune dépendance au navigateur : les
 * écrans et les outils du terminal font exactement le même calcul.
 */

/** Passages par zéro du filtre de chaque côté du point calculé. */
const HALF_WIDTH = 32;
const KAISER_BETA = 9;
/** Fraction de la bande utile gardée avant la pente du filtre. */
const PASSBAND = 0.92;
/** Au-delà, les phases du filtre sont arrondies à ce nombre de positions. */
const MAX_PHASES = 2048;
const MAX_RATE = 768000;

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
    if (term < sum * 1e-12) break;
  }
  return sum;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

interface Kernel {
  phases: number;
  radius: number;
  taps: Float32Array[];
}

const kernels = new Map<string, Kernel>();

function kernelFor(from: number, to: number): Kernel {
  const key = `${from}>${to}`;
  const known = kernels.get(key);
  if (known) return known;
  const exact = Number.isInteger(from) && Number.isInteger(to) ? to / gcd(from, to) : Infinity;
  const phases = Math.min(MAX_PHASES, exact);
  const cutoff = PASSBAND * Math.min(1, to / from);
  const radius = Math.ceil(HALF_WIDTH / cutoff);
  const norm = besselI0(KAISER_BETA);
  const taps = Array.from({ length: phases }, (_, phase) => {
    const row = new Float32Array(radius * 2);
    let sum = 0;
    for (let k = 0; k < row.length; k++) {
      const x = k - radius + 1 - phase / phases;
      const edge = x / radius;
      const window = Math.abs(edge) >= 1 ? 0 : besselI0(KAISER_BETA * Math.sqrt(1 - edge * edge)) / norm;
      const angle = Math.PI * cutoff * x;
      row[k] = (Math.abs(angle) < 1e-9 ? 1 : Math.sin(angle) / angle) * window;
      sum += row[k];
    }
    // Chaque phase laisse passer un signal constant sans changer son niveau.
    for (let k = 0; k < row.length; k++) row[k] /= sum;
    return row;
  });
  if (kernels.size >= 8) kernels.delete(kernels.keys().next().value!);
  const kernel = { phases, radius, taps };
  kernels.set(key, kernel);
  return kernel;
}

/** De combien le filtre peut dépasser, au pire, l'échantillon le plus fort qu'il lit, et jusqu'où il lit. */
export function resampleBound(from: number, to: number): { gain: number; reach: number } {
  const { taps, radius } = kernelFor(from, to);
  return { gain: Math.max(...taps.map((row) => row.reduce((sum, v) => sum + Math.abs(v), 0))), reach: radius + 1 };
}

export function assertSampleRate(rate: number): void {
  if (!Number.isFinite(rate) || rate < 1 || rate > MAX_RATE) throw new Error(`Fréquence d'échantillonnage invalide : ${rate}`);
}

/**
 * Convertit un canal de `from` vers `to` Hz.
 * @param start première trame lue dans la source
 * @param length nombre de trames à produire (toute la suite par défaut)
 */
export function resampleChannel(
  input: Float32Array,
  from: number,
  to: number,
  start = 0,
  length = Math.max(1, Math.round(((input.length - start) * to) / from))
): Float32Array {
  assertSampleRate(from);
  assertSampleRate(to);
  const out = new Float32Array(length);
  const last = input.length - 1;
  if (last < 0) return out;
  if (from === to) {
    out.set(input.subarray(start, start + length));
    return out;
  }
  const { phases, radius, taps } = kernelFor(from, to);
  for (let n = 0; n < length; n++) {
    const position = start + (n * from) / to;
    let base = Math.floor(position);
    if (base > last) break; // la source est finie : silence
    let phase = Math.round((position - base) * phases);
    if (phase === phases) { phase = 0; base++; }
    const row = taps[phase];
    const first = base - radius + 1;
    let value = 0;
    if (first >= 0 && first + row.length <= input.length) {
      for (let k = 0; k < row.length; k++) value += input[first + k] * row[k];
    } else {
      // Aux bords, la première et la dernière valeur sont prolongées :
      // l'attaque du son reste nette.
      for (let k = 0; k < row.length; k++) value += input[Math.max(0, Math.min(last, first + k))] * row[k];
    }
    out[n] = value;
  }
  return out;
}

/** La même chose sur tous les canaux. Rend la source elle-même si rien ne change. */
export function resampleBuffer(buffer: AudioBuffer, targetRate: number): AudioBuffer {
  assertSampleRate(targetRate);
  if (buffer.sampleRate === targetRate) return buffer;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) =>
    resampleChannel(buffer.getChannelData(c), buffer.sampleRate, targetRate)
  );
  const length = channels[0]?.length ?? 0;
  return {
    sampleRate: targetRate,
    length,
    duration: length / targetRate,
    numberOfChannels: channels.length,
    getChannelData: (c: number) => channels[c],
  } as unknown as AudioBuffer;
}
