import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SimilarSoundsPanel, type VerifyIndexedSource } from './SimilarSoundsPanel';
import { Orbit, ZoomIn, ZoomOut, RotateCcw, Play, Search } from 'lucide-react';
import type { SampleItem, SampleType } from '../types/sample';
import {
  coordinates,
  HOME,
  lod,
  measured,
  project,
  type Camera,
  type Vec3,
} from '../services/timbreSpace';

interface TimbreMapProps {
  samples: SampleItem[];
  selectedSampleId: string | null;
  onSelectSample: (sample: SampleItem) => void;
  onPlaySample: (sample: SampleItem) => void;
  onAnalyzeSample: (sample: SampleItem) => Promise<void>;
  onBackToLibrary: () => void;
  onVerifyIndexedSource: VerifyIndexedSource;
}
const TYPE_COLORS: Record<SampleType, string> = {
  kick: '#155A96',
  '808': '#694B8B',
  snare: '#155A96',
  hihat: '#155A96',
  clap: '#155A96',
  cymbal: '#155A96',
  percussion: '#155A96',
  bass: '#694B8B',
  lead: '#3D6D45',
  pad: '#3D6D45',
  vocal: '#A14F51',
  fx: '#8A611E',
  loop: '#496777',
  'multi-sound': '#155A96',
  other: '#5D625C',
};

