/**
 * La convention des sons, en une seule pièce, assemblée depuis les constantes
 * que le code applique vraiment. `CONVENTION.md` et `docs/convention-sons.json`
 * (lu par les outils IA) en sont tirés : un test refuse tout écart.
 * Après un changement voulu : `npm run convention`.
 */
import { TARGET_LUFS_LOOP, TARGET_LUFS_ONE_SHOT, KIT_PEAK_DBFS, LIBRARY_TRUE_PEAK_DB } from './audioTargets';
import { OP1_MAX_DRUM_SEC, OP1_MAX_SAMPLER_SEC, OP1_SAMPLE_RATE } from './hardware/op1og';
import { COMPACT_MIN_DISTINCT, PRO_DISTINCT } from './kitQualification';
import { OP1_DEFAULT_CATEGORIES } from './op1Composite';
import { KIND_PEAK_DBFS, PAD_KIND, CONVENTION_ROLE_LABELS, CONVENTION_ROLES, PAD_SUGGESTED_FAMILY, ROLE_FAMILIES, ROLE_PADS } from './op1KitPlacement';
import { classifySampleForLibrary } from './proFolderOrganizer';
import type { SampleItem, SampleType } from '../types/sample';

/** Les 24 touches de l'OP-1, de gauche à droite : le clavier commence sur un fa. */
export const OP1_KEYS = ['F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E'];

/** Les 14 kits échantillonnés du firmware officiel 246, mesurés et écoutés par l'IA (docs/CONVENTION-KITS.md). */
const FACTORY = [
  'Kick 14/14',
  'Kick 14/14',
  'Caisse claire 11/14',
  'Caisse claire 9/14',
  'Rimshot ou frappe courte',
  'Clap 13/14',
  'Tambourin, son aigu 13/14',
  'Tom ou 2ᵉ charleston',
  'Charleston fermé 14/14',
  'Tom ou 2ᵉ charleston',
  'Charleston ouvert, son aigu 14/14',
  'Tom ou 2ᵉ charleston',
  'Percussion',
  'Ride, le plus souvent',
  'Percussion',
  'Crash, le plus souvent',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
  'Libre, surtout percussion',
];
const TYPES: SampleType[] = ['kick', 'snare', 'hihat', 'clap', 'cymbal', 'percussion', '808', 'bass', 'lead', 'pad', 'vocal', 'fx', 'multi-sound', 'other'];

export function soundConvention() {
  const folder = (type: SampleType, isLoop = false) =>
    classifySampleForLibrary({ name: '', type, isLoop, category: isLoop ? 'loop' : 'one-shot' } as SampleItem).folderPath.slice(1);
  return {
    version: 4,
    target: 'op-1-original',
    levels: { oneShotLufs: TARGET_LUFS_ONE_SHOT, loopLufs: TARGET_LUFS_LOOP, libraryTruePeakDb: LIBRARY_TRUE_PEAK_DB, kitPeakDbfs: KIT_PEAK_DBFS },
    fileName: 'AZ_Type_Nom_Note_BPM.wav',
    folders: {
      ...Object.fromEntries(TYPES.map((type) => [type, folder(type)])),
      drumLoop: folder('kick', true), melodicLoop: folder('lead', true), vocalLoop: folder('vocal', true), textureLoop: folder('pad', true),
    },
    drum: {
      format: { container: 'AIFF', codec: 'PCM', channels: 1, bits: 16, sampleRate: OP1_SAMPLE_RATE, maxSeconds: OP1_MAX_DRUM_SEC },
      distinctSounds: { pro: PRO_DISTINCT, compact: COMPACT_MIN_DISTINCT },
      roles: Object.fromEntries(CONVENTION_ROLES.map((role) => [role, { label: CONVENTION_ROLE_LABELS[role], pad: ROLE_PADS[role], measuredFamilies: ROLE_FAMILIES[role] }])),
      pads: OP1_DEFAULT_CATEGORIES.map((pad, i) => ({
        pad: i + 1, key: OP1_KEYS[i % 12], type: pad.suggestedType, label: pad.label, family: PAD_SUGGESTED_FAMILY[i], kind: PAD_KIND[i], peakDbfs: KIND_PEAK_DBFS[PAD_KIND[i]],
        role: CONVENTION_ROLES.find((role) => ROLE_PADS[role] === i + 1) ?? null, factory: FACTORY[i],
      })),
    },
    synth: {
      format: { container: 'AIFF', codec: 'PCM', channels: 1, bits: 16, sampleRate: OP1_SAMPLE_RATE, maxSeconds: OP1_MAX_SAMPLER_SEC },
      patch: { type: 'sampler', synth_version: 1, pitchField: 'base_freq' },
      sourceTypes: ['bass', '808', 'lead', 'pad', 'vocal'],
      /** Relevé sur les 9 patchs « sampler » du firmware officiel 246 : un point de départ, pas une limite. */
      factory: { patches: 9, seconds: [0.47, 6], octave: [-4, 3], attack: [64, 1088], decay: [1088, 16320], release: [6080, 15808] },
    },
  };
}

/** Les tableaux de CONVENTION.md. */
export function conventionTables(): Record<'pads' | 'roles' | 'dossiers', string> {
  const c = soundConvention();
  const table = (head: string[], rows: (string | number)[][]) =>
    [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');
  return {
    pads: table(['Pad', 'Touche', 'Son attendu', 'Type', 'Repère', 'Crête', 'Kit d’usine OP-1'],
      c.drum.pads.map((p) => [p.pad, p.key, p.label, `\`${p.type}\``, p.role ? `★ ${p.role}` : '', `${p.peakDbfs} dB`.replace('.', ','), p.factory])),
    roles: table(['Repère', 'Pad', 'Ce que la mesure doit dire'],
      Object.entries(c.drum.roles).map(([role, r]) => [`${r.label} (\`${role}\`)`, r.pad, r.measuredFamilies.join(', ')])),
    dossiers: table(['Type', 'Dossier'], Object.entries(c.folders).map(([type, path]) => [`\`${type}\``, `\`${path}\``])),
  };
}

/** Pose chaque tableau entre ses deux repères `<!-- convention:nom -->`. */
export function fillConvention(markdown: string, tables: Record<string, string>): string {
  return markdown.replace(/(<!-- convention:(\w+) -->)[\s\S]*?(<!-- \/convention -->)/g, (_all, open: string, name: string, close: string) => {
    if (!tables[name]) throw new Error(`Tableau inconnu dans CONVENTION.md : ${name}`);
    return `${open}\n${tables[name]}\n${close}`;
  });
}
