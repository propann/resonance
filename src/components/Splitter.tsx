import React from 'react';
import type { ResizablePanel } from '../hooks/useResizablePanels';

const STEP_PX = 16;

/**
 * One drag handle between two panels, usable with the mouse or the arrow
 * keys. Sizes, limits and persistence live in useResizablePanels.
 */
export const Splitter: React.FC<{
  orientation: 'vertical' | 'horizontal';
  panel: ResizablePanel;
  title: string;
}> = ({ orientation, panel, title }) => {
  const vertical = orientation === 'vertical';
  const onKeyDown = (e: React.KeyboardEvent) => {
    const direction = e.key === (vertical ? 'ArrowRight' : 'ArrowDown') ? 1 : e.key === (vertical ? 'ArrowLeft' : 'ArrowUp') ? -1 : 0;
    if (!direction) return;
    e.preventDefault();
    e.stopPropagation();
    panel.move(direction * STEP_PX);
  };
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={title}
      aria-valuenow={panel.size}
      aria-valuemin={panel.min}
      aria-valuemax={panel.max}
      onMouseDown={panel.start}
      onKeyDown={onKeyDown}
      title={title}
      className={`${
        vertical
          ? 'w-2 hover:w-2.5 cursor-col-resize'
          : 'h-2 hover:h-2.5 cursor-row-resize rounded'
      } bg-(--panel) hover:bg-(--focus) focus-visible:bg-(--focus) flex-shrink-0 transition-colors z-10 flex items-center justify-center group select-none ${
        panel.isResizing ? 'bg-(--focus)' : ''
      }`}
    >
      <div
        className={
          vertical
            ? 'w-0.5 h-6 bg-(--hover) group-hover:bg-black rounded-full'
            : 'h-0.5 w-8 bg-(--hover) group-hover:bg-black rounded-full'
        }
      />
    </div>
  );
};
