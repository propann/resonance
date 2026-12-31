/**
 * What the engines page shows: one entry per instrument slot.
 *
 * The page renders this list blindly — it never knows what an engine is,
 * only that it can produce a bridge matching the `EngineBridge` contract
 * (see services/engineBridge.ts). The four compiled Mutable engines are
 * the first slots; Dexed is a declared slot whose build does not exist yet.
 *
 * Adding an engine — including, one day, a bridged VST — is: build the
 * bridge, drop it in `public/engines/<id>/`, add one line here. The page,
 * the atelier and the OP-1 kit builder all pick it up from this table.
 */
import type { NativeEngineId } from './engineBridge';

export interface EngineSlot {
  readonly id: NativeEngineId;
  readonly label: string;
  /** 'wasm' = a shipped bridge exists; 'slot' = declared, not built yet. */
  readonly kind: 'wasm' | 'slot';
  /** Shown on the slot when it cannot load yet. */
  readonly note?: string;
}

export const ENGINE_SLOTS: readonly EngineSlot[] = [
  { id: 'mutable-plaits', label: 'Plaits (Mutable)', kind: 'wasm' },
  { id: 'mutable-rings', label: 'Rings (Mutable)', kind: 'wasm' },
  { id: 'mutable-clouds', label: 'Clouds (Mutable)', kind: 'wasm' },
  { id: 'mutable-elements', label: 'Elements (Mutable)', kind: 'wasm' },
  {
    id: 'dexed',
    label: 'Dexed (DX7)',
    kind: 'slot',
    note: 'Prévu — pas encore compilé (JUCE).',
  },
];
