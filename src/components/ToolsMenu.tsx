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
    const stopOutput = bridge.onOutput(({ id, line }) => {
      setRunning(id);
      setLines((cur) => [...cur.slice(-60), line]);
    });
    const stopDone = bridge.onDone(({ id, code }) => {
      setRunning((cur) => (cur === id ? null : cur));
      setLastCode((cur) => ({ ...cur, [id]: code }));
      if (code === 0) toast.success('Outil terminé.');
      else toast.error(`L'outil s'est arrêté sur une erreur (code ${String(code)}).`);
    });
    return () => {
      stopOutput?.();
      stopDone?.();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!isToolsAvailable()) return null;

  const run = async (id: string, destructive?: boolean) => {
    const bridge = toolsBridge();
    if (!bridge) return;
    // N06 : action destructive → case de confirmation obligatoire.
    if (destructive && !confirmDestructive) {
      toast.error('Cet outil modifie vos fichiers : cochez d’abord la case d’autorisation.');
      return;
    }
    setLines([]);
    const res = await bridge.run(id, { confirm: destructive ? true : undefined, dryRun: destructive ? false : undefined });
    if (!res.ok) {
      toast.error(res.error ?? "L'outil n'a pas pu démarrer.");
      return;
    }
    setRunning(id);
    setConfirmDestructive(false);
  };

  return (
    <div className="relative shrink-0" ref={panelRef}>
      <button
        id="main-tools-btn"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 items-center gap-1.5 rounded border border-(--control) bg-(--panel) px-2.5 text-xs font-semibold text-(--ink) hover:bg-(--hover)"
        title="Outils de la bibliothèque : trier, vérifier, fabriquer des kits"
      >
        <Wrench className="w-3.5 h-3.5" />
        <span>Outils</span>
        {running && <span className="w-1.5 h-1.5 rounded-full bg-(--focus) animate-pulse" />}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-[26rem] z-50 bg-(--panel) border border-(--control) rounded shadow-lg p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-(--ink)">Outils de la bibliothèque</span>
            {running && (
              <button
                onClick={() => void toolsBridge()?.stop()}
                className="flex items-center gap-1 px-2 py-0.5 rounded bg-(--error-surface) text-(--error) border border-(--error) text-xs"
              >
                <Square className="w-2.5 h-2.5" /> Arrêter
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 rounded bg-(--warning-surface) px-2 py-1.5 text-xs text-(--warning) select-none" title="À cocher avant chaque outil qui déplace, renomme ou supprime des fichiers">
            <input
              type="checkbox"
              checked={confirmDestructive}
              onChange={(e) => setConfirmDestructive(e.target.checked)}
              className="accent-(--warning)"
            />
            Autoriser le prochain outil à modifier mes fichiers
          </label>
          <div className="space-y-1">
            {tools.map((t) => {
              const isRunning = running === t.id;
              const code = lastCode[t.id];
              return (
                <div key={t.id} className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isRunning ? 'bg-(--focus) animate-pulse' : code === 0 ? 'bg-(--success)' : code === null || code === undefined ? 'bg-(--rail)' : 'bg-(--error)'
                    }`}
                  />
                  <span className="flex-1 text-xs text-(--ink)" title={t.label}>
                    {t.label}
                    {t.destructive && <span className="ml-1.5 whitespace-nowrap rounded bg-(--warning-surface) px-1 text-[10px] text-(--warning)">modifie les fichiers</span>}
                  </span>
                  <button
                    disabled={running !== null || Boolean(t.disabledReason)}
                    title={t.disabledReason}
                    onClick={() => void run(t.id, t.destructive)}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-(--sel) hover:bg-(--focus) hover:text-(--text-inv) text-(--focus) border border-(--focus) text-xs disabled:pointer-events-none disabled:opacity-40"
                  >
                    <Play className="w-2.5 h-2.5 fill-current" />
                    {t.disabledReason ? 'Suspendu' : isRunning ? 'En cours…' : 'Lancer'}
                  </button>
                </div>
              );
            })}
          </div>

          {lines.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded bg-(--display-bg) p-2 font-mono text-[11px] leading-relaxed text-(--display-text) whitespace-pre-wrap">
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
