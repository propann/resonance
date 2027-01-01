/**
 * Qualification indépendante des kits batterie OP-1 Original — moteur de
 * verdicts PUR, sans aucune E/S (mission Vibe 2, 2027-01-01 :
 * docs/MISSION-VIBE2-QUALIFICATION-KITS-2027-01-01.md).
 *
 * Contrôle en LECTURE SEULE des packs réellement enregistrés
 * (03_HARDWARE/OP-1_DRUM_PATCHES/AZ_*_KIT.pack.json). Le moteur reçoit des
 * données déjà mesurées (décodage PCM, SHA-256, empreintes, familles) et ne
 * crée, ne déplace ni ne supprime rien. Il ne reconstruit pas non plus la
 * confiance déclarative du pack : chaque affirmation mesurable est
 * comparée à sa mesure réelle.
 *
 * TROIS VERDICTS DISTINCTS (mission §4) — jamais fusionnés :
 *
 *   invalide        les données ne sont pas fiables : JSON illisible, schéma
 *                   non conforme, source absente/indécodable/non confinée,
 *                   pochette déclarée corrompue. Rien ne peut être dérivé
 *                   de ce kit sans re-check.
 *   materialisable  techniquement sain : 24 pads décodés, confinés dans la
 *                   racine, audio réel, budget OG respecté. Peut être
 *                   matérialisé en .aif — mais la qualité artistique reste
 *                   À qualifier (audition humaine, jamais automatique).
 *   qualite         matérialisable ET pré-qualification artistique prouvée
 *                   par des mesures : ancrages mesurés conformes, sources
 *                   réellement distinctes, convention déclarée == mesurée,
 *                   niveaux dans les cibles documentées, pas d'écrêtage.
 *
 * PROFILS (CONVENTION-KITS-PRO-2027-01-01 §3) :
 *   pro        24 sources PCM distinctes, six ancrages mesurés, convention
 *              exacte — ÉLIGIBLE au label Pro (l'audition reste requise).
 *   compact    18–23 sources distinctes, ancrages couverts, alias signalés.
 *   brouillon  en dessous : doublons massifs, silence non déclaré, ancrages
 *              absents. Sauvegardable comme recette, jamais « kit pro ».
 *
 * NORMALISATION DES EMPREINTES PCM (documentée une fois pour toutes) :
 *   mono = moyenne des canaux décodés (downmix du décodeur partagé),
 *   quantification Int16 LE — round(min(1, max(-1, x)) * 32767) — puis
 *   SHA-256 des octets. Deux sources au PCM identique (même contenu, noms
 *   ou tailles de fichier différentes) produisent la MÊME empreinte ; une
 *   variante réelle (gain, durée, contenu) en produit une différente.
 *
 * SEUILS MESURÉS (constantes ci-dessous) — documentés pour être contestables.
 * « sans inventer de précision acoustique » : aucune note d'écoute, aucune
 * promesse de qualité sans audition (CONVENTION-KITS-PRO §7).
 */
import { KIT_PEAK_DBFS } from './audioTargets';
import { ROLE_FAMILIES, ROLE_PADS, type Op1SoundFamily, type SoundMeasurement } from './op1KitPlacement';

/** Budget OG : 12,00 s mono 16 bits 44,1 kHz, 529 200 frames (contrat firmware). */
export const OG_BUDGET_SEC = 12;
/** Sources distinctes minimales pour un profil compact (18-23 = compact). */
export const COMPACT_MIN_DISTINCT = 18;
/** Sources distinctes attendues pour l'éligibilité Pro (contrat AZ DRUM PRO). */
export const PRO_DISTINCT = 24;
/** Les six ancrages rythmes (pads 1/4/6/8/10/12 — ROLE_PADS verrouillé). */
export const ANCHOR_PADS = [1, 4, 6, 8, 10, 12] as const;
/** Crête PCM cible après tous les gains (CONVENTION-KITS-PRO §4 : ≤ -1 dBFS). */
export const PEAK_TARGET_DBFS = KIT_PEAK_DBFS;
/** Écrêtage réel : crête ≥ -0,1 dBFS après gain → pad signalé. */
export const CLIP_DBFS = -0.1;
/** Rapport DC/peak au-delà duquel un pad est dominé par la composante continue. */
export const DC_RATIO_MAX = 0.5;
/** Zones de niveau de départ (§4) : kick/snare principaux. */
export const LEVEL_ANCHOR_DBFS: [min: number, max: number] = [-6, -3];
/** Zones de niveau de départ (§4) : hats/percs secondaires. */
export const LEVEL_SECONDARY_DBFS: [min: number, max: number] = [-12, -6];
/** Pads considérés secondaires pour les niveaux (8..14, hors ancrages graves). */
export const SECONDARY_PADS = [8, 9, 13, 14] as const;

