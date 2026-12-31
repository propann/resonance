import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useToastStore, type ToastKind } from '../stores/toastStore';

const STYLE: Record<ToastKind, { border: string; text: string; Icon: React.ComponentType<{ className?: string }> }> = {
  info: { border: 'border-(--focus)/50', text: 'text-(--focus)', Icon: Info },
  success: { border: 'border-(--focus)/50', text: 'text-(--success)', Icon: CheckCircle2 },
  error: { border: 'border-(--error)/50', text: 'text-(--error)', Icon: AlertTriangle },
};

export const Toaster: React.FC = () => {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(92vw,380px)] flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map(({ id, kind, message }) => {
        const { border, text, Icon } = STYLE[kind];
        return (
          <div
            key={id}
            className={`pointer-events-auto flex items-start gap-2 rounded-lg border ${border} bg-(--paper)/95 px-3 py-2.5 text-xs text-(--ink) shadow-2xl backdrop-blur`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${text}`} />
            <span className="flex-1 leading-snug">{message}</span>
            <button
              onClick={() => dismiss(id)}
              className="shrink-0 text-(--text-2) hover:text-(--ink)"
              aria-label="Fermer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
