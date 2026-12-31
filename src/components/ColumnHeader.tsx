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
}) => (
  <div
    style={{ width: `${width}px`, minWidth: `${width}px` }}
    className={`relative px-2 py-2 flex items-center gap-1 flex-shrink-0 ${
      alignEnd ? 'justify-end pr-2' : 'border-r border-[#1E1E28]'
    }${onSort ? ' cursor-pointer hover:text-[#00F0FF]' : ''}`}
    onClick={onSort}
  >
    <span className="truncate">{label}</span>
    {onSort && <ArrowUpDown className="w-2.5 h-2.5 flex-shrink-0" />}
    <div
      onMouseDown={(e) => onResizeStart(e, colKey)}
      onDoubleClick={() => onReset(colKey)}
      className={`absolute right-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[#00F0FF] transition-colors z-10 ${
        activeResizing === colKey ? 'bg-[#00F0FF]' : ''
      }`}
      title="Double-clic pour réinitialiser"
    />
  </div>
);
