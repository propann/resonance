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
import { useUiStore } from '../stores/uiStore';
import { StudioSampleExplorer } from './StudioSampleExplorer';
import { KitBrowserColumn } from './KitBrowserColumn';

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
  /** `true` seulement quand le fichier est écrit et inscrit au catalogue. */
  onSaveAsNewSample: (sample: SampleItem) => Promise<boolean>;
  onSaveOp1Kit: (name: string, aiff: Blob) => Promise<boolean>;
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
          rels.map(async (rel) => [rel, await packCoverUrl(rel)] as const)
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

  const liveBridge = useRef(bridge);
  liveBridge.current = bridge;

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
              // La note est relâchée même si le rendu échoue (N26).
              bridge.noteOn((octave + 1) * 12, 110);
              try { return await bridge.render(RENDER_SECONDS, 48000); } finally { bridge.noteOff(); }
            })();
        if (liveBridge.current !== bridge) return; // moteur changé pendant le rendu
        const prefix = selected.id.replace('mutable-', '').toUpperCase();
        const label = modelName.replace(/[^\p{L}\p{N}]+/gu, '_');
        await onSaveAsNewSample(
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
        try { sounds.push({ label: models[index], buffer: await bridge.render(0.45, 48000) }); } finally { bridge.noteOff(); }
        if (liveBridge.current !== bridge) return;
      }
      const kit = await buildOp1QuickKit(sounds, selected.label.replace(/ \(.*\)/, ''));
      const waveSaved = await onSaveAsNewSample(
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
      const patchSaved = await onSaveOp1Kit(kit.name, kit.aiff);
      // Un seul reçu, après les deux écritures (N24).
      if (!waveSaved || !patchSaved) {
        toast.error(`Kit « ${kit.name} » : ${waveSaved || patchSaved ? 'une partie seulement est' : 'rien n’est'} enregistré${waveSaved || patchSaved ? 'e' : ''} sur le disque.`);
        return;
      }
      toast.success(`Kit OP-1 « ${kit.name} » : ${kit.slices.length} pads sur l'onde.${kit.silent.length ? ` Modèles muets laissés de côté : ${kit.silent.join(', ')}.` : ''}`);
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
      <StudioSampleExplorer samples={samples} selectedId={activeSample?.id} onSelect={async s=>{
        setPickedSampleId(s.id);setLoadedSample(null); const request=++sourceRequest.current;setLoadingSource(true);
        try { const loaded=await resolveAudio(s); if(request!==sourceRequest.current)return;setLoadedSample(loaded);audioEngine.play(loaded.audioBuffer,loaded.id,{loudnessGainDb:loaded.loudnessGainDb??0}); }
        catch(error){if(request===sourceRequest.current) toast.error(error instanceof Error?error.message:'Lecture impossible.');}
        finally {if(request===sourceRequest.current)setLoadingSource(false);}
      }} footer={<p className="p-2 text-[10px] truncate">Entrée : {activeSample?.name ?? 'sélection de la table'}{loadingSource?' (chargement…)':''}</p>}/>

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
        onLoad={rel=>{audioEngine.stop();useUiStore.getState().editDrumPack(rel)}}
        previewing={previewingKit}
        onPreview={(rel) => void handlePreviewKit(rel)}
      />
    </Modal>
  );
};
