import { create } from 'zustand';

import { detectOp1, getOp1Storage, op1Bridge, type Op1Detection, type Op1Storage } from '../services/op1Machine';

/**
 * Connection state of the OP-1 hardware: the app polls `op1:detect` while it
 * runs, so plugging the machine in (disk mode) shows up within a few seconds
 * without a restart. Storage (disk usage + pack sizes) rides along when the
 * machine is connected — statfs is cheap, the poll stays 5 s.
 */

type Op1Status = 'unknown' | 'none' | 'connected' | 'ambiguous';

interface Op1Store {
  status: Op1Status;
  /** Drive/volume root of the detected OP-1 (e.g. "F:\\"), or null. */
  root: string | null;
  /** `.aif` packs present in the machine's drum/user. */
  packs: string[];
  /** Disk usage + per-pack sizes when connected, else null. */
  storage: Op1Storage | null;
  lastScanAt: number | null;
  refresh: () => Promise<Op1Detection>;
  setReserveSeconds: (seconds:number) => Promise<{ok:boolean;error?:string}>;
  /** Poll loop: call once at startup; returns the stop function. */
  startPolling: (intervalMs?: number) => () => void;
}

let refreshRevision = 0;

export const useOp1Store = create<Op1Store>((set, get) => ({
  status: 'unknown',
  root: null,
  packs: [],
  storage: null,
  lastScanAt: null,
  refresh: async () => {
    const ticket = ++refreshRevision;
    const result = await detectOp1();
    const measured = await getOp1Storage();
    if (ticket !== refreshRevision) return {root:null,packs:[]};
    const storage = measured?.root === result.root ? measured : null;
    set({
      status: result.root ? 'connected' : result.ambiguous ? 'ambiguous' : 'none',
      root: result.root,
      packs: result.packs,
      storage,
      lastScanAt: Date.now(),
    });
    return result;
  },
  setReserveSeconds: async (seconds) => {
    const bridge=op1Bridge();
    if (!bridge?.setReserve) return {ok:false,error:'Réglage réservé à la version desktop actualisée.'};
    try {
      const result=await bridge.setReserve(seconds);
      if (!result.ok || !result.policy) return {ok:false,error:result.error || 'Réglage refusé.'};
      ++refreshRevision;
      const previous=get().storage;
      const free=previous?.freeBytes ?? null;
      const policy=result.policy;
      set({storage:{root:get().root,totalBytes:previous?.totalBytes??null,freeBytes:free,packs:previous?.packs??[],
        measuredAt:previous?.measuredAt??null,inventory:previous?.inventory??null,...policy,source:'usb-volume',
        usableForTransferBytes:free===null?null:Math.max(0,free-policy.reserveBytes),
        storageState:free===null?'unknown':free<policy.reserveBytes?'protected':free<policy.warningBytes?'low':'ok'}});
      void get().refresh();
      return {ok:true};
    } catch { return {ok:false,error:'Impossible d’enregistrer la réserve.'}; }
  },
  startPolling: (intervalMs = 5000) => {
    void get().refresh();
    const timer = setInterval(() => void get().refresh(), intervalMs);
    return () => clearInterval(timer);
  },
}));
