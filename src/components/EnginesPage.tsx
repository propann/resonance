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
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cpu, KeyboardMusic } from 'lucide-react';
import { Modal } from './Modal';
import { EngineKeyboard } from './EngineKeyboard';
import { loadEngineBridge, type EngineBridge } from '../services/engineBridge';
import { ENGINE_SLOTS, type EngineSlot } from '../services/engineRegistry';
import { makeRackSample, SYNTH_SAMPLE_BASE } from '../services/rackSamples';
import { buildOp1QuickKit } from '../services/op1QuickKit';
import { audioEngine } from '../services/audioEngine';
import { DEFAULT_OCTAVE } from '../services/playableKeys';
import { useMidiInput } from '../hooks/useMidiInput';
import { toast } from '../stores/toastStore';
import type { SampleItem } from '../types/sample';

/** Seconds rendered per keypress: long enough to hear the voice settle. */
const KEY_SECONDS = 1.5;
/** Seconds rendered when a model is sent to the wave. */
const RENDER_SECONDS = 2;

interface EnginesPageProps {
  isOpen: boolean;
  onClose: () => void;
  /** Engines that transform a sound (Clouds, Elements) work from this one. */
  sample: SampleItem | null;
  onSaveAsNewSample: (sample: SampleItem) => void;
  onSaveOp1Kit: (name: string, aiff: Blob) => void;
}

