import type { Op1PackFile } from './op1Pack';

/** Dossier de la bibliothèque → nom au singulier et au pluriel. */
const CONTENT_LABELS: [folder: string, one: string, many: string][] = [
  ['01_KICKS', 'kick', 'kicks'], ['02_SNARES', 'caisse claire', 'caisses claires'], ['04_CLAPS', 'clap', 'claps'],
  ['03_HATS', 'charleston', 'charlestons'], ['05_CYMBALS', 'cymbale', 'cymbales'], ['06_PERCS', 'percussion', 'percussions'],
  ['02_BASS_808', 'basse', 'basses'], ['03_MELODIC', 'son mélodique', 'sons mélodiques'], ['04_VOCALS', 'voix', 'voix'],
  ['05_FX_TEXTURES', 'effet', 'effets'], ['02_LOOPS', 'boucle', 'boucles'],
];

/**
 * La fiche d'un kit : « 3 kicks, 2 caisses claires… ». Chaque son n'est compté
 * qu'une fois, d'après son dossier : c'est une description, pas une mesure.
 */
export function kitContents(pack: Pick<Op1PackFile, 'pads'>): string {
  if (pack.pads.length && pack.pads.every((pad) => /\.aiff?$/i.test(pad.source))) return `${pack.pads.length} touches, sons tirés du fichier .aif`;
  const sources = new Set(pack.pads.map((pad) => pad.source));
  const counts = new Map<string, number>();
  for (const source of sources) {
    const folder = CONTENT_LABELS.find(([name]) => `/${source}`.includes(`/${name}/`))?.[0] ?? '';
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  const parts = CONTENT_LABELS.flatMap(([folder, one, many]) => {
    const n = counts.get(folder) ?? 0;
    return n ? [`${n} ${n > 1 ? many : one}`] : [];
  });
  const others = counts.get('') ?? 0;
  if (others) parts.push(`${others} autre${others > 1 ? 's' : ''}`);
  if (!parts.length) return 'Aucun son';
  const repeated = pack.pads.length - sources.size;
  return `${parts.join(', ')}${repeated > 0 ? ` · ${repeated} pad${repeated > 1 ? 's' : ''} en doublon` : ''}`;
}

export const DRUM_GROUP = 'Batterie', MIXED_GROUP = 'Avec instruments, voix, effets ou boucles', AIFF_GROUP = 'Fichiers OP-1 (.aif)';

/** Le rayon d'un kit, d'après ce qu'il contient vraiment et non d'après son nom. */
export function kitShelf(pack: Pick<Op1PackFile, 'pads'>): string {
  if (pack.pads.some((pad) => /\.aiff?$/i.test(pad.source))) return AIFF_GROUP;
  return pack.pads.length && pack.pads.every((pad) => `/${pad.source}`.includes('/01_ONE_SHOTS/01_DRUMS/')) ? DRUM_GROUP : MIXED_GROUP;
}

/** Exact names in the factory catalogue; never guess style by substring. */
export const FACTORY_STYLES: Record<string, string> = {
  AZ_808_KIT: 'Trap / 808',
  AZ_HIPHOP_KIT: 'Hip-hop boom-bap',
  AZ_LOFI_KIT: 'Lo-fi',
  AZ_HOUSE_KIT: 'House',
  AZ_HOUSE2_KIT: 'House (variante)',
  AZ_TECH_HOUSE_KIT: 'Tech house / minimal',
  AZ_DISCO_KIT: 'Disco / funk',
  AZ_FUTURE_HOUSE_KIT: 'Future house',
  AZ_ELECTRO_KIT: 'Électro',
  AZ_ELECTRO_CLUB_KIT: 'Électro club',
  AZ_TECHNO_KIT: 'Techno',
  AZ_TECHNO2_KIT: 'Hard techno',
  AZ_ACID_KIT: 'Acid',
  AZ_INDUSTRIAL_KIT: 'Industriel / EBM',
  AZ_BASS_KIT: 'Bass / 808 tenus',
  AZ_SUB_KIT: 'Sub bass',
  AZ_DUBSTEP_KIT: 'Dubstep moderne',
  AZ_DNB_KIT: 'Drum’n’bass / breaks',
  AZ_AMBIENT_KIT: 'Ambient / cinématique',
  AZ_LATIN_KIT: 'Latin',
  AZ_REGGAE_KIT: 'Reggae / dancehall (one drop)',
  AZ_GARAGE_KIT: 'Garage / 2-step',
  AZ_CLUB_KIT: 'Club',
  AZ_DANCE_KIT: 'Dance / 90s',
  AZ_VUB_KIT: 'UK garage / VUB',
  AZ_CHIP_KIT: '8-bit / chiptune',
  AZ_PO_KIT: 'Pocket Operator',
  AZ_SF_KIT: 'Arcade / versus',
  AZ_VOX_KIT: 'Vocal chops',
  AZ_FX_KIT: 'FX / design sonore',
  AZ_JAZZ_KIT: 'Jazz acoustique',
  AZ_ACOUSTIC_KIT: 'Acoustic / live',
  AZ_TRANCE_KIT: 'Trance / psytrance',
  AZ_METAL_KIT: 'Metal',
  AZ_TOMS_KIT: 'Percussions monde (toms/congas)',
  AZ_PERC_KIT: 'Percussions (latines/monde)',
  AZ_BRUSHES_KIT: 'Jazz brushes / rim',
  AZ_SALSA_KIT: 'Salsa / latin dance',
  AZ_CRACKLE_KIT: 'Vinyle / crackle',
  AZ_ORCHESTRAL_KIT: 'Orchestral / BO',
  AZ_GOSPEL_KIT: 'Gospel / chœur',
  AZ_GLITCH_KIT: 'IDM / glitch expérimental',
  AZ_DUB_KIT: 'Dub / steppers',
  AZ_SYNTHWAVE_KIT: 'Synthwave / retrowave 80s',
  AZ_FUNK_KIT: 'Funk / soul',
  AZ_ROCK_KIT: 'Rock / punk live',
  AZ_WORLD_KIT: 'World (oriental / indien / tribal)',
  AZ_GUITAR_KIT: 'Guitare / riffs',
  AZ_PIANO_KIT: 'Piano / claviers',
  AZ_MIX_KIT: 'Best-of transversal',
};
export function packGroup(rel: string): string {
  const base = rel.split('/').pop() ?? rel;
  if (/\.pack\.json$/i.test(base))
    return FACTORY_STYLES[base.replace(/\.pack\.json$/i, '')] ?? 'Non classé';
  // Synth patches have physical collection folders, not certified styles.
  const parts = rel.split('/');
  return parts.length > 3 ? `Collection : ${parts.slice(2, -1).join('/')}` : 'Non classé';
}