export type KitVerdictName = 'invalide' | 'materialisable' | 'qualite';
export type KitProfile = 'pro' | 'compact' | 'brouillon' | 'invalide';

/** Un pad tel que mesuré par l'appelant (CLI) — rien n'est cru sur parole. */
export interface QualiPad {
  pad: number;
  /** Chemin relatif déclaré dans le pack. */
  source: string;
  /** Confinement : chemin valide du contrat + résolution dans la racine. */
  confined: boolean;
  exists: boolean;
  /** SHA-256 du fichier source tel qu'enregistré. */
  sha256: string | null;
  /** Empreinte du contenu PCM normalisé (voir normalisation ci-dessus). */
  fingerprint: string | null;
  decoded: boolean;
  channels: number | null;
  sampleRate: number | null;
  durationSec: number | null;
  /** Mesures du PCM source (measureSound du module partagé, en lecture seule). */
  measurement: SoundMeasurement | null;
  /** Famille mesurée (classifySound du module partagé). */
  family: Op1SoundFamily | null;
  /** Gain de loudness déclaré au pad (dB). */
  gainDb: number;
  /** Crête du pad dans le composite matérialisé (0..1, après gains/punch). */
  compositePeak: number | null;
  /** Rapport |moyenne|/crête du pad dans le composite (détection DC). */
  compositeDcRatio: number | null;
  /** Fenêtre du pad dans le composite (marqueurs), en secondes. */
  windowSec: [start: number, end: number] | null;
  /** Tranche silencieuse détectée par l'inspecteur partagé. */
  silent: boolean;
  /** Vraie tête plate dans la SOURCE (écrêtage numérique encodé, ≥3 échantillons
   *  consécutifs à |x| ≥ 0,999) — le composite limite à -0,5 dBFS, donc
   *  l'écrêtage se voit dans la source, pas dans le composite. */
  sourceClip: boolean;
}

/** Le .aif réellement enregistré à côté du pack (l'export livré, pas la recette). */
export interface KitAifDelivery {
  /** Le fichier .aif enregistré existe (confinement réel vérifié par l'appelant). */
  exists: boolean;
  /** Chemin relatif contrôlé — null si aucun candidat. */
  rel: string | null;
  /** Défauts mesurés sur le fichier livré (format OG, durée, marqueurs, recette). */
  problems: string[];
  /** Marqueurs du .aif == fenêtres de la recette matérialisée (true/false), null si non comparable. */
  matchesRecipe: boolean | null;
}

export interface KitQualificationInput {
  kit: string;
  /** Erreur de lecture du .pack.json (JSON illisible/corrompu) — sinon null. */
  packReadError: string | null;
  /** Problèmes de schéma (validatePack du contrat commun, en lecture seule). */
  schemaProblems: string[];
  /** Divergences d'identité (N77) : nom interne ≠ nom du fichier, convention
   *  d'un autre kit, rôles embarqués ≠ sidecar. Chaque entrée invalide le kit. */
  identityProblems: string[];
  /** Cibles du pack — le format OG attendu, jamais Field. */
  packFormat: { format?: unknown; version?: unknown; target?: unknown };
  /** Pads relevés (24 en général ; moins si le pack est cassé). */
  pads: QualiPad[];
  /** Convention DÉCLARÉE (pack.convention et/ou convention-pads.json). */
  conventionDeclared: { roles: Record<string, number>; distinct: number | null } | null;
  /** Pochette : déclarée dans le pack (ou défaut), existence et validité.
   *  `undecidable` : le décodeur d'image est indisponible — la pochette
   *  n'est ni prouvée saine ni prouvée corrompue. Elle part « à vérifier »,
   *  JAMAIS en qualite (contre-recette 60adf13). */
  cover: { declared: string | null; exists: boolean; validImage: boolean; undecidable?: boolean; reason?: string } | null;
  /** Pads tronqués par le budget 12 s (queues coupées), relevés du composite. */
  truncatedPads: number[];
  /** Sources introuvables/indécodables lors de la matérialisation. */
  missingSources: string[];
  /** Le .aif enregistré (N77) : sans lui, un kit n'est JAMAIS « qualite » —
   *  on ne prétend pas avoir testé un export absent. Null = non contrôlé
   *  (l'appelant n'a pas pu relever l'information : bloqué aussi). */
  aif: KitAifDelivery | null;
}

