import React from 'react';
import type { ParamSpec, ParamValue, ParamValues, RackModuleDef } from './types';

interface RackModulePanelProps {
  def: RackModuleDef;
  params: ParamValues;
  enabled: boolean;
  onParam: (key: string, value: ParamValue) => void;
  onToggle: () => void;
  onRemove: () => void;
  onMove: (direction: -1 | 1) => void;
}

interface ParamRowProps {
  spec: ParamSpec;
  value: ParamValue;
  onChange: (value: ParamValue) => void;
}

const ParamRow: React.FC<ParamRowProps> = ({ spec, value, onChange }) => {
  if (spec.type === 'bool') {
    return (
      <label className="flex items-center gap-2 text-[11px] text-(--text-2)">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{spec.label}</span>
      </label>
    );
  }

  if (spec.type === 'enum') {
    return (
      <label className="flex items-center gap-2 text-[11px] text-(--text-2)">
        <span className="w-16">{spec.label}</span>
        <select
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          className="flex-1 bg-(--panel) border border-(--control) rounded px-1 py-1 text-[11px]"
        >
          {spec.options?.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const num = typeof value === 'number' ? value : Number(value);
  return (
    <label className="flex items-center gap-1.5 text-[10px] leading-tight text-(--text-2)">
      <span className="w-14 truncate">{spec.label}</span>
      <input
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step ?? (spec.type === 'int' ? 1 : 'any')}
        value={num}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-3 flex-1"
      />
      <span className="w-12 text-right tabular-nums">
        {spec.type === 'int' ? num : num.toFixed(2)}
        {spec.unit ? ` ${spec.unit}` : ''}
      </span>
    </label>
  );
};

/**
 * Renders one rack module's controls straight from its ParamSpec[]. Modules
 * only need a custom component when a slider grid isn't enough.
 */
export const RackModulePanel: React.FC<RackModulePanelProps> = ({
  def,
  params,
  enabled,
  onParam,
  onToggle,
  onRemove,
  onMove,
}) => {
  return (
    <section
      className={`rounded border p-1.5 ${
        enabled ? 'border-(--focus)/50 bg-(--sel)/5' : 'border-(--line) bg-(--paper)'
      }`}
    >
      <header className="mb-1 flex items-center justify-between gap-1.5">
        <label className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold">
          <input type="checkbox" checked={enabled} onChange={onToggle} className="h-3 w-3" />
          <span className="truncate">{def.label}</span>
          <span className="text-[10px] font-normal text-(--focus)">{def.family}</span>
        </label>
        <div className="flex items-center gap-0.5 text-[10px]">
          <button onClick={() => onMove(-1)} className="rounded border border-(--control) px-1 leading-none" title="Monter">
            ↑
          </button>
          <button onClick={() => onMove(1)} className="rounded border border-(--control) px-1 leading-none" title="Descendre">
            ↓
          </button>
          <button
            onClick={onRemove}
            className="rounded border border-(--error) px-1 leading-none text-(--error)"
            title="Retirer"
          >
            ✕
          </button>
        </div>
      </header>
      <div className="space-y-0.5">
        {def.params.map((spec) => (
          <ParamRow
            key={spec.key}
            spec={spec}
            value={params[spec.key] ?? spec.default}
            onChange={(v) => onParam(spec.key, v)}
          />
        ))}
      </div>
    </section>
  );
};
