import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, Wrench } from 'lucide-react';
import { isToolsAvailable, toolsBridge, type ToolInfo } from '../services/toolsBridge';
import { toast } from '../stores/toastStore';

/**
 * Le point d'entrée unique des outils hors-ligne : un bouton « OUTILS » et un
 * petit menu. Chaque outil lance le script CLI correspondant en arrière-plan
 * (un seul à la fois) et sa sortie s'affiche en direct en dessous.
 */
export const ToolsMenu: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [lastCode, setLastCode] = useState<Record<string, number | null>>({});
  const [lines, setLines] = useState<string[]>([]);
  const [confirmDestructive, setConfirmDestructive] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const bridge = toolsBridge();
    if (!bridge) return;
    void bridge.list().then(setTools);
    void bridge.status().then((ids) => setRunning(ids[0] ?? null));
    bridge.onOutput(({ id, line }) => {
      setRunning(id);
      setLines((cur) => [...cur.slice(-60), line]);
    });
    bridge.onDone(({ id, code }) => {
      setRunning((cur) => (cur === id ? null : cur));
      setLastCode((cur) => ({ ...cur, [id]: code }));
      if (code === 0) toast.success('Outil terminé.');
      else toast.error(`Outil terminé avec le code ${String(code)}.`);
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  if (!isToolsAvailable()) return null;

  const run = async (id: string, destructive?: boolean) => {
    const bridge = toolsBridge();
    if (!bridge) return;
    // N06 : action destructive → case de confirmation obligatoire.
    if (destructive && !confirmDestructive) {
      toast.error('Action destructive : cochez la case de confirmation avant de lancer.');
      return;
    }
    setLines([]);
    const res = await bridge.run(id, { confirm: destructive ? true : undefined, dryRun: destructive ? false : undefined });
    if (!res.ok) {
      toast.error(res.error ?? "L'outil n'a pas pu démarrer.");
      return;
    }
    setRunning(id);
  };

  return (
    <div className="relative" ref={panelRef}>
      <button
        id="main-tools-btn"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 px-2.5 py-1 bg-(--rail) hover:bg-(--rail) text-(--text-2) hover:text-(--ink) font-bold text-[10px] font-pixel border-2 border-(--line) pixel-btn"
        title="Outils hors-ligne de la bibliothèque (tri, vérification, fabrique de packs, analyse OP-1)"
      >
        <Wrench className="w-3.5 h-3.5" />
        <span>OUTILS</span>
        {running && <span className="w-1.5 h-1.5 rounded-full bg-(--focus) animate-pulse" />}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[26rem] z-50 bg-(--paper) border border-(--line) rounded-xl shadow-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-(--text-2)">Outils hors-ligne</span>
            {running && (
              <button
                onClick={() => void toolsBridge()?.stop()}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-red-500/20 text-red-400 border border-red-500/40 text-[10px] font-mono"
              >
                <Square className="w-2.5 h-2.5" /> Arrêter
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 text-[10px] text-(--text-2) select-none" title="N06 : confirmation opérateur requise pour toute action destructive (tri, nettoyage, purge machine)">
            <input
              type="checkbox"
              checked={confirmDestructive}
              onChange={(e) => setConfirmDestructive(e.target.checked)}
              className="accent-red-500"
            />
            Confirmer les actions destructives
          </label>
          <div className="space-y-1">
            {tools.map((t) => {
              const isRunning = running === t.id;
              const code = lastCode[t.id];
              return (
                <div key={t.id} className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isRunning ? 'bg-(--focus) animate-pulse' : code === 0 ? 'bg-emerald-400' : code === null || code === undefined ? 'bg-(--rail)' : 'bg-red-400'
                    }`}
                  />
                  <span className="flex-1 text-[11px] text-(--ink) truncate" title={t.label}>{t.label}{t.destructive ? ' ⚠' : ''}</span>
                  <button
                    disabled={running !== null || Boolean(t.disabledReason)}
                    title={t.disabledReason}
                    onClick={() => void run(t.id, t.destructive)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-(--sel)/15 hover:bg-(--sel)/30 text-(--focus) border border-(--focus)/30 text-[10px] font-mono disabled:opacity-40"
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {t.disabledReason ? 'Suspendu' : isRunning ? 'En cours…' : 'Lancer'}
                  </button>
                </div>
              );
            })}
          </div>

          {lines.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-lg bg-black/50 border border-(--line) p-2 font-mono text-[10px] leading-relaxed text-(--text-2) whitespace-pre-wrap">
              {lines.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
