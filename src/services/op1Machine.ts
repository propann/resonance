/**
 * Typed access to the OP-1 machine bridge (`window.resonanceOP1`), present
 * only in the desktop build. In a plain browser the bridge is undefined and
 * every call degrades to "no machine".
 */

export interface Op1Detection {
  /** Absolute root of the detected OP-1 disk, or null. */
  root: string | null;
  /** `.aif` packs already sitting in the machine's drum/user. */
  packs: string[];
  ambiguous?: boolean;
}

/** Simple storage view of the machine: disk usage + what occupies it. */
export interface Op1PackSize {
  name: string;
  bytes: number | null;
}

export interface Op1ReservePolicy {
  reserveSeconds: number;
  reserveBytes: number;
  warningBytes: number;
  reserveFloorBytes: number;
  fourTrackBytesPerSecond: number;
  minimumReserveSeconds: number;
  maximumReserveSeconds: number;
  reserveStepSeconds: number;
}
export interface Op1Inventory {
  source: 'usb-visible';
  status: 'complete' | 'partial';
  families: Record<'drum' | 'sampler' | 'preset' | 'unknown', {count:number;bytes:number}>;
  skipped: number;
  visited: number;
  scannedAt: number;
}
export interface Op1Storage extends Partial<Op1ReservePolicy> {
  root: string | null;
  totalBytes: number | null;
  freeBytes: number | null;
  packs: Op1PackSize[];
  /** USB-visible capacity; not internal firmware flash. */
  source?: 'usb-volume';
  usableForTransferBytes?: number | null;
  storageState?: 'unknown' | 'protected' | 'low' | 'ok';
  measuredAt?: number | null;
  inventory?: Op1Inventory | null;
}

export interface Op1SendResult {
  ok: boolean;
  error?: string;
  aif?: string;
  convention?: string;
  bytes?: number;
  packs?: string[];
}

export interface Op1SynthSendResult {
  ok: boolean;
  error?: string;
  aif?: string;
  bytes?: number;
}

export interface Op1Bridge {
  detect(): Promise<Op1Detection>;
  storage(): Promise<Op1Storage>;
  setReserve?(seconds: number): Promise<{ok:boolean; policy?:Op1ReservePolicy;error?:string}>;
  rescan(): Promise<Op1Detection>;
  listPacks(): Promise<Op1Detection>;
  sendPack(payload: {
    target: 'op-1-original';
    expectedRoot: string;
    fileName: string;
    aif: ArrayBuffer;
    conventionName: string;
    conventionJson: string;
  }): Promise<Op1SendResult>;
  /** Push one sampler patch (.aif) into the machine's synth/ folder. */
  sendSynthPatch(payload: { target: 'op-1-original'; expectedRoot: string; fileName: string; aif: ArrayBuffer }): Promise<Op1SynthSendResult>;
}

declare global {
  interface Window {
    resonanceOP1?: Op1Bridge;
  }
}

export function isOp1BridgeAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.resonanceOP1;
}

export function op1Bridge(): Op1Bridge | null {
  return (typeof window !== 'undefined' && window.resonanceOP1) || null;
}

/** Detect the connected OP-1; resolves to {root:null, packs:[]} anywhere else. */
export async function detectOp1(): Promise<Op1Detection> {
  const bridge = op1Bridge();
  if (!bridge) return { root: null, packs: [] };
  try {
    return await bridge.detect();
  } catch {
    return { root: null, packs: [] };
  }
}

/** Storage of the connected OP-1; nulls everywhere but on the real machine. */
export async function getOp1Storage(): Promise<Op1Storage> {
  const bridge = op1Bridge();
  if (!bridge) return { root: null, totalBytes: null, freeBytes: null, packs: [] };
  try {
    return await bridge.storage();
  } catch {
    return { root: null, totalBytes: null, freeBytes: null, packs: [] };
  }
}