export const EnginesPage: React.FC<EnginesPageProps> = ({
  isOpen,
  onClose,
  sample,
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
      if (bridge.process && !sample?.audioBuffer) {
        toast.info(`${selected.label} transforme un son : choisis d'abord un sample.`);
        return;
      }
      setBusy(true);
      try {
        const modelName = bridge.models?.[index] ?? `modele-${index}`;
        bridge.setParameter(modelParam, index);
        const buffer = bridge.process
          ? await bridge.process(sample!.audioBuffer!)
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
    [bridge, modelParam, octave, onSaveAsNewSample, sample, selected]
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

  /** The keyboard plays the engine's voice: press renders a short buffer. */
  const pressNote = useCallback(
    async (note: number, velocity = 110) => {
      if (!bridge || bridge.process) return;
      setHeldNotes((prev) => {
        const next = new Set(prev);
        next.add(note);
        return next;
      });
      try {
        bridge.noteOn(note, velocity);
        const buffer = await bridge.render(KEY_SECONDS, 48000);
        audioEngine.play(buffer, `moteur-${selected.id}-${note}`);
      } catch (err) {
        console.error('Lecture clavier impossible', err);
      }
    },
    [bridge, selected]
  );

  const releaseNote = useCallback(
    (note: number) => {
      setHeldNotes((prev) => {
        const next = new Set(prev);
        next.delete(note);
        return next;
      });
      if (!bridge) return;
      bridge.noteOff();
      audioEngine.stop(false);
    },
    [bridge]
  );

  // Any MIDI controller plugged in — the OP-1 over USB, a keyboard — plays
  // the selected engine while the page is open. The status line names what
  // was detected, so a silent controller is a visible problem.
  const midiStatus = useMidiInput(isOpen, pressNote, releaseNote);

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="full"
      accent="#A855F7"
      icon={<Cpu className="h-5 w-5" />}
      title="Moteurs"
      subtitle="Instruments natifs jouables — modèles, réglages et clavier, un panneau par moteur"
      bodyClassName="flex overflow-hidden"
      headerRight={
        <span className="hidden font-mono text-[10px] text-[#A6A6B5] sm:block">
          un moteur = un bridge dans public/engines — un VST passerait par le même contrat
        </span>
      }
    >
      {/* Engine list */}
      <div className="flex w-56 shrink-0 flex-col border-r border-[#2A2438] bg-[#0D0B14]">
        {ENGINE_SLOTS.map((slot) => {
          const active = slot.id === selected.id;
          const loaded = slot.id === bridge?.id && bridge !== null;
          return (
            <button
              key={slot.id}
              onClick={() => setSelected(slot)}
              className={`flex items-center gap-2 border-l-2 px-3 py-2.5 text-left transition ${
                active
                  ? 'border-[#A855F7] bg-[#A855F7]/10 text-[#E9D5FF]'
                  : 'border-transparent text-[#A6A6B5] hover:bg-[#16121F] hover:text-white'
              } ${slot.kind === 'slot' ? 'opacity-50' : ''}`}
              title={slot.note ?? `${slot.label} — chargé à la demande`}
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${loaded ? 'bg-[#10B981]' : slot.kind === 'slot' ? 'bg-[#333]' : 'bg-[#A855F7]/40'}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-semibold">{slot.label}</span>
                {slot.kind === 'slot' && (
                  <span className="block truncate font-mono text-[10px] text-[#A6A6B5]">{slot.note}</span>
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
            <Cpu className="h-8 w-8 text-[#3F3A4E]" />
            <p className="font-pixel text-[10px] text-[#A6A6B5]">{selected.label}</p>
            <p className="max-w-md font-mono text-[10px] text-[#8A8A9C]">
              {selected.note} La place est prête : un bridge dans public/engines/{selected.id} +
              une ligne dans le registre, et le panneau s'allume.
            </p>
          </div>
        ) : (
          <>
            {/* Panel header */}
            <div className="flex shrink-0 items-center justify-between border-b border-[#2A2438] bg-[#12101A] px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="font-pixel text-[10px] text-[#C4B5FD]">{selected.label}</span>
                {bridge && (
                  <span className="font-mono text-[10px] text-[#10B981]">
                    v{bridge.version} · {models.length} modèle{models.length > 1 ? 's' : ''}
                  </span>
                )}
                {busy && <span className="font-mono text-[10px] text-[#A855F7]">chargement…</span>}
              </div>
              {isProcessor && (
                <span className="truncate font-mono text-[10px] text-[#A6A6B5]">
                  transforme : {sample ? sample.name : 'aucun sample chargé'}
                </span>
              )}
            </div>

            {error && (
              <p className="border-b border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-1.5 font-mono text-[10px] text-[#EF4444]">
                {error}
              </p>
            )}

            {/* Knobs + models */}
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
              {paramSpecs.length > 0 && (
                <details open className="shrink-0">
                  <summary className="cursor-pointer select-none font-mono text-[10px] uppercase tracking-widest text-[#8A8A9C]">
                    Réglages
                  </summary>
                  <div className="grid grid-cols-2 gap-x-6 gap-y-1 py-1 lg:grid-cols-3">
                    {paramSpecs.map((spec) => (
                      <label key={spec.key} className="flex items-center gap-1 px-1 text-[10px] text-[#A6A6B5]">
                        <span className="w-16 shrink-0 truncate">{spec.label}</span>
                        <input
                          type="range"
                          min={spec.min}
                          max={spec.max}
                          step={spec.step}
                          value={knobs[spec.key] ?? spec.value}
                          onChange={(e) => setKnob(spec.key, Number(e.target.value))}
                          className="min-w-0 flex-1 accent-[#A855F7]"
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
                    className="border border-[#FF7A00]/40 bg-[#1A1109] px-2.5 py-1 font-mono text-[10px] text-[#FFD0A0] transition hover:border-[#FF7A00] disabled:opacity-40"
                  >
                    ▤ → Kit OP-1 ({models.length} pads)
                  </button>
                )}
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#8A8A9C]">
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
                    className="flex items-center gap-1.5 border border-[#14141E] bg-[#0A0A0F] px-2 py-1 text-left text-[#A6A6B5] transition hover:border-[#A855F7]/50 hover:text-[#00F0FF] disabled:opacity-40"
                  >
                    <span className="text-[10px] text-[#A6A6B5]">•</span>
                    <span className="truncate text-[10px]">{name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* The keyboard — voice engines only */}
            {!isProcessor && (
              <div className="shrink-0 border-t border-[#2A2438] bg-[#0D0B14] p-3">
                <EngineKeyboard
                  heldNotes={heldNotes}
                  onPress={(note) => void pressNote(note)}
                  onRelease={releaseNote}
                  octave={octave}
                  onOctaveChange={setOctave}
                  midiStatus={midiStatus}
                />
              </div>
            )}
            {isProcessor && (
              <p className="flex shrink-0 items-center justify-center gap-1.5 border-t border-[#2A2438] bg-[#0D0B14] px-3 py-2 font-mono text-[10px] text-[#8A8A9C]">
                <KeyboardMusic className="h-3 w-3" />
                {selected.label} traite un son au lieu d'en jouer un : pas de clavier.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
