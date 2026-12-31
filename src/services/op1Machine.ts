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
}

export interface Op1SendResult {
  ok: boolean;
  error?: string;
  aif?: string;
  convention?: string;
  bytes?: number;
  packs?: string[];
}

export interface Op1Bridge {
  detect(): Promise<Op1Detection>;
  rescan(): Promise<Op1Detection>;
  listPacks(): Promise<Op1Detection>;
  sendPack(payload: {
    fileName: string;
    aif: ArrayBuffer;
    conventionName: string;
    conventionJson: string;
  }): Promise<Op1SendResult>;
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
