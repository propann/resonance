/**
 * One header cell of the sample table: the label, an optional sort, and the
 * spreadsheet-like resize grip. The eight columns used to be eight copies
 * of this block that only differed by which key they passed around.
 */
import React from 'react';
import { ArrowUpDown } from 'lucide-react';
import type { ColumnWidths } from './sampleTableColumns';

interface ColumnHeaderProps {
  label: string;
  colKey: keyof ColumnWidths;
  width: number;
  /** Pass onSort to make the header clickable and show the sort arrow. */
  onSort?: () => void;
  onResizeStart: (e: React.MouseEvent, colKey: keyof ColumnWidths) => void;
  onReset: (colKey: keyof ColumnWidths) => void;
  activeResizing: keyof ColumnWidths | null;
  /** The last column hugs its content to the right and wears no border. */
  alignEnd?: boolean;
}

export const ColumnHeader: React.FC<ColumnHeaderProps> = ({
  label,
  colKey,
  width,
  onSort,
  onResizeStart,
  onReset,
  activeResizing,
  alignEnd,
}) => width <= 0 ? null : (
  <div
    style={{ width: `${width}px`, minWidth: `${width}px` }}
    className={`relative px-2 py-2 flex items-center gap-1 flex-shrink-0 ${
      alignEnd ? 'justify-end pr-2' : 'border-r border-(--line)'
    }`}
  >
    {onSort ? (
      <button
        type="button"
        onClick={onSort}
        className="flex min-w-0 flex-1 items-center gap-1 pr-1 text-left hover:text-(--focus) focus-visible:outline-(--focus)"
        aria-label={`Trier par ${label}`}
      >
        <span className="truncate">{label}</span>
        <ArrowUpDown aria-hidden="true" className="w-2.5 h-2.5 flex-shrink-0" />
      </button>
    ) : <span className="truncate">{label}</span>}
    <button
      type="button"
      onMouseDown={(e) => onResizeStart(e, colKey)}
      onDoubleClick={() => onReset(colKey)}
      onClick={(e) => {
        // Activation clavier ou technologie d'assistance. Un clic simple de
        // souris reste une poignée de dimensionnement, pas un reset.
        if (e.detail === 0) onReset(colKey);
      }}
      aria-label={`Réinitialiser la largeur de ${label}`}
      className={`absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-(--focus) transition-colors z-10 ${
        activeResizing === colKey ? 'bg-(--focus)' : ''
      }`}
      title="Glisser pour redimensionner, double-clic ou Entrée pour réinitialiser"
    />
  </div>
);