export interface DuplicateGroup {
  kind: 'pcm-identique' | 'source-identique';
  pads: number[];
  label: string;
}

export interface AnchorCheck {
  pad: number;
  role: string;
  expected: Op1SoundFamily[];
  measured: Op1SoundFamily | null;
  ok: boolean;
}

export interface KitQualificationResult {
  kit: string;
  verdict: KitVerdictName;
  profile: KitProfile;
  problems: string[];
  warnings: string[];
  observations: string[];
  padCount: number;
  decodable: number;
  audible: number;
  distinctSources: number;
  distinctPcm: number;
  duplicates: DuplicateGroup[];
  anchors: AnchorCheck[];
  conventionLie: string[];
  cover: { declared: string | null; exists: boolean; validImage: boolean; undecidable?: boolean; reason?: string } | null;
  aif: KitAifDelivery | null;
  levels: { pad: number; peakDbfs: number | null; clip: boolean }[];
  ogFormatOk: boolean;
}

/**
 * Normalisation documentée du PCM pour les empreintes : quantification Int16
 * LE du mono (voir en-tête du module). Pure et partagée entre le CLI et les
 * tests — un seul codage, une seule explication.
 */
export function normalizedPcmBytes(mono: Float32Array): Uint8Array {
  const out = new Uint8Array(mono.length * 2);
  const dv = new DataView(out.buffer);
  for (let i = 0; i < mono.length; i++) {
    const x = Math.max(-1, Math.min(1, mono[i]));
    const q = Math.round(x * 32767);
    dv.setInt16(i * 2, q, true);
  }
  return out;
}

/** dBFS d'une amplitude linéaire (0 → -Infinity). */
export const dbfs = (linear: number): number => 20 * Math.log10(Math.max(linear, 1e-9));

