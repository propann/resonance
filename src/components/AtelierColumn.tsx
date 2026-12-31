/**
 * The workshop column: everything that makes or changes sound, laid out the
 * way the library is.
 *
 * Windows used to cover the waveform whenever you wanted to touch a sound — an
 * effects rack, a synth rack, an "extensions" rack — and several buttons led to
 * the same one. This column replaced them, and it now reads like the folder
 * tree facing it: instead of ONE_SHOTS and LOOPS, its folders are MOTEURS,
 * EFFETS, ARPÉGIATEUR and SÉQUENCEUR, each opening onto what it holds.
 *
 * Slicing and the OP-1 kit are tools over a sample rather than instruments, so
 * they live in the application menu.
 *
 * The rack it drives is the live one, mounted for as long as the app runs, so
 * a knob moved here is heard on the next block without leaving the sample you
 * are looking at.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Play,
  Square,
  Repeat,
  Save,
  RotateCcw,
  Trash2,
  Keyboard,
  Piano,
  Eraser,
} from 'lucide-react';
import { SampleItem } from '../types/sample';
import { listModuleDefs } from '../rack/registry';
import { RackModulePanel } from '../rack/RackModulePanel';
import { RACK_TEMPLATES } from '../rack/templates';
import { useLiveRack } from '../rack/useLiveRack';
import { useRackStore } from '../stores/rackStore';
import { useAudition } from '../stores/transportStore';
import { toast } from '../stores/toastStore';
import {
  cleanPatchName,
} from '../services/rackPatches';
import { usePatchStore } from '../stores/patchStore';
import { makeRackSample, SYNTH_SAMPLE_BASE } from '../services/rackSamples';
import { useUiStore } from '../stores/uiStore';
import { usePlayableEngine } from '../hooks/usePlayableEngine';
import { testAllModules, type ModuleTestResult } from '../rack/selfTest';
import { useNoteDrivers } from '../hooks/useNoteDrivers';
import { STEP_COUNT, type ArpMode } from '../services/noteDrivers';

type CategoryId = 'engines' | 'effects' | 'arp' | 'seq';

interface Category {
  id: CategoryId;
  label: string;
  color: string;
}

/**
 * The column's folders, in the order the library's are: what makes sound
 * first, what changes it next, then what drives it.
 */
const CATEGORIES: Category[] = [
  { id: 'engines', label: 'MOTEURS', color: 'var(--bas)' },
  { id: 'effects', label: 'EFFETS', color: 'var(--focus)' },
  { id: 'arp', label: 'ARPÉGIATEUR', color: 'var(--warning)' },
  { id: 'seq', label: 'SÉQUENCEUR', color: 'var(--hw)' },
];

const OPEN_KEY = 'resonance-atelier-tree-v3';

/** A folder row, drawn like the library tree's. */
const FolderRow: React.FC<{
  label: string;
  color: string;
  open: boolean;
  count?: number;
  onToggle: () => void;
  children?: React.ReactNode;
}> = ({ label, color, open, count, onToggle, children }) => (
  <div
    className={`group flex items-center justify-between border px-2 py-1.5 transition pixel-btn ${
      open
        ? 'border-(--warning) bg-(--panel) font-bold text-(--ink)'
        : 'border-(--line) bg-(--panel) text-(--ink) hover:border-(--line)'
    }`}
  >
    <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
      {open ? (
        <ChevronDown className="h-3 w-3 shrink-0 text-(--warning)" />
      ) : (
        <ChevronRight className="h-3 w-3 shrink-0 text-(--text-2)" />
      )}
      <span style={{ color }} className="text-xs">
        📁
      </span>
      <span className="truncate font-pixel text-[10px] tracking-tight">{label}</span>
    </button>
    <div className="flex shrink-0 items-center gap-1.5">
      {children}
      {count !== undefined && (
        <span
          className="border px-1.5 py-0.2 font-pixel text-[10px]"
          style={{ color, borderColor: `${color}44`, backgroundColor: `${color}15` }}
        >
          {count}
        </span>
      )}
    </div>
  </div>
);

/** A leaf inside a folder: one module you can add to the chain. */
const LeafRow: React.FC<{ label: string; title?: string; onClick: () => void }> = ({
  label,
  title,
  onClick,
}) => (
  <button
    onClick={onClick}
    title={title}
    className="flex w-full items-center gap-1.5 border border-(--line) bg-(--paper) px-2 py-0.5 text-left text-(--text-2) transition hover:border-(--line) hover:text-(--focus) pixel-btn"
  >
    <span className="text-[10px] text-(--text-2)">•</span>
    <span className="truncate text-[10px]">{label}</span>
  </button>
);