type ScreenPoint = ReturnType<typeof project> & { sample: SampleItem; radius: number };
const corner = (x: number, y: number, z: number): Vec3 => [x, y, z];
const AXES = [
  { to: corner(1, -1, -1), color: '#155A96', label: 'X · Passages à zéro' },
  { to: corner(-1, 1, -1), color: '#3D6D45', label: 'Y · Facteur de crête' },
  { to: corner(-1, -1, 1), color: '#8A611E', label: 'Z · Durée' },
];
const TYPES = Object.keys(TYPE_COLORS) as SampleType[];
export const TimbreMap: React.FC<TimbreMapProps> = ({
  samples,
  selectedSampleId,
  onSelectSample,
  onPlaySample,
  onAnalyzeSample,
  onBackToLibrary,
  onVerifyIndexedSource,
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<ScreenPoint[]>([]);
  const drag = useRef<{ x: number; y: number; total: number; pan: boolean } | null>(null);
  const [similarOpen, setSimilarOpen] = useState(false);
  const [neighborPaths, setNeighborPaths] = useState<string[]>([]);
  const candidatePaths = useMemo(() => new Set(neighborPaths), [neighborPaths]);
  const [camera, setCamera] = useState<Camera>(HOME);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [filter, setFilter] = useState<SampleType | 'all'>('all');
  const [query, setQuery] = useState('');
  const [hover, setHover] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [moveMode, setMoveMode] = useState<'orbit' | 'pan'>('orbit');
  const matches = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return samples.filter(
      (s) =>
        (filter === 'all' || s.type === filter) && (!q || s.name.toLocaleLowerCase().includes(q))
    );
  }, [samples, filter, query]);
  const measuredItems = useMemo(() => matches.filter(measured), [matches]);
  const displayed = useMemo(
    () => lod(measuredItems, selectedSampleId),
    [measuredItems, selectedSampleId]
  );
  const selected = useMemo(
    () => matches.find((s) => s.id === selectedSampleId),
    [matches, selectedSampleId]
  );
  const firstUnmeasured = useMemo(() => matches.find((s) => !measured(s)), [matches]);
  const hovered = displayed.find((s) => s.id === hover);
  const info = selected;
  const analysisTarget = selected && !measured(selected) ? selected : firstUnmeasured;
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const resize = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setCamera((c) => ({
        ...c,
        zoom: Math.min(5, Math.max(0.35, c.zoom * Math.exp(-e.deltaY * 0.001))),
      }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  useEffect(() => {
    const el = canvas.current,
      ctx = el?.getContext('2d');
    const { width: w, height: h } = size;
    if (!el || !ctx || !w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = w * dpr;
    el.height = h * dpr;
    ctx.scale(dpr, dpr);
    const p = (v: Vec3) => project(v, camera, w, h);
    const line = (a: Vec3, b: Vec3, color: string, thick = 1) => {
      const u = p(a),
        v = p(b);
      ctx.beginPath();
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(v.x, v.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = thick;
      ctx.stroke();
    };
    ctx.fillStyle = '#FCFAF4';
    ctx.fillRect(0, 0, w, h);
    // Reference planes: real cube, rotated together with points.
    for (let i = 0; i <= 4; i++) {
      const t = -1 + i / 2;
      line(corner(t, -1, -1), corner(t, -1, 1), '#DCD9D0');
      line(corner(-1, -1, t), corner(1, -1, t), '#DCD9D0');
      line(corner(-1, t, -1), corner(1, t, -1), '#E8E4DA');
      line(corner(t, -1, -1), corner(t, 1, -1), '#E8E4DA');
    }
    for (const x of [-1, 1])
      for (const y of [-1, 1]) line(corner(x, y, -1), corner(x, y, 1), '#BDBBB2');
    for (const z of [-1, 1])
      for (const y of [-1, 1]) line(corner(-1, y, z), corner(1, y, z), '#BDBBB2');
    for (const x of [-1, 1])
      for (const z of [-1, 1]) line(corner(x, -1, z), corner(x, 1, z), '#BDBBB2');
    for (const axis of AXES) {
      line(corner(-1, -1, -1), axis.to, axis.color, 2);
      const end = p(axis.to);
      ctx.font = 'bold 11px IBM Plex Mono, monospace';
      ctx.fillStyle = axis.color;
      ctx.fillText(
        axis.label,
        Math.max(6, Math.min(w - 145, end.x + 5)),
        Math.max(14, Math.min(h - 6, end.y - 6))
      );
      const axisIndex = AXES.indexOf(axis);
      for (const [index, t] of [0, 0.5, 1].entries()) {
        const pos: [number, number, number] = [-1, -1, -1];
        pos[axisIndex] = 2 * t - 1;
        const tick = p(pos);
        const label =
          axisIndex === 0
            ? String(t)
            : t === 1
              ? '∞'
              : axisIndex === 1
                ? String((12 * t) / (1 - t)) + ' dB'
                : String(t / (1 - t)) + ' s';
        if (index === 0 && axisIndex !== 0) continue;
        ctx.font = '10px IBM Plex Mono, monospace';
        ctx.fillText(label, tick.x + 5, tick.y + 12);
      }
    }
    screen.current = displayed
      .map((sample) => {
        const v = p(coordinates(sample));
        return {
          ...v,
          sample,
          radius: sample.id === selectedSampleId ? 6 : displayed.length > 2000 ? 2.5 : 4,
        };
      })
      .sort((a, b) => a.depth - b.depth);
    for (const point of screen.current) {
      const active = point.sample.id === selectedSampleId || point.sample.id === hover;
      ctx.beginPath();
      ctx.arc(point.x, point.y, point.radius, 0, Math.PI * 2);
      ctx.globalAlpha = active ? 1 : 0.6 + (point.depth + 1.8) * 0.1;
      ctx.fillStyle = TYPE_COLORS[point.sample.type] ?? '#5D625C';
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Candidate neighbors are annotations, never substitute physical coordinates.
    ctx.setLineDash([2, 2]);
    for (const point of screen.current) {
      if (!point.sample.diskPath || !candidatePaths.has(point.sample.diskPath)) continue;
      ctx.beginPath();
      ctx.arc(point.x, point.y, point.radius + 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#694B8B';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Draw selected/hover ring last, even if occluded by nearby points.
    for (const point of screen.current.filter(
      (p) => p.sample.id === selectedSampleId || p.sample.id === hover
    )) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, point.radius + 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#005CAA';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [camera, size, displayed, selectedSampleId, hover, candidatePaths]);
  const hit = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let closest: ScreenPoint | undefined,
      distance = Infinity;
    for (const p of screen.current) {
      const d = Math.hypot(p.x - (e.clientX - rect.left), p.y - (e.clientY - rect.top));
      if (d <= p.radius + 6 && d <= distance) {
        closest = p;
        distance = d;
      }
    }
    return closest?.sample;
  };
  const zoom = (factor: number) =>
    setCamera((c) => ({ ...c, zoom: Math.min(5, Math.max(0.35, c.zoom * factor)) }));
  const changeFilter = (type: SampleType | 'all') => {
    setFilter(type);
    setHover(null);
  };
  const choose = (sample: SampleItem) => {
    onSelectSample(sample);
    setHover(null);
  };
  const analyze = async () => {
    if (!analysisTarget || busy) return;
    setBusy(true);
    setMessage('');
    try {
      await onAnalyzeSample(analysisTarget);
      setMessage('Mesure calculée pour cette session.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Analyse impossible.');
    } finally {
      setBusy(false);
    }
  };
  const button =
    'px-2 py-1 border border-(--control) rounded hover:bg-(--hover) disabled:opacity-40';
  return (
    <section
      id="timbre-map-container"
      className="flex flex-col h-full min-h-0 bg-(--panel) border border-(--line) overflow-hidden"
    >
      <header className="p-3 border-b border-(--line) bg-(--rail) space-y-2">
        <div className="flex items-center flex-wrap gap-2">
          <Orbit size={18} />
          <h2 className="font-bold">Carte timbrale 3D</h2>
          <span className="text-xs font-mono text-(--text-2)" role="status">
            {measuredItems.length} mesurés · {matches.length - measuredItems.length} non représentés
            · {displayed.length} affichés
          </span>
        </div>
        <div className="flex gap-2 flex-wrap text-xs">
          <label className="flex gap-1 items-center">
            <Search size={14} />
            <input
              aria-label="Rechercher un sample"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHover(null);
              }}
              placeholder="Rechercher…"
              className="border border-(--line) bg-(--panel) rounded px-2 py-1 w-36"
            />
          </label>
          <select
            aria-label="Famille"
            value={filter}
            onChange={(e) => changeFilter(e.target.value as SampleType | 'all')}
            className="border border-(--line) bg-(--panel) rounded px-2"
          >
            <option value="all">Toutes les familles</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <button
            className={button}
            aria-expanded={similarOpen}
            onClick={() => {
              setSimilarOpen((v) => !v);
              setNeighborPaths([]);
            }}
          >
            Sons similaires
          </button>
          <button className={button} onClick={onBackToLibrary}>
            Retour à la liste
          </button>
        </div>
        {displayed.length < measuredItems.length && (
          <p className="text-xs text-(--text-2)">
            Affichage limité à {displayed.length} points répartis dans les résultats. Filtrez ou
            recherchez pour isoler un son ; aucune donnée supprimée.
          </p>
        )}
      </header>
      <div className="relative flex-1 min-h-48 overflow-hidden bg-[#FCFAF4]">
        <canvas
          id="timbre-galaxy-canvas"
          ref={canvas}
          tabIndex={0}
          aria-label="Nuage 3D. Flèches pour tourner, Maj flèches pour déplacer, plus et moins pour zoomer, Entrée pour sélectionner le point suivant, Espace pour écouter."
          className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.focus();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {
              x: e.clientX,
              y: e.clientY,
              total: 0,
              pan: e.shiftKey || moveMode === 'pan',
            };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) {
              const dx = e.clientX - d.x,
                dy = e.clientY - d.y;
              d.x = e.clientX;
              d.y = e.clientY;
              d.total += Math.hypot(dx, dy);
              if (d.total > 4)
                setCamera((c) =>
                  d.pan
                    ? { ...c, x: c.x + dx, y: c.y + dy }
                    : {
                        ...c,
                        yaw: c.yaw + dx * 0.008,
                        pitch: Math.max(-1.5, Math.min(1.5, c.pitch + dy * 0.008)),
                      }
                );
            } else setHover(hit(e)?.id ?? null);
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d && d.total <= 4) {
              const s = hit(e);
              if (s) choose(s);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerLeave={() => setHover(null)}
          onKeyDown={(e) => {
            if (e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (selected) onPlaySample(selected);
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              if (displayed.length)
                choose(
                  displayed[
                    (displayed.findIndex((s) => s.id === selectedSampleId) + 1) % displayed.length
                  ]
                );
            }
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
              e.preventDefault();
              e.stopPropagation();
              const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0,
                dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
              setCamera((c) =>
                e.shiftKey
                  ? { ...c, x: c.x + dx * 20, y: c.y + dy * 20 }
                  : {
                      ...c,
                      yaw: c.yaw + dx * 0.1,
                      pitch: Math.max(-1.5, Math.min(1.5, c.pitch + dy * 0.1)),
                    }
              );
            }
            if (e.key === '+' || e.key === '-') {
              e.preventDefault();
              zoom(e.key === '+' ? 1.2 : 1 / 1.2);
            }
          }}
        />
        {hovered && (
          <div
            role="tooltip"
            className="absolute top-2 left-2 max-w-[85%] pointer-events-none bg-(--panel) border border-(--line) shadow-sm p-2 text-xs"
          >
            <b>{hovered.name}</b> · {hovered.type}
            <br />
            ZCR {hovered.zeroCrossingRate.toFixed(3)} · {hovered.dynamicRangeDb.toFixed(1)} dB ·{' '}
            {hovered.duration.toFixed(2)} s
          </div>
        )}
        {!displayed.length && (
          <div className="absolute inset-x-4 top-1/4 p-4 bg-(--panel) rounded border border-(--line) text-center text-sm pointer-events-none">
            Aucun point mesuré dans cette vue.
            <br />
            Analysez un sample de la bibliothèque, ou modifiez le filtre.
          </div>
        )}
        <div className="absolute bottom-2 right-2 flex flex-wrap gap-1 bg-(--panel) border border-(--line) rounded p-1 text-xs">
          <button
            className={button}
            aria-pressed={moveMode === 'orbit'}
            onClick={() => setMoveMode('orbit')}
          >
            Orbite
          </button>
          <button
            className={button}
            aria-pressed={moveMode === 'pan'}
            onClick={() => setMoveMode('pan')}
          >
            Déplacer
          </button>
          <button className={button} aria-label="Zoom arrière" onClick={() => zoom(1 / 1.2)}>
            <ZoomOut size={15} />
          </button>
          <button className={button} aria-label="Zoom avant" onClick={() => zoom(1.2)}>
            <ZoomIn size={15} />
          </button>
          <button className={button} aria-label="Recentrer" onClick={() => setCamera({ ...HOME })}>
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
      {similarOpen && (
        <SimilarSoundsPanel
          samples={matches}
          selectedSampleId={selectedSampleId}
          onVerify={onVerifyIndexedSource}
          onNeighborPaths={setNeighborPaths}
          onClose={() => setSimilarOpen(false)}
        />
      )}
      <footer className="p-3 space-y-2 text-xs border-t border-(--line)">
        <div className="grid gap-1 sm:grid-cols-3 text-(--text-2)">
          <span>
            <b className="text-[#155A96]">X</b> Passages à zéro / échantillon (rugosité indicative)
          </span>
          <span>
            <b className="text-[#3D6D45]">Y</b> Pic − RMS (dB, échelle comprimée)
          </span>
          <span>
            <b className="text-[#8A611E]">Z</b> Durée (s, échelle comprimée)
          </span>
        </div>
        <div className="flex items-center flex-wrap gap-2">
          <select
            aria-label="Sélectionner un point"
            value={displayed.some((s) => s.id === selectedSampleId) ? (selectedSampleId ?? '') : ''}
            onChange={(e) => {
              const s = displayed.find((s) => s.id === e.target.value);
              if (s) choose(s);
            }}
            className="max-w-52 bg-(--panel) border border-(--line) p-1"
          >
            <option value="">Choisir un point…</option>
            {displayed.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            className={button}
            disabled={!selected}
            onClick={() => selected && onPlaySample(selected)}
          >
            <Play className="inline" size={12} /> Écouter
          </button>
          {analysisTarget && (
            <button className={button} disabled={busy} onClick={() => void analyze()}>
              {busy ? 'Mesure…' : `Analyser : ${analysisTarget.name}`}
            </button>
          )}
        </div>
        <div className="truncate" aria-live="polite">
          {info ? (
            <>
              <span style={{ color: TYPE_COLORS[info.type] }}>●</span> <b>{info.name}</b> ·{' '}
              {info.type} ·{' '}
              {measured(info)
                ? `ZCR ${info.zeroCrossingRate.toFixed(3)} · ${info.dynamicRangeDb.toFixed(1)} dB · ${info.duration.toFixed(2)} s`
                : 'Non mesuré'}
            </>
          ) : (
            'Glissez pour tourner · Maj + glisser pour déplacer · molette pour zoomer. Clic ou Entrée pour sélectionner.'
          )}
        </div>
        {message && <p role="status">{message}</p>}
        <p className="text-(--text-2)">
          Descripteurs acoustiques, pas une classification ou une distance perceptuelle. Aucun point
          inventé.
        </p>
      </footer>
    </section>
  );
};
