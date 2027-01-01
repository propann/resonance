'use strict';
// USB-visible allocation only. This is NOT a measurement of the internal NAND.
const MIB = 1024 * 1024;
const RESERVE_BYTES = 64 * MIB;
const WARNING_BYTES = 96 * MIB;
const OVERHEAD_BYTES = 4 * MIB;
const DEFAULT_RESERVE_SECONDS = 180, MAX_RESERVE_SECONDS = 360, STEP_SECONDS = 30;
const FOUR_TRACK_BYTES_PER_SECOND = 4 * 44100 * 2;
function validReserveSeconds(value) {
  return Number.isInteger(value) && value >= DEFAULT_RESERVE_SECONDS && value <= MAX_RESERVE_SECONDS &&
    value % STEP_SECONDS === 0;
}
function reservePolicy(value) {
  // Missing preferences retain the original floor. Corrupt saved values use
  // the largest reservation, never silently weaken a previously chosen one.
  const reserveSeconds = value === undefined || value === null ? DEFAULT_RESERVE_SECONDS :
    validReserveSeconds(value) ? value : MAX_RESERVE_SECONDS;
  const reserveBytes = Math.max(RESERVE_BYTES, Math.ceil(reserveSeconds * FOUR_TRACK_BYTES_PER_SECOND / MIB) * MIB);
  return { reserveSeconds, reserveBytes, warningBytes: Math.max(WARNING_BYTES,reserveBytes+32*MIB),
    minimumReserveSeconds: DEFAULT_RESERVE_SECONDS, maximumReserveSeconds: MAX_RESERVE_SECONDS, reserveStepSeconds: STEP_SECONDS,
    reserveFloorBytes: RESERVE_BYTES, fourTrackBytesPerSecond: FOUR_TRACK_BYTES_PER_SECOND };
}

function storageBudget(stats, reserveSeconds) {
  const policy = reservePolicy(reserveSeconds);
  const blockBytes = Number(stats?.bsize);
  const totalBytes = Number(stats?.blocks) * blockBytes;
  const freeBytes = Number(stats?.bavail) * blockBytes;
  const valid = [blockBytes,totalBytes,freeBytes].every(Number.isSafeInteger) &&
    blockBytes > 0 && totalBytes > 0 && freeBytes >= 0 && freeBytes <= totalBytes;
  return {
    source: 'usb-volume',
    totalBytes: valid ? totalBytes : null,
    freeBytes: valid ? freeBytes : null,
    ...policy,
    usableForTransferBytes: valid ? Math.max(0, freeBytes - policy.reserveBytes) : null,
    blockBytes: valid ? blockBytes : null,
    storageState: !valid ? 'unknown' : freeBytes < policy.reserveBytes ? 'protected' :
      freeBytes < policy.warningBytes ? 'low' : 'ok',
  };
}
function assertRecordingReserve(stats, fileSizes, reserveSeconds) {
  const budget = storageBudget(stats,reserveSeconds);
  if (budget.freeBytes === null) throw new Error('Espace libre USB non mesurable : transfert refusé.');
  if (!Array.isArray(fileSizes) || !fileSizes.length ||
      fileSizes.some(n => !Number.isSafeInteger(n) || n <= 0)) throw new Error('Taille de transfert inconnue.');
  // Staging and final copy coexist, with each file rounded to a disk block.
  const peakBytes = 2 * fileSizes.reduce((sum,n) => sum + Math.ceil(n / budget.blockBytes) * budget.blockBytes,0) + OVERHEAD_BYTES;
  if (!Number.isSafeInteger(peakBytes) || budget.freeBytes - peakBytes < budget.reserveBytes) {
    throw new Error('Réserve d’enregistrement protégée : garder au moins '+budget.reserveBytes/MIB+' Mio libres sur le volume USB après transfert et staging.');
  }
  return {...budget,peakBytes,remainingDuringTransfer:budget.freeBytes-peakBytes};
}
module.exports = { RESERVE_BYTES, WARNING_BYTES, storageBudget, assertRecordingReserve, reservePolicy, validReserveSeconds };
