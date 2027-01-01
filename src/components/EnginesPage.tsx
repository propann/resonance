/**
 * The engines page: every native instrument on one screen, laid out like a
 * plugin host — the engine list on the left, the selected engine's panel
 * (models, knobs) in the middle, and a playable keyboard underneath.
 *
 * The engines used to live folded in the atelier column, one collapsed
 * folder among four; here each one gets the room a plugin gets. The page
 * renders the engine registry blindly (services/engineRegistry.ts): a new
 * engine — a bridged VST, one day — is a bridge matching the EngineBridge
 * contract plus one line there.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, KeyboardMusic } from 'lucide-react';
import { Modal } from './Modal';
import { PlayInputControls } from './PlayInputControls';
import { EngineKeyboard } from './EngineKeyboard';
import { loadEngineBridge, type EngineBridge } from '../services/engineBridge';
import { ENGINE_SLOTS, type EngineSlot } from '../services/engineRegistry';
import { makeRackSample, SYNTH_SAMPLE_BASE } from '../services/rackSamples';
import { buildOp1QuickKit } from '../services/op1QuickKit';
import { audioEngine } from '../services/audioEngine';
import { DEFAULT_OCTAVE } from '../services/playableKeys';
import { useMidiInput } from '../hooks/useMidiInput';
import { toast } from '../stores/toastStore';
import { listPackFiles, packCoverUrl, previewPackFile } from '../services/op1PackTransfer';
import { KitBrowserColumn } from './KitBrowserColumn';
import { Play, Search, Music } from 'lucide-react';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import type { SampleItem } from '../types/sample';

/** Seconds rendered per keypress: long enough to hear the voice settle. */
const kitNameOf = (rel: string): string =>
  rel.split('/').pop()!.replace(/\.pack\.json$/, '');

/** Seconds rendered per keypress: long enough to hear the voice settle. */
const KEY_SECONDS = 1.5;
/** Seconds rendered when a model is sent to the wave. */
const RENDER_SECONDS = 2;

interface EnginesPageProps {
  isOpen: boolean;
  onClose: () => void;
  /** Engines that transform a sound (Clouds, Elements) work from this one. */
  sample: SampleItem | null;
  /** The library, for the sounds column: search, quick listen, pick an input. */
  samples: SampleItem[];
  resolveAudio: SampleAudioResolver;
  onSaveAsNewSample: (sample: SampleItem) => void;
  onSaveOp1Kit: (name: string, aiff: Blob) => void;
}