/** Regroupe les pads qui pointent vers le même fichier ou le même PCM. */
export function findDuplicates(pads: QualiPad[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const bySource = new Map<string, number[]>();
  const byPcm = new Map<string, number[]>();
  for (const p of pads) {
    if (!p.confined || !p.exists || !p.decoded) continue;
    if (p.source) {
      const list = bySource.get(p.source) ?? [];
      list.push(p.pad);
      bySource.set(p.source, list);
    }
    if (p.fingerprint) {
      const list = byPcm.get(p.fingerprint) ?? [];
      list.push(p.pad);
      byPcm.set(p.fingerprint, list);
    }
  }
  // Alias de source : même fichier référencé par plusieurs pads — légitime
  // seulement si des fenêtres différentes (sourceStartSec/EndSec) en font de
  // vraies variantes ; le groupe PCM tranche.
  for (const [source, list] of bySource) {
    if (list.length > 1) {
      const fingerprints = new Set(list.map((pad) => pads.find((p) => p.pad === pad)?.fingerprint ?? ''));
      const kind: DuplicateGroup['kind'] = fingerprints.size === 1 ? 'pcm-identique' : 'source-identique';
      groups.push({ kind, pads: list, label: source });
    }
  }
  // PCM identique via des fichiers différents (alias déguisés).
  for (const [fp, list] of byPcm) {
    if (list.length > 1) {
      const sources = new Set(list.map((pad) => pads.find((p) => p.pad === pad)?.source ?? ''));
      if (sources.size > 1) {
        groups.push({ kind: 'pcm-identique', pads: list, label: `PCM ${fp.slice(0, 12)}…` });
      }
    }
  }
  return groups;
}

/**
 * Le verdict d'un kit, à partir des mesures. Pure : même entrée → même
 * verdict, discutable seuil par seuil (constantes exportées ci-dessus).
 */
export function qualifyKit(input: KitQualificationInput): KitQualificationResult {
  const problems: string[] = [];
  const warnings: string[] = [];
  const observations: string[] = [];
  const pads = input.pads;

  // ---- 1. INVALIDE : les données ne sont pas fiables ----------------------
  if (input.packReadError) problems.push(`pack illisible : ${input.packReadError}`);
  problems.push(...input.schemaProblems);
  // N77 — identité explicite unique : le nom interne, le nom de fichier et la
  // convention sélectionnée doivent désigner LE MÊME kit. Toute divergence
  // est un mensonge d'identité, pas un détail cosmétique.
  problems.push(...(input.identityProblems ?? []));

  // Format/version/cible : le contrat commun (validatePack) les vérifie déjà —
  // on n'ajoute le détail OG que s'il n'est pas déjà couvert, pour ne jamais
  // compter deux fois le même défaut.
  const f = input.packFormat;
  if (!input.packReadError) {
    const deja = (mot: string) => input.schemaProblems.some((p) => p.toLowerCase().includes(mot));
    if (f.format !== 'resonance-op1-pack' && !deja('format')) problems.push(`format inconnu : ${String(f.format)}`);
    if (f.version !== 2 && f.version !== 1 && !deja('version')) problems.push(`version non supportée : ${String(f.version)}`);
    // Cible OG uniquement — un pack Field n'est pas un kit OG (mission §3).
    if (f.target !== 'op-1-drum-24' && !deja('cible')) problems.push(`cible non OG : ${String(f.target)}`);
  }

  const padNums = pads.map((p) => p.pad).sort((a, b) => a - b);
  if (pads.length !== 24) problems.push(`${pads.length} pads (24 attendus)`);
  if (padNums.some((n, i) => n !== i + 1)) problems.push('numéros de pads non 1..24');

  for (const p of pads) {
    if (!p.confined) problems.push(`pad ${p.pad} : source non confinée ${p.source}`);
    else if (!p.exists) problems.push(`pad ${p.pad} : source absente ${p.source}`);
    else if (!p.decoded) problems.push(`pad ${p.pad} : source indécodable ${p.source}`);
    else if (p.family === 'silence') {
      // Le pack prétend à 24 pads jouables : un silence non déclaré est un
      // PCM vide accidentel (CONVENTION-KITS-PRO §6 : bloque la certification).
      problems.push(`pad ${p.pad} : source silencieuse (PCM vide accidentel)`);
    }
  }
  for (const s of input.missingSources) {
    problems.push(`source introuvable à la matérialisation : ${s}`);
  }

  // Pochette déclarée corrompue = intégrité données (comme un JSON cassé).
  // Décodeur indisponible = ni saine ni corrompue : « à vérifier », jamais
  // invalide sur une preuve impossible (contre-recette 60adf13).
  const coverUndecidable = !!input.cover?.exists && !input.cover.validImage && !!input.cover.undecidable;
  if (input.cover) {
    if (input.cover.declared && input.cover.exists && !input.cover.validImage && !coverUndecidable) {
      problems.push(`pochette corrompue (${input.cover.reason ?? 'octets non image'}) : ${input.cover.declared}`);
    }
    if (coverUndecidable) {
      warnings.push(
        `pochette à vérifier : décodeur d'image indisponible${input.cover.reason ? ` (${input.cover.reason})` : ''} — jamais « qualite » sans preuve de décodage`
      );
    }
  }

  // N77 — le .aif ENREGISTRÉ est l'export livré : ses défauts mesurés sont
  // des défauts d'intégrité du kit tel que livré. Un kit sans .aif n'est pas
  // « qualite » : la recette est vérifiable en mémoire, l'export ne l'est pas.
  if (input.aif) {
    problems.push(...input.aif.problems);
  }

  // ---- mesures communes ----------------------------------------------------
  const decodable = pads.filter((p) => p.decoded).length;
  const audible = pads.filter((p) => p.decoded && !p.silent && p.family !== 'silence').length;
  const distinctSources = new Set(pads.filter((p) => p.decoded).map((p) => p.source)).size;
  const distinctPcm = new Set(pads.filter((p) => p.fingerprint).map((p) => p.fingerprint)).size;
  const duplicates = findDuplicates(pads);

  // ---- 2. ancrages mesurés (rôles prévus vs rôles mesurés, jamais le nom) --
  // Familles attendues : ROLE_FAMILIES, les plages mêmes qui attribuent les rôles.
  const anchors: AnchorCheck[] = ANCHOR_PADS.map((pad) => {
    const p = pads.find((x) => x.pad === pad);
    const measured = p?.family ?? null;
    const role = (Object.keys(ROLE_PADS) as (keyof typeof ROLE_PADS)[]).find((r) => ROLE_PADS[r] === pad)!;
    const expected = ROLE_FAMILIES[role];
    return { pad, role, expected, measured, ok: measured !== null && expected.includes(measured) };
  });
  const anchorsOk = anchors.filter((a) => a.ok).length;
  for (const a of anchors) {
    if (!a.ok) {
      observations.push(
        `ancrage ${a.role} pad ${a.pad} : famille mesurée ${a.measured ?? 'indécodable'} ≠ attendue ${a.expected.join(' ou ')}`
      );
    }
  }

  // ---- 3. convention déclarée vs mesures (détection de mensonge) ----------
  const conventionLie: string[] = [];
  if (input.conventionDeclared) {
    const roles = input.conventionDeclared.roles ?? {};
    for (const role of Object.keys(ROLE_PADS) as (keyof typeof ROLE_PADS)[]) {
      const expectedPad = ROLE_PADS[role];
      if ((roles[role] ?? 0) !== expectedPad) {
        conventionLie.push(`rôle déclaré ${role}=${String(roles[role] ?? '?')} ≠ contrat ${expectedPad}`);
      }
    }
    const declaredDistinct = input.conventionDeclared.distinct;
    if (declaredDistinct != null && decodable === 24 && declaredDistinct !== distinctPcm) {
      conventionLie.push(`distinct déclaré ${declaredDistinct} ≠ mesuré ${distinctPcm} (PCM normalisé)`);
    }
  } else {
    warnings.push('convention déclarée absente (ni pack.convention ni convention-pads.json)');
  }

  // ---- 4. niveaux, écrêtage, DC, marqueurs --------------------------------
  const levels = pads.map((p) => {
    const peak = p.compositePeak;
    const peakDb = peak != null ? dbfs(peak) : null;
    const clip = peakDb != null && peakDb > CLIP_DBFS;
    return { pad: p.pad, peakDbfs: peakDb == null ? null : Math.round(peakDb * 10) / 10, clip };
  });
  // Le composite limite à -0,5 dBFS : l'écrêtage du RENDU ne peut pas arriver
  // par construction. Ce qui se mesure : la cible documentée (≤ -1 dBFS après
  // tous les gains, CONVENTION-KITS-PRO §4) — une crête au plafond signifie
  // que le limiteur a été sollicité au lieu de baisser le gain.
  const ceilingPads = levels.filter((l) => l.peakDbfs != null && l.peakDbfs > PEAK_TARGET_DBFS + 0.01).map((l) => l.pad);
  if (ceilingPads.length) {
    warnings.push(
      `crête au plafond du limiteur aux pads ${ceilingPads.join(', ')} (> ${PEAK_TARGET_DBFS} dBFS) : baisser le gain, ne pas compter sur le clamp`
    );
  }
  const sourceClipPads = pads.filter((p) => p.sourceClip).map((p) => p.pad);
  if (sourceClipPads.length) {
    warnings.push(`écrêtage encodé dans la source aux pads ${sourceClipPads.join(', ')} (têtes plates)`);
  }

  const dcPads = pads.filter((p) => p.compositeDcRatio != null && p.compositeDcRatio > DC_RATIO_MAX).map((p) => p.pad);
  if (dcPads.length) observations.push(`composante continue dominante aux pads ${dcPads.join(', ')}`);

  const silentPads = pads.filter((p) => p.silent).map((p) => p.pad);
  const undeclaredSilent = silentPads;
  if (undeclaredSilent.length) warnings.push(`pads silencieux (non déclarés) : ${undeclaredSilent.join(', ')}`);

  // Marqueurs : fenêtres ordonnées, positives, dans le budget OG.
  let markersOk = true;
  let last = 0;
  for (const p of pads) {
    if (!p.windowSec) continue;
    const [s, e] = p.windowSec;
    if (s < last - 1e-9 || e <= s || e > OG_BUDGET_SEC + 1e-9) {
      markersOk = false;
      problems.push(`pad ${p.pad} : marqueurs incohérents [${s.toFixed(3)}, ${e.toFixed(3)}]s`);
    }
    last = Math.max(last, e);
  }
  if (input.truncatedPads.length) {
    observations.push(
      `queues coupées par le budget 12 s aux pads ${input.truncatedPads.join(', ')} — décision à documenter`
    );
  }

  // ---- 5. doublons : observation, pas condamnation sans contexte -----------
  const pcmDupes = duplicates.filter((d) => d.kind === 'pcm-identique');
  if (pcmDupes.length) {
    observations.push(
      `${pcmDupes.length} groupe(s) de pads au PCM identique (${pcmDupes.map((d) => d.pads.join('+')).join(', ')}) — alias, pas 24 sources distinctes`
    );
  }

  // ---- 6. verdict ---------------------------------------------------------
  let verdict: KitVerdictName;
  if (problems.length) {
    verdict = 'invalide';
  } else {
    verdict = 'materialisable';
  }

  // Pré-qualification artistique (verdict 3) — seulement si tout est sain.
  const qualityBlockers: string[] = [];
  if (verdict === 'materialisable') {
    if (audible < 24) qualityBlockers.push(`${24 - audible} pad(s) non audible(s)`);
    if (anchorsOk < 6) qualityBlockers.push(`${6 - anchorsOk} ancrage(s) rythme non mesuré(s) conforme(s)`);
    if (ceilingPads.length) qualityBlockers.push('crête > cible -1 dBFS (limiteur sollicité)');
    if (sourceClipPads.length) qualityBlockers.push('source écrêtée (têtes plates)');
    if (dcPads.length) qualityBlockers.push('DC dominant');
    if (conventionLie.length) qualityBlockers.push('convention déclarée ≠ mesures');
    if (distinctPcm < COMPACT_MIN_DISTINCT) qualityBlockers.push(`${distinctPcm} sources PCM distinctes (< ${COMPACT_MIN_DISTINCT})`);
    if (!input.cover?.exists) qualityBlockers.push('pochette absente');
    if (input.cover?.exists && !input.cover.validImage) qualityBlockers.push(coverUndecidable ? 'pochette à vérifier (décodeur indisponible)' : 'pochette invalide');
    if (!markersOk) qualityBlockers.push('marqueurs');

    // N77 — « recette matérialisable en mémoire » ≠ « AIF livré qualifié » :
    // sans export enregistré vérifié, le plafond est materialisable.
    if (!input.aif) {
      qualityBlockers.push('AIF enregistré non contrôlé');
      observations.push('AIF enregistré non contrôlé — verdict plafonné à materialisable');
    } else if (!input.aif.exists) {
      qualityBlockers.push('AIF livré absent');
      observations.push('AIF livré absent — recette vérifiée en mémoire seulement, jamais « qualifié »');
    } else if (input.aif.matchesRecipe === false) {
      qualityBlockers.push('marqueurs du AIF ≠ recette');
    }

    if (qualityBlockers.length === 0) verdict = 'qualite';
  }

  // ---- 7. profil (contrat §3) ---------------------------------------------
  let profile: KitProfile;
  if (verdict === 'invalide') {
    profile = 'invalide';
  } else if (verdict === 'materialisable' || qualityBlockers.length) {
    profile = 'brouillon';
    if (distinctPcm >= COMPACT_MIN_DISTINCT && anchorsOk === 6 && !conventionLie.length && audible === 24
      && !ceilingPads.length && !sourceClipPads.length && !dcPads.length) {
      profile = 'compact';
    }
  } else if (distinctPcm >= PRO_DISTINCT && anchorsOk === 6 && !conventionLie.length) {
    profile = 'pro';
  } else {
    profile = 'compact';
  }

  // Niveaux : observation aux zones de départ documentées, jamais bloquantes
  // seules (l'audition tranche).
  for (const level of levels) {
    if (level.peakDbfs == null) continue;
    const isAnchor = ANCHOR_PADS.includes(level.pad as (typeof ANCHOR_PADS)[number]);
    const zone = isAnchor ? LEVEL_ANCHOR_DBFS : LEVEL_SECONDARY_DBFS;
    if (!isAnchor && !SECONDARY_PADS.includes(level.pad as (typeof SECONDARY_PADS)[number])) continue;
    if (level.peakDbfs < zone[0] - 6 || level.peakDbfs > zone[1] + 3) {
      observations.push(
        `pad ${level.pad} : crête ${level.peakDbfs} dBFS hors zone de départ [${zone[0]}, ${zone[1]}] — à l'écoute`
      );
    }
  }

  return {
    kit: input.kit,
    verdict,
    profile,
    problems,
    warnings,
    observations,
    padCount: pads.length,
    decodable,
    audible,
    distinctSources,
    distinctPcm,
    duplicates,
    anchors,
    conventionLie,
    cover: input.cover,
    aif: input.aif,
    levels,
    ogFormatOk: f.target === 'op-1-drum-24' && f.format === 'resonance-op1-pack',
  };
}
