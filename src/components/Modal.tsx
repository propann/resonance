import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full';

const WIDTH: Record<Exclude<ModalSize, 'full'>, string> = {
  sm: 'max-w-md',
  md: 'max-w-2xl',
  lg: 'max-w-4xl',
  xl: 'max-w-6xl',
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  /** Hex accent for the border and title. */
  accent?: string;
  size?: ModalSize;
  /** Extra controls shown in the header, left of the close button. */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  /** Overrides the default padded scroll body. */
  bodyClassName?: string;
}

/**
 * The single window shell for every modal: dim + blur backdrop, centred panel
 * with an accent border, a consistent header (icon · title · subtitle ·
 * actions · close) and a scrolling body. Backdrop click and the global Escape
 * key both close it.
 */
export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  icon,
  accent = 'var(--focus)',
  size = 'lg',
  headerRight,
  children,
  bodyClassName,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const focusable = () => [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])')]
      .filter(el => el.tabIndex >= 0 && el.getClientRects().length > 0);
    // Focus the dialog itself rather than an arbitrary destructive action.
    dialog.focus();
    const onKey = (event: KeyboardEvent) => {
      const dialogs = [...document.querySelectorAll('[data-resonance-dialog]')];
      if (dialogs[dialogs.length - 1] !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); closeRef.current(); return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      const current = document.activeElement;
      if (!items.length) { event.preventDefault(); dialog.focus(); }
      else if (!dialog.contains(current) || current === dialog || (event.shiftKey && current === items[0]) || (!event.shiftKey && current === items[items.length - 1])) {
        event.preventDefault(); (event.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    const onFocus = (event: FocusEvent) => {
      const dialogs = [...document.querySelectorAll('[data-resonance-dialog]')];
      if (dialogs[dialogs.length - 1] === dialog && !dialog.contains(event.target as Node)) dialog.focus();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocus);
      document.body.style.overflow = previous;
      if (previousFocus?.isConnected) { previousFocus.focus(); return; }
      // Le bouton d'origine a disparu : revenir à la fenêtre du dessous, ou à
      // la page, plutôt que de perdre le clavier.
      const under = [...document.querySelectorAll<HTMLElement>('[data-resonance-dialog]')].filter((d) => d !== dialog).pop();
      const target = under ?? document.querySelector<HTMLElement>('main');
      if (target && !target.hasAttribute('tabindex')) target.tabIndex = -1;
      target?.focus();
    };
  }, [open]);

  if (!open) return null;

  const isFull = size === 'full';

  return (
    <div
      className={`fixed z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm ${
        isFull
          ? // Full-window panels are genuine dialogs, not focusable background views.
            'inset-0 p-0'
          : 'inset-0 p-3 sm:p-4'
      }`}
      ref={dialogRef}
      data-resonance-dialog
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (!isFull && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex w-full flex-col overflow-hidden border-2 bg-(--paper) text-(--ink) shadow-2xl ${
          isFull ? 'h-full max-h-none rounded-none border-x-0 border-b-0' : `max-h-[94vh] rounded-xl ${WIDTH[size]}`
        }`}
        style={{ borderColor: `color-mix(in srgb, ${accent} 40%, transparent)` }}
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-(--line) bg-(--rail) px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span className="shrink-0" style={{ color: accent }}>
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2
                id={titleId}
                className="truncate text-sm font-bold uppercase tracking-wide"
                style={{ color: accent }}
              >
                {title}
              </h2>
              {subtitle && (
                <p className="truncate font-mono text-[11px] text-(--text-2)">{subtitle}</p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            <button
              onClick={onClose}
              aria-label="Fermer"
              className="rounded border border-white/10 bg-white/5 p-1.5 text-(--text-2) transition hover:text-(--ink)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>
        <div className={bodyClassName ? `flex-1 ${bodyClassName}` : 'flex-1 overflow-y-auto p-4'}>
          {children}
        </div>
      </div>
    </div>
  );
};
