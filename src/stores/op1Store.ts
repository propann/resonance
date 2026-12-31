import { create } from 'zustand';

import { detectOp1, type Op1Detection } from '../services/op1Machine';

/**
 * Connection state of the OP-1 hardware: the app polls `op1:detect` while it
 * runs, so plugging the machine in (disk mode) shows up within a few seconds
 * without a restart.
 */

type Op1Status = 'unknown' | 'none' | 'connected';

interface Op1Store {
  status: Op1Status;
  /** Drive/volume root of the detected OP-1 (e.g. "F:\\"), or null. */
  root: string | null;
  /** `.aif` packs present in the machine's drum/user. */
  packs: string[];
  lastScanAt: number | null;
  refresh: () => Promise<Op1Detection>;
  /** Poll loop: call once at startup; returns the stop function. */
  startPolling: (intervalMs?: number) => () => void;
}

export const useOp1Store = create<Op1Store>((set, get) => ({
  status: 'unknown',
  root: null,
  packs: [],
  lastScanAt: null,
  refresh: async () => {
    const result = await detectOp1();
    set({
      status: result.root ? 'connected' : 'none',
      root: result.root,
      packs: result.packs,
      lastScanAt: Date.now(),
    });
    return result;
  },
  startPolling: (intervalMs = 5000) => {
    void get().refresh();
    const timer = setInterval(() => void get().refresh(), intervalMs);
    return () => clearInterval(timer);
  },
}));
