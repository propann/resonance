import React from 'react';

/**
 * One drag handle between two panels. The drag itself lives in
 * useResizablePanels (mouse tracking, clamping, persistence); this is only
 * the honest pixels, shared by the three splitters of the main layout.
 */
export const Splitter: React.FC<{
  orientation: 'vertical' | 'horizontal';
  onResizeStart: () => void;
  isResizing: boolean;
  title: string;
}> = ({ orientation, onResizeStart, isResizing, title }) => {
  const vertical = orientation === 'vertical';
  return (
    <div
      onMouseDown={onResizeStart}
      title={title}
      className={`${
        vertical
          ? 'w-2 hover:w-2.5 cursor-col-resize'
          : 'h-2 hover:h-2.5 cursor-row-resize rounded'
      } bg-[#141420] hover:bg-[#00F0FF] flex-shrink-0 transition-colors z-10 flex items-center justify-center group select-none ${
        isResizing ? 'bg-[#00F0FF] shadow-[0_0_10px_rgba(0,240,255,0.5)]' : ''
      }`}
    >
      <div
        className={
          vertical
            ? 'w-0.5 h-6 bg-[#33334A] group-hover:bg-black rounded-full'
            : 'h-0.5 w-8 bg-[#33334A] group-hover:bg-black rounded-full'
        }
      />
    </div>
  );
};
