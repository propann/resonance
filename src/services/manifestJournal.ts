/**
 * Le catalogue est un instantané + un journal des ajouts. Quand on replie le
 * journal dans l'instantané, celui-ci retient ce qu'il a absorbé (taille et
 * empreinte). Si l'ordinateur s'éteint avant que le journal soit retiré, on
 * sait donc quelles lignes sont déjà prises en compte : d'anciennes entrées ne
 * reviennent pas (N41).
 */
export interface JournalCheckpoint { bytes: number; sha256: string }

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function checkpointOf(journal: Uint8Array): Promise<JournalCheckpoint | undefined> {
  return journal.length ? { bytes: journal.length, sha256: await sha256Hex(journal) } : undefined;
}

/** La partie du journal que l'instantané ne contient pas encore. */
export async function journalAfterCheckpoint(journal: Uint8Array, checkpoint: unknown): Promise<Uint8Array> {
  const mark = checkpoint as Partial<JournalCheckpoint> | undefined;
  if (!mark || !Number.isSafeInteger(mark.bytes) || mark.bytes! <= 0 || mark.bytes! > journal.length) return journal;
  return (await sha256Hex(journal.subarray(0, mark.bytes))) === mark.sha256 ? journal.subarray(mark.bytes) : journal;
}
