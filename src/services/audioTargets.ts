/** Les niveaux visés, partagés par l'application et les outils (CONVENTION.md §3). */
export const TARGET_LUFS_ONE_SHOT = -18;
export const TARGET_LUFS_LOOP = -14;
/** Crête réelle maximale d'un son rangé dans la bibliothèque. */
export const LIBRARY_TRUE_PEAK_DB = -0.5;
/** Crête maximale d'un pad dans un kit fini. */
export const KIT_PEAK_DBFS = -1;
/** Plus grand gain automatique, en plus ou en moins. */
export const MAX_GAIN_DB = 12;

/** Gain à appliquer pour amener un son mesuré au niveau visé. */
export const gainToTarget = (lufs: number, isLoop: boolean): number =>
  Math.max(-MAX_GAIN_DB, Math.min(MAX_GAIN_DB, (isLoop ? TARGET_LUFS_LOOP : TARGET_LUFS_ONE_SHOT) - lufs));
