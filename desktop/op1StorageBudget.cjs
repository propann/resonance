'use strict';
// USB-visible allocation only. This is NOT a measurement of the internal NAND.
const MIB = 1024 * 1024;
const RESERVE_BYTES = 64 * MIB;
const WARNING_BYTES = 96 * MIB;
const OVERHEAD_BYTES = 4 * MIB;

function storageBudget(stats) {
  const blockBytes = Number(stats?.bsize);
  const totalBytes = Number(stats?.blocks) * blockBytes;
  const freeBytes = Number(stats?.bavail) * blockBytes;
  const valid = [blockBytes,totalBytes,freeBytes].every(Number.isSafeInteger) &&
    blockBytes > 0 && totalBytes > 0 && freeBytes >= 0 && freeBytes <= totalBytes;
  return {
    source: 'usb-volume',
    totalBytes: valid ? totalBytes : null,
    freeBytes: valid ? freeBytes : null,
    reserveBytes: RESERVE_BYTES,
    warningBytes: WARNING_BYTES,
    usableForTransferBytes: valid ? Math.max(0, freeBytes - RESERVE_BYTES) : null,
    blockBytes: valid ? blockBytes : null,
    storageState: !valid ? 'unknown' : freeBytes < RESERVE_BYTES ? 'protected' :
      freeBytes < WARNING_BYTES ? 'low' : 'ok',
  };
}
function assertRecordingReserve(stats, fileSizes) {
  const budget = storageBudget(stats);
  if (budget.freeBytes === null) throw new Error('Espace libre USB non mesurable : transfert refusé.');
  if (!Array.isArray(fileSizes) || !fileSizes.length ||
      fileSizes.some(n => !Number.isSafeInteger(n) || n <= 0)) throw new Error('Taille de transfert inconnue.');
  // Staging and final copy coexist, with each file rounded to a disk block.
  const peakBytes = 2 * fileSizes.reduce((sum,n) => sum + Math.ceil(n / budget.blockBytes) * budget.blockBytes,0) + OVERHEAD_BYTES;
  if (!Number.isSafeInteger(peakBytes) || budget.freeBytes - peakBytes < RESERVE_BYTES) {
    throw new Error('Réserve d’enregistrement protégée : garder au moins 64 Mio libres sur le volume USB après transfert et staging.');
  }
  return {...budget,peakBytes,remainingDuringTransfer:budget.freeBytes-peakBytes};
}
module.exports = { RESERVE_BYTES, WARNING_BYTES, storageBudget, assertRecordingReserve };