interface AtelierColumnProps {
  sample: SampleItem | null;
  onSaveAsNewSample: (sample: SampleItem) => void;
  /** Empty the edit window, to build an engine sound on a clean wave. */
  onClearSample: () => void;
}

export const AtelierColumn: React.FC<AtelierColumnProps> = ({
  sample,
  onSaveAsNewSample,
  onClearSample,
}) => {
  const rack = useRackStore((s) => s.rack);
  const openEngines = useUiStore((s) => s.openModal);
  const addModule = useRackStore((s) => s.addModule);
  const removeModule = useRackStore((s) => s.removeModule);
  const toggleModule = useRackStore((s) => s.toggleModule);
  const moveModule = useRackStore((s) => s.moveModule);
  const setParams = useRackStore((s) => s.setParams);
  const applyTemplate = useRackStore((s) => s.applyTemplate);
  const resetRack = useRackStore((s) => s.reset);

  const [open, setOpen] = useState<Record<CategoryId, boolean>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OPEN_KEY) || 'null');
      if (saved && typeof saved === 'object') return saved as Record<CategoryId, boolean>;
    } catch {
      /* first run */
    }
    return { engines: true, effects: false, arp: false, seq: false };
  });
  useEffect(() => {
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(open));
    } catch {
      /* private mode: the column just forgets which folders were open */
    }
  }, [open]);
  const toggle = useCallback(
    (id: CategoryId) => setOpen((prev) => ({ ...prev, [id]: !prev[id] })),
    []
  );

  // The chain lives as long as the column does, which is as long as the app.
  const live = useLiveRack(sample?.audioBuffer, true);
  const [isRendering, setIsRendering] = useState(false);

  // The engines are playable while their folder is open. Closed, they release
  // the keyboard, so typing a sample name stays typing.
  const player = usePlayableEngine(open.engines, live);

  // What plays the engines when your hands are elsewhere.
  const drivers = useNoteDrivers(player.heldNotes, (player.octave + 1) * 12, {
    noteOn: live.noteOn,
    noteOff: live.noteOff,
  });

  const [selfTest, setSelfTest] = useState<ModuleTestResult[] | null>(null);
  const [testProgress, setTestProgress] = useState<string | null>(null);

  // The space bar drives the rack; with nothing to play it falls back to the
  // library selection.
  useAudition('Rack (atelier)', live.toggle, !live.isSilent);

  const palette = useMemo(() => listModuleDefs(), []);
  const effectDefs = useMemo(() => palette.filter((d) => d.kind !== 'source'), [palette]);
  const sourceDefs = useMemo(() => palette.filter((d) => d.kind === 'source'), [palette]);
  const effectFamilies = useMemo(
    () => [...new Set(effectDefs.map((d) => d.family))],
    [effectDefs]
  );

  // Patches: the same list the PATCHS menu and the patch window show. Saving,
  // loading or deleting from any of the three reaches the other two.
  const patches = usePatchStore((s) => s.patches);
  const refreshPatches = usePatchStore((s) => s.refresh);
  const saveCurrentPatch = usePatchStore((s) => s.saveCurrent);
  const applyRackPatch = usePatchStore((s) => s.apply);
  const removeRackPatch = usePatchStore((s) => s.remove);
  const [patchName, setPatchName] = useState('');
  useEffect(() => {
    if (open.effects) void refreshPatches();
  }, [open.effects, refreshPatches]);

  const handleSavePatch = async () => {
    const name = cleanPatchName(patchName);
    if (!name) {
      toast.info('Donne un nom au patch avant de l’enregistrer.');
      return;
    }
    setPatchName('');
    await saveCurrentPatch(name);
  };

  /** Render every effect over a reference signal and report what it changes. */
  const handleSelfTest = async () => {
    setSelfTest(null);
    setTestProgress('…');
    try {
      const results = await testAllModules((done, total, label) =>
        setTestProgress(`${done}/${total} ${label}`)
      );
      setSelfTest(results);
      const broken = results.filter((r) => !r.ok);
      if (broken.length === 0) toast.success(`${results.length} effets testés : tous répondent.`);
      else toast.error(`${broken.length} effet(s) à revoir sur ${results.length}.`);
    } catch (error) {
      console.error('Test des effets impossible', error);
      toast.error('Le banc de test des effets a échoué.');
    } finally {
      setTestProgress(null);
    }
  };

  const handleSaveAsNew = async () => {
    setIsRendering(true);
    try {
      const rendered = await live.render();
      if (!rendered) {
        toast.info('Rien à rendre : choisis un sample ou ajoute un moteur.');
        return;
      }
      const baseName = sample ? sample.name.replace(/\.[^/.]+$/, '') : 'Moteur';
      onSaveAsNewSample(
        makeRackSample(sample ?? SYNTH_SAMPLE_BASE, `rack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, `${baseName}_RACK`, rendered, {
          // A rendered chain keeps the name of the file it came from.
          originalFileName: sample?.originalFileName || `${baseName}.wav`,
          format: 'wav',
        })
      );
      toast.success('Rendu ajouté à la bibliothèque.');
    } catch (error) {
      console.error('Rendu du rack impossible', error);
      toast.error('Le rendu du rack a échoué.');
    } finally {
      setIsRendering(false);
    }
  };

  const enabledCount = rack.modules.filter((m) => m.enabled).length;
  const colorOf = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)!.color;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden border-l-2 border-(--line) bg-(--paper)">
      <div className="flex items-center justify-between border-b-2 border-(--line) bg-(--panel) px-2 py-1.5">
        <span className="font-pixel text-[10px] tracking-wider text-(--focus)">ATELIER</span>
        <span className="flex items-center gap-1">
          <span className="font-pixel text-[10px] text-(--text-2)">
            {sample ? sample.name.slice(0, 14) : 'onde vide'}
          </span>
          <button
            onClick={onClearSample}
            disabled={!sample}
            title="Vider l'onde pour y poser un son de moteur"
            className="border border-(--line) px-1 py-0.5 text-(--text-2) transition hover:border-(--error) hover:text-(--error) disabled:opacity-25"
          >
            <Eraser className="h-2.5 w-2.5" />
          </button>
        </span>
      </div>

      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain p-1">
        {/* ---------------------------------------------------------- MOTEURS */}
        <FolderRow
          label="MOTEURS"
          color={colorOf('engines')}
          open={open.engines}
          count={sourceDefs.length}
          onToggle={() => toggle('engines')}
        >
          {/* One button, no keyboard drawn: the column has no room for one. */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              player.setInput(player.input === 'pc' ? 'midi' : 'pc');
            }}
            title={
              player.input === 'pc'
                ? 'Joué au clavier du PC — cliquer pour passer au MIDI'
                : `Joué au MIDI — ${player.midiStatus}. Cliquer pour revenir au clavier du PC`
            }
            className={`flex items-center gap-1 border px-1.5 py-0.5 font-pixel text-[10px] transition ${
              player.input === 'pc'
                ? 'border-(--bas)/50 bg-(--bas)/20 text-(--bas)'
                : 'border-(--focus)/50 bg-(--sel)/20 text-(--focus)'
            }`}
          >
            {player.input === 'pc' ? (
              <Keyboard className="h-2.5 w-2.5" />
            ) : (
              <Piano className="h-2.5 w-2.5" />
            )}
            {player.input === 'pc' ? 'PC' : 'MIDI'}
          </button>
        </FolderRow>
        {open.engines && (
          <div className="ml-2 space-y-0.5 border-l border-(--line) pl-2">
            {sourceDefs.map((d) => (
              <LeafRow
                key={d.type}
                label={d.label}
                title={`Ajouter ${d.label} à la chaîne`}
                onClick={() => addModule(d.type)}
              />
            ))}

            {/*
              The native engines live on their own page now — one
              plugin-like panel each, with a playable keyboard. This button
              is the way in.
            */}
            <button
              onClick={() => openEngines('engines')}
              title="Page moteurs : un panneau par instrument natif, modèles, réglages et clavier"
              className="flex w-full items-center gap-1.5 border border-(--bas)/40 bg-(--panel) px-2 py-0.5 text-left text-(--bas) transition hover:border-(--bas)"
            >
              <span className="text-[10px]">→</span>
              <span className="truncate text-[10px] font-semibold">PAGE MOTEURS</span>
              <span className="ml-auto font-pixel text-[10px] text-(--text-2)">4</span>
            </button>
          </div>
        )}

        {/* ----------------------------------------------------------- EFFETS */}
        <FolderRow
          label="EFFETS"
          color={colorOf('effects')}
          open={open.effects}
          count={effectDefs.length}
          onToggle={() => toggle('effects')}
        />
        {open.effects && (
          <div className="ml-2 space-y-0.5 border-l border-(--line) pl-2">
            {effectFamilies.map((family) => (
              <div key={family}>
                <div className="px-1 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-(--text-2)">
                  {family}
                </div>
                <div className="space-y-0.5">
                  {effectDefs
                    .filter((d) => d.family === family)
                    .map((d) => (
                      <LeafRow
                        key={d.type}
                        label={d.label}
                        title={`Ajouter ${d.label} à la chaîne`}
                        onClick={() => addModule(d.type)}
                      />
                    ))}
                </div>
              </div>
            ))}
            <div className="px-1 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-(--text-2)">
              Chaînes toutes faites
            </div>
            {RACK_TEMPLATES.map((template) => (
              <LeafRow
                key={template.id}
                label={template.label}
                title={`${template.modules.length} modules`}
                onClick={() => applyTemplate(template.modules)}
              />
            ))}
            <button
              onClick={() => void handleSelfTest()}
              disabled={testProgress !== null}
              title="Rend un signal étalon à travers chaque effet et mesure ce qu'il change"
              className="mt-1 w-full border border-(--focus)/40 bg-(--sel)/10 px-2 py-0.5 font-mono text-[10px] text-(--focus) hover:bg-(--sel)/25 disabled:opacity-40"
            >
              {testProgress ??
                (selfTest
                  ? `Banc : ${selfTest.filter((r) => r.ok).length}/${selfTest.length} OK`
                  : 'Tester tous les effets')}
            </button>
            <div className="px-1 py-0.5 font-mono text-[10px] font-bold uppercase tracking-widest text-(--text-2)">
              Patches enregistrés{patches.length > 0 ? ` (${patches.length})` : ''}
            </div>
            <div className="flex gap-1 py-0.5">
              <input
                value={patchName}
                onChange={(e) => setPatchName(e.target.value)}
                placeholder="Nom du patch"
                className="min-w-0 flex-1 border border-(--line) bg-(--panel) px-1.5 py-0.5 text-[10px] text-(--ink) placeholder:text-(--text-2)"
              />
              <button
                onClick={() => void handleSavePatch()}
                className="border border-(--focus)/50 bg-(--focus)/10 px-2 text-[10px] font-bold text-(--focus) hover:bg-(--focus)/25"
              >
                OK
              </button>
            </div>
            {patches.length === 0 ? (
              <p className="px-1 text-[10px] text-(--text-2)">Aucun patch enregistré.</p>
            ) : (
              patches.map((patch) => (
                <div key={patch.id} className="flex items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <LeafRow
                      label={patch.name}
                      title="Charger ce patch dans la chaîne"
                      onClick={() => void applyRackPatch(patch.id)}
                    />
                  </div>
                  <button
                    onClick={() => void removeRackPatch(patch.id)}
                    title="Supprimer"
                    className="shrink-0 text-(--text-2) hover:text-(--error)"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* ------------------------------------------------------ ARPÉGIATEUR */}
        <FolderRow
          label="ARPÉGIATEUR"
          color={colorOf('arp')}
          open={open.arp}
          onToggle={() => toggle('arp')}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              drivers.setArpOn(!drivers.arpOn);
            }}
            title="L'arpégiateur joue les notes tenues au clavier"
            className={`border px-1.5 py-0.5 font-pixel text-[10px] ${
              drivers.arpOn
                ? 'border-(--warning) bg-(--warning-surface)/20 text-(--warning)'
                : 'border-(--line) text-(--text-2) hover:border-(--control)'
            }`}
          >
            {drivers.arpOn ? 'ON' : 'OFF'}
          </button>
        </FolderRow>
        {open.arp && (
          <div className="ml-2 space-y-1 border-l border-(--line) p-1 pl-2">
            <p className="text-[10px] leading-snug text-(--text-2)">
              Tiens des notes au clavier : elles sont jouées l'une après l'autre.
            </p>
            <div className="flex flex-wrap gap-0.5">
              {(['up', 'down', 'updown', 'random', 'chord'] as ArpMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => drivers.setArpMode(mode)}
                  className={`border px-1.5 py-0.5 text-[10px] ${
                    drivers.arpMode === mode
                      ? 'border-(--warning) bg-(--warning-surface)/20 text-(--warning)'
                      : 'border-(--line) text-(--text-2) hover:border-(--control)'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[10px] text-(--text-2)">
              Octaves
              <input
                type="range"
                min={1}
                max={4}
                step={1}
                value={drivers.arpOctaves}
                onChange={(e) => drivers.setArpOctaves(Number(e.target.value))}
                className="flex-1"
              />
              <span className="w-3 text-right font-mono">{drivers.arpOctaves}</span>
            </label>
          </div>
        )}

        {/* ------------------------------------------------------- SÉQUENCEUR */}
        <FolderRow
          label="SÉQUENCEUR"
          color={colorOf('seq')}
          open={open.seq}
          count={drivers.pattern.filter((s) => s.on).length}
          onToggle={() => toggle('seq')}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              drivers.setSeqOn(!drivers.seqOn);
            }}
            title="Joue le motif en boucle"
            className={`border px-1.5 py-0.5 font-pixel text-[10px] ${
              drivers.seqOn
                ? 'border-(--hw) bg-(--hw)/20 text-(--hw)'
                : 'border-(--line) text-(--text-2) hover:border-(--control)'
            }`}
          >
            {drivers.seqOn ? 'ON' : 'OFF'}
          </button>
        </FolderRow>
        {open.seq && (
          <div className="ml-2 space-y-1 border-l border-(--line) p-1 pl-2">
            <div className="grid grid-cols-8 gap-0.5">
              {drivers.pattern.slice(0, STEP_COUNT).map((step, i) => (
                <button
                  key={i}
                  onClick={() => drivers.toggleStep(i)}
                  title={`Pas ${i + 1}`}
                  className={`h-5 border text-[10px] ${
                    drivers.currentStep === i
                      ? 'border-(--warning) bg-(--warning-surface) text-(--warning)'
                      : step.on
                        ? 'border-(--hw) bg-(--hw)/40 text-(--hw)'
                        : 'border-(--line) bg-(--paper) text-(--text-inv)'
                  }`}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[10px] text-(--text-2)">
              Tempo
              <input
                type="range"
                min={40}
                max={220}
                step={1}
                value={drivers.bpm}
                onChange={(e) => drivers.setBpm(Number(e.target.value))}
                className="flex-1"
              />
              <span className="w-7 text-right font-mono">{drivers.bpm}</span>
            </label>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------ CHAÎNE */}
      <div className="max-h-[45%] shrink-0 overflow-y-auto border-t-2 border-(--line) bg-(--paper)">
        <div className="sticky top-0 flex items-center gap-1 border-b border-(--line) bg-(--panel) px-2 py-1">
          <span className="font-pixel text-[10px] tracking-wider text-(--ink)">CHAÎNE</span>
          {enabledCount > 0 && (
            <span className="font-pixel text-[10px] text-(--text-2)">{enabledCount} actif(s)</span>
          )}
          <button
            onClick={live.toggle}
            disabled={live.isSilent}
            title={live.isSilent ? 'Choisis un sample ou ajoute un moteur' : 'Écouter la chaîne'}
            className="ml-auto flex items-center gap-1 border border-(--focus)/50 bg-(--sel)/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-(--focus) hover:bg-(--sel)/25 disabled:opacity-30"
          >
            {live.isPlaying ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
          </button>
          <button
            onClick={() => live.setLoop(!live.loop)}
            title="Boucler l'écoute"
            className={`border px-1 py-0.5 ${
              live.loop
                ? 'border-(--warning) bg-(--warning-surface)/20 text-(--warning)'
                : 'border-(--line) text-(--text-2) hover:border-(--control)'
            }`}
          >
            <Repeat className="h-2.5 w-2.5" />
          </button>
          <button
            onClick={() => void handleSaveAsNew()}
            disabled={isRendering || live.isSilent}
            title="Rendre la chaîne dans un nouveau sample"
            className="border border-(--focus)/50 bg-(--focus)/10 px-1 py-0.5 text-(--focus) hover:bg-(--focus)/25 disabled:opacity-30"
          >
            <Save className="h-2.5 w-2.5" />
          </button>
          <button
            onClick={resetRack}
            title="Vider la chaîne"
            className="border border-(--line) px-1 py-0.5 text-(--text-2) hover:border-(--error) hover:text-(--error)"
          >
            <RotateCcw className="h-2.5 w-2.5" />
          </button>
        </div>

        {rack.modules.length === 0 ? (
          <p className="p-2 text-[10px] leading-snug text-(--text-2)">
            Chaîne vide. Ouvre MOTEURS ou EFFETS et clique ce que tu veux ajouter.
          </p>
        ) : (
          <div className="space-y-1 p-1">
            {rack.modules.map((m) => {
              const def = palette.find((d) => d.type === m.type);
              if (!def) return null;
              return (
                <RackModulePanel
                  key={m.id}
                  def={def}
                  params={m.params}
                  enabled={m.enabled}
                  onParam={(key, value) => setParams(m.id, { [key]: value })}
                  onToggle={() => toggleModule(m.id)}
                  onRemove={() => removeModule(m.id)}
                  onMove={(dir) => moveModule(m.id, dir)}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
