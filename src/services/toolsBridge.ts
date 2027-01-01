/**
 * Pont vers les outils hors-ligne (tools/*.mts) lancés par le process main.
 * Un seul bouton « OUTILS » dans le header ; ici on ne fait que relayer
 * list/run/stop + le flux de sortie, rien de plus.
 */

export interface ToolInfo {
  id: string;
  label: string;
  disabledReason?: string;
  /** Action destructive (tri --apply, nettoyage, purge machine) : exige une confirmation opérateur (N06). */
  destructive?: boolean;
}

export interface ToolOutput {
  id: string;
  line: string;
}

export interface ToolDone {
  id: string;
  code: number | null;
}

interface ToolsBridge {
  list: () => Promise<ToolInfo[]>;
  run: (id: string, opts?: { confirm?: boolean; dryRun?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  stop: () => Promise<boolean>;
  status: () => Promise<string[]>;
  /** Rend la fonction qui arrête l'écoute. */
  onOutput: (cb: (p: ToolOutput) => void) => (() => void) | undefined;
  onDone: (cb: (p: ToolDone) => void) => (() => void) | undefined;
}

declare global {
  interface Window {
    resonanceTools?: ToolsBridge;
  }
}

export function isToolsAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.resonanceTools;
}

export function toolsBridge(): ToolsBridge | null {
  return (typeof window !== 'undefined' && window.resonanceTools) || null;
}