export const EnginesPage: React.FC<EnginesPageProps> = ({
  isOpen,
  onClose,
  sample,
  samples,
  resolveAudio,
  onSaveAsNewSample,
  onSaveOp1Kit,
}) => {
  const [selected, setSelected] = useState<EngineSlot>(ENGINE_SLOTS[0]);
  const [bridge, setBridge] = useState<EngineBridge | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [knobs, setKnobs] = useState<Record<string, number>>({});
  const [heldNotes, setHeldNotes] = useState<ReadonlySet<number>>(new Set());
  const [octave, setOctave] = useState(DEFAULT_OCTAVE);

  /* The sounds column (same spirit as the drum window): search, quick
     listen, and pick the input the processor engines work from — the
     table selection stays the default until the user picks here. */
  const [soundQuery, setSoundQuery] = useState('');
  const [pickedSampleId, setPickedSampleId] = useState<string | null>(null);
  const [loadedSample, setLoadedSample] = useState<SampleItem | null>(null);
  const sourceRequest = useRef(0);
  const [loadingSource, setLoadingSource] = useState(false);
  const activeSample = useMemo(
    () => loadedSample?.id === pickedSampleId ? loadedSample : samples.find((s) => s.id === pickedSampleId) ?? sample,
    [samples, pickedSampleId, sample, loadedSample]
  );

  /* The kits column: the library's sound kits with their covers. */
  const [packFiles, setPackFiles] = useState<string[]>([]);
  const [kitCovers, setKitCovers] = useState<Record<string, string | null>>({});
  const [previewingKit, setPreviewingKit] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    void listPackFiles()
      .then(async (rels) => {
        setPackFiles(rels);
        const entries = await Promise.all(
          rels.map(async (rel) => [rel, await packCoverUrl(kitNameOf(rel))] as const)
        );
        setKitCovers(Object.fromEntries(entries.filter(([, url]) => !!url)));
      })
      .catch(() => setPackFiles([]));
  }, [isOpen]);

  /** Quick listen to a kit: the 12 s composite, exactly what would be sent. */
  const handlePreviewKit = async (rel: string) => {
    if (previewingKit === rel) {
      audioEngine.stop();
      setPreviewingKit(null);
      return;
    }
    setPreviewingKit(rel);
    try {
      const { pack, composite } = await previewPackFile(rel);
      audioEngine.play(composite, `kit-preview-${pack.name}`, { loop: false });
    } catch (err) {
      setPreviewingKit(null);
      toast.info(`Écoute impossible : ${String(err).slice(0, 80)}`);
    }
  };

  const filteredSounds = useMemo(() => {
    const needle = soundQuery.trim().toLowerCase();
    return samples
      .filter((s) => s.name.toLowerCase().includes(needle))
      .slice(0, 80);
  }, [samples, soundQuery]);

  /** The bridge of the selected engine, loaded once per engine and cached. */
  useEffect(() => {
    if (!isOpen || selected.kind !== 'wasm') {
      setBridge(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setError(null);
    loadEngineBridge(selected.id)
      .then((loaded) => {
        if (cancelled) return;
        setKnobs(
          Object.fromEntries((loaded.paramSpecs ?? []).map((spec) => [spec.key, spec.value]))
        );
        setBridge(loaded);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, selected]);

  const isProcessor = Boolean(bridge?.process);
  const modelParam = selected.id === 'mutable-plaits' ? 'engine' : 'model';
  const models = useMemo(() => bridge?.models ?? [], [bridge]);
  const paramSpecs = useMemo(() => bridge?.paramSpecs ?? [], [bridge]);

  const setKnob = useCallback(
    (key: string, value: number) => {
      setKnobs((prev) => ({ ...prev, [key]: value }));
      bridge?.setParameter(key, value);
    },
    [bridge]
  );

  /** A model sent to the wave: same path the atelier used, same naming. */
  const renderModel = useCallback(
    async (index: number) => {
      if (!bridge) return;
      if (bridge.process && !activeSample) {
        toast.info(`${selected.label} transforme un son : choisis d'abord un sample.`);
        return;
      }
      setBusy(true);
      try {
        const modelName = bridge.models?.[index] ?? `modele-${index}`;
        bridge.setParameter(modelParam, index);
        const buffer = bridge.process
          ? await bridge.process((await resolveAudio(activeSample!)).audioBuffer)
          : await (async () => {
              bridge.noteOn((octave + 1) * 12, 110);
              const rendered = await bridge.render(RENDER_SECONDS, 48000);
              bridge.noteOff();
              return rendered;
            })();
        const prefix = selected.id.replace('mutable-', '').toUpperCase();
        const label = modelName.replace(/[^\p{L}\p{N}]+/gu, '_');
        onSaveAsNewSample(
          makeRackSample(
            SYNTH_SAMPLE_BASE,
            `${selected.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            `${prefix}_${label}`,
            buffer
          )
        );
      } catch (err) {
        console.error(`Moteur ${selected.id} : rendu impossible`, err);
        toast.error('Le rendu du moteur a échoué.');
      } finally {
        setBusy(false);
      }
    },
    [bridge, modelParam, octave, onSaveAsNewSample, activeSample, selected, resolveAudio]
  );

  /** Every model of the engine on the OP-1's twenty-four pads. */
  const buildKit = useCallback(async () => {
    if (!bridge || models.length === 0) return;
    setBusy(true);
    try {
      const sounds: Array<{ label: string; buffer: AudioBuffer }> = [];
      for (let index = 0; index < models.length; index++) {
        bridge.setParameter(modelParam, index);
        bridge.noteOn((octave + 1) * 12, 110);
        sounds.push({ label: models[index], buffer: await bridge.render(0.45, 48000) });
        bridge.noteOff();
      }
      const kit = await buildOp1QuickKit(sounds, selected.label.replace(/ \(.*\)/, ''));
      const blobPrefix = selected.id.replace('mutable-', '').toUpperCase();
      onSaveAsNewSample(
        makeRackSample(
          SYNTH_SAMPLE_BASE,
          `op1kit-${selected.id}-${Date.now().toString(36)}`,
          `${kit.name}_KIT`,
          kit.buffer,
          {
            type: 'multi-sound',
            category: 'multi-sound',
            isMultiSound: true,
            tags: ['op-1', 'kit', 'moteur'],
            slices: kit.slices,
          }
        )
      );
      onSaveOp1Kit(kit.name, kit.aiff);
      toast.success(`Kit OP-1 « ${kit.name} » : ${kit.slices.length} pads sur l'onde.`);
      void blobPrefix;
    } catch (err) {
      console.error(`Kit OP-1 depuis ${selected.id} impossible`, err);
      toast.error("Le kit OP-1 n'a pas pu être construit.");
    } finally {
      setBusy(false);
    }
  }, [bridge, modelParam, models, octave, onSaveAsNewSample, onSaveOp1Kit, selected]);

  // The WASM preview is monophonic. Ignore a late render after key release
  // or an engine switch; a second source holding the same note keeps it alive.
  const playing = useRef(new Map<number, number>());
  const generation = useRef(0);
  const lastNote = useRef<number | null>(null);
  const pressNote = useCallback(
    async (note: number, velocity = 110) => {
      if (!bridge || bridge.process) return;
      const count = playing.current.get(note) ?? 0;
      playing.current.set(note, count + 1);
      if (count) return;
      lastNote.current = note;
      const ticket = ++generation.current;
      setHeldNotes(new Set(playing.current.keys()));
      try {
        bridge.noteOn(note, velocity);
        const buffer = await bridge.render(KEY_SECONDS, 48000);
        if (ticket === generation.current && playing.current.has(note)) {
          audioEngine.play(buffer, `moteur-${selected.id}-${note}`);
        }
      } catch (err) {
        console.error('Lecture clavier impossible', err);
      }
    },
    [bridge, selected]
  );

  const releaseNote = useCallback((note: number) => {
    const count = playing.current.get(note) ?? 0;
    if (!count) return;
    if (count > 1) { playing.current.set(note, count - 1); return; }
    playing.current.delete(note);
    setHeldNotes(new Set(playing.current.keys()));
    if (lastNote.current !== note) return;
    generation.current++;
    lastNote.current = null;
    bridge?.noteOff();
    audioEngine.stop(false);
  }, [bridge]);

  useEffect(() => {
    if (!isOpen) return;
    return () => {
      generation.current++;
      if (playing.current.size) {
        bridge?.noteOff();
        audioEngine.stop(false);
      }
      lastNote.current = null;
      playing.current.clear();
      setHeldNotes(new Set());
    };
  }, [bridge, isOpen, selected]);
  const midiStatus = useMidiInput(isOpen && !!bridge && !bridge.process, pressNote, releaseNote);

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="full"
      accent='var(--bas)'
      icon={<Cpu className="h-5 w-5" />}
      title="Moteurs"
      subtitle="Instruments natifs jouables — modèles, réglages et clavier, un panneau par moteur"
      bodyClassName="flex overflow-hidden"
      headerRight={
        <span className="hidden font-mono text-[10px] text-(--text-2) sm:block">
          un moteur = un bridge dans public/engines — un VST passerait par le même contrat
        </span>
      }
    >
      {/* LEFT: the sounds column — search, quick listen, pick the input
          (the drum window's column, same spirit; the engine panel below
          stays untouched). */}
      <div className="flex w-40 xl:w-60 shrink-0 flex-col border-r border-(--line) bg-(--paper)">
        <div className="space-y-2 border-b border-(--line) p-3">
          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-(--ink)">
            <Music className="h-3.5 w-3.5 text-(--focus)" />
            Sons ({filteredSounds.length}{filteredSounds.length === 80 ? '+' : ''})
          </span>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--text-2)" />
            <input
              type="text"
              value={soundQuery}
              onChange={(e) => setSoundQuery(e.target.value)}
              placeholder="Chercher un son…"
              className="w-full rounded-lg border border-(--line) bg-(--panel) py-1.5 pl-8 pr-2 font-mono text-xs text-(--ink) placeholder-(--text-2) focus:border-(--focus) focus:outline-none"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          {filteredSounds.map((s) => {
            const isInput = activeSample?.id === s.id;
            return (
              <div
                key={s.id}
                onClick={async () => {
                  setPickedSampleId(s.id);
                  setLoadedSample(null);
                  const request = ++sourceRequest.current;
                  setLoadingSource(true);
                  try {
                    const loaded = await resolveAudio(s);
                    if (request !== sourceRequest.current) return;
                    setLoadedSample(loaded);
                    audioEngine.play(loaded.audioBuffer, loaded.id, { loudnessGainDb: loaded.loudnessGainDb ?? 0 });
                  } catch (error) {
                    if (request === sourceRequest.current) toast.error(error instanceof Error ? error.message : 'Lecture impossible.');
                  } finally { if (request === sourceRequest.current) setLoadingSource(false); }
                }}
                className={`group flex cursor-pointer items-center gap-2 rounded-lg border p-1.5 transition-all ${
                  isInput
                    ? 'border-(--focus)/40 bg-(--sel)/15'
                    : 'border-(--line) bg-(--panel) hover:border-(--control) hover:bg-(--rail)'
                }`}
                title={`Cliquez : écouter et prendre comme entrée des moteurs de transformation`}
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-(--rail) text-(--text-2) transition group-hover:text-(--focus)">
                  <Play className="h-2.5 w-2.5 fill-current" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-(--ink)">{s.name}</p>
                  <p className="font-mono text-[10px] text-(--text-2)">
                    {s.duration.toFixed(2)}s{s.key ? ` · ${s.key}` : ''}
                  </p>
                </div>
              </div>
            );
          })}
          {filteredSounds.length === 0 && (
            <p className="rounded-lg border border-(--line) bg-(--panel) p-3 font-mono text-[10px] text-(--text-2)">
              Aucun son ne correspond.
            </p>
          )}
        </div>
        <div className="border-t border-(--line) bg-(--panel) px-2 py-1.5">
          <p className="truncate font-mono text-[10px] text-(--text-2)" title={activeSample?.name ?? ''}>
            Entrée : {activeSample ? activeSample.name : 'sélection de la table'}{loadingSource ? ' (chargement…)' : ''}
          </p>
        </div>
      </div>

      {/* Engine list */}
      <div className="flex w-36 xl:w-56 shrink-0 flex-col border-r border-(--line) bg-(--paper)">
        {ENGINE_SLOTS.map((slot) => {
          const active = slot.id === selected.id;
          const loaded = slot.id === bridge?.id && bridge !== null;
          return (
            <button
              key={slot.id}
              onClick={() => setSelected(slot)}
              className={`flex items-center gap-2 border-l-2 px-3 py-2.5 text-left transition ${
                active
                  ? 'border-(--bas) bg-(--bas)/10 text-(--bas)'
                  : 'border-transparent text-(--text-2) hover:bg-(--panel) hover:text-(--ink)'
              } ${slot.kind === 'slot' ? 'opacity-50' : ''}`}
              title={slot.note ?? `${slot.label} — chargé à la demande`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${loaded ? 'bg-(--focus)' : slot.kind === 'slot' ? 'bg-[#333]' : 'bg-(--bas)/40'}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold">{slot.label}</span>
                {slot.kind === 'slot' && (
                  <span className="block truncate font-mono text-[10px] text-(--text-2)">{slot.note}</span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected engine panel */}
      <div className="flex min-w-0 flex-1 flex-col">
        {selected.kind === 'slot' ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
            <Cpu className="h-8 w-8 text-(--text-inv)" />
            <p className="font-pixel text-[10px] text-(--text-2)">{selected.label}</p>
            <p className="max-w-md font-mono text-[10px] text-(--text-2)">
              {selected.note} La place est prête : un bridge dans public/engines/{selected.id} +
              une ligne dans le registre, et le panneau s'allume.
            </p>
          </div>
        ) : (
          <>
            {/* Panel header */}
            <div className="flex shrink-0 items-center justify-between border-b border-(--line) bg-(--panel) px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="font-pixel text-[10px] text-(--bas)">{selected.label}</span>
                {bridge && (
                  <span className="font-mono text-[10px] text-(--focus)">
                    v{bridge.version} · {models.length} modèle{models.length > 1 ? 's' : ''}
                  </span>
                )}
                {busy && <span className="font-mono text-[10px] text-(--bas)">chargement…</span>}
              </div>
              {isProcessor && (
                <span className="truncate font-mono text-[10px] text-(--text-2)">
                  transforme : {activeSample ? activeSample.name : 'aucun sample chargé'}
                </span>
              )}
            </div>

            {error && (
              <p className="border-b border-(--error)/30 bg-(--error)/10 px-4 py-1.5 font-mono text-[10px] text-(--error)">
                {error}
              </p>
            )}

            {/* Knobs + models */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
              {paramSpecs.length > 0 && (
                <details open className="shrink-0">
                  <summary className="cursor-pointer select-none font-mono text-[10px] uppercase tracking-widest text-(--text-2)">
                    Réglages
                  </summary>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-1 xl:grid-cols-3">
                    {paramSpecs.map((spec) => (
                      <label key={spec.key} className="flex items-center gap-1 px-1 text-[10px] text-(--text-2)">
                        <span className="w-16 shrink-0 truncate">{spec.label}</span>
                        <input
                          type="range"
                          min={spec.min}
                          max={spec.max}
                          step={spec.step}
                          value={knobs[spec.key] ?? spec.value}
                          onChange={(e) => setKnob(spec.key, Number(e.target.value))}
                          className="min-w-0 flex-1 accent-(--bas)"
                        />
                        <span className="w-12 shrink-0 text-right font-mono text-[10px]">
                          {(knobs[spec.key] ?? spec.value).toFixed(spec.step < 1 ? 2 : 0)}
                          {spec.unit ?? ''}
                        </span>
                      </label>
                    ))}
                  </div>
                </details>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!isProcessor && bridge && (
                  <button
                    onClick={() => void buildKit()}
                    disabled={busy || models.length === 0}
                    title="Tous les modèles de ce moteur sur les 24 pads, en un patch OP-1"
                    className="border border-(--hw)/40 bg-(--panel) px-2.5 py-1 font-mono text-[10px] text-(--hw) transition hover:border-(--hw) disabled:opacity-40"
                  >
                    ▤ → Kit OP-1 ({models.length} pads)
                  </button>
                )}
                <span className="font-mono text-[10px] uppercase tracking-widest text-(--text-2)">
                  {isProcessor
                    ? 'Passer le sample chargé dans chaque mode'
                    : `Rendre ${RENDER_SECONDS} s d'un modèle sur l'onde`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {models.map((name, index) => (
                  <button
                    key={name}
                    onClick={() => void renderModel(index)}
                    disabled={busy}
                    title={isProcessor ? 'Passer le sample chargé dans ce mode' : `Rendre ${RENDER_SECONDS} s de ce modèle sur l'onde`}
                    className="flex items-center gap-1.5 border border-(--line) bg-(--paper) px-2 py-1 text-left text-(--text-2) transition hover:border-(--bas)/50 hover:text-(--focus) disabled:opacity-40"
                  >
                    <span className="text-[10px] text-(--text-2)">•</span>
                    <span className="truncate text-[10px]">{name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* The keyboard — voice engines only */}
            {!isProcessor && (
              <div className="shrink-0 border-t border-(--line) bg-(--paper) p-3">
                <PlayInputControls midi={midiStatus} />
                <EngineKeyboard
                  heldNotes={heldNotes}
                  onPress={(note, velocity) => void pressNote(note, velocity)}
                  onRelease={releaseNote}
                  octave={octave}
                  onOctaveChange={setOctave}
                  midiStatus={midiStatus.status}
                />
              </div>
            )}
            {isProcessor && (
              <p className="flex shrink-0 items-center justify-center gap-1.5 border-t border-(--line) bg-(--paper) px-3 py-2 font-mono text-[10px] text-(--text-2)">
                <KeyboardMusic className="h-3 w-3" />
                {selected.label} traite un son au lieu d'en jouer un : pas de clavier.
              </p>
            )}
          </>
        )}
      </div>

      {/* RIGHT: the sound kits column — covers, sort, quick listen (the
          same column as the drum window). */}
      <KitBrowserColumn
        packs={packFiles}
        covers={kitCovers}
        previewing={previewingKit}
        onPreview={(rel) => void handlePreviewKit(rel)}
      />
    </Modal>
  );
};
