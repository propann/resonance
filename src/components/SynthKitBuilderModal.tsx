/**
 * Studio Synth — fenêtre jumelle du Studio Kits (drum), le même esprit en
 * trois colonnes (DA 7.5/7.6) :
 *
 *   gauche  — la base de sons : recherche, écoute rapide, un clic choisit ;
 *   milieu  — l'éditeur du patch : mesure de la note (base_freq), budget
 *             6,00 s stéréo, nom, fabrication .aif, envoi machine ;
 *   droite  — les patches existants : aeoner et fabrications maison,
 *             écoute et envoi d'un geste.
 *
 * Le format fabriqué est exactement celui des patches officiels aeoner
 * (AIFC « sowt », 264 596 frames stéréo, APPL « op-1 » — voir
 * docs/PACKS-OFFICIELS-OP1.md et src/services/op1SynthPatch.ts).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Music,
  Play,
  Square,
  Search,
  X,
  Waves,
  Download,
  Save,
  Send,
  Activity,
  Usb,
} from 'lucide-react';
import { Modal } from './Modal';
import { KitBrowserColumn } from './KitBrowserColumn';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import type { SampleItem, SampleType } from '../types/sample';
import { audioEngine } from '../services/audioEngine';
import { detectPitchAndKey, frequencyToNote } from '../services/audioAnalyzer';
import { toast } from '../stores/toastStore';
import { useOp1Store } from '../stores/op1Store';
import { useMidiInput } from '../hooks/useMidiInput';
import { isDesktop } from '../services/desktopBridge';
import { triggerFileDownload } from '../services/audioConverter';
import {
  defaultSynthPatchJson,
  encodeOp1SynthPatch,
  fitSynthFrames,
  OP1_SYNTH_FRAMES,
} from '../services/op1SynthPatch';
import {
  SYNTH_PATCHES_DIR,
  listSynthPatches,
  playSynthPatch,
  saveSynthPatchToLibrary,
  sendSynthPatchToMachine,
  synthPatchNameOf,
} from '../services/op1SynthTransfer';

interface SynthKitBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  availableSamples: SampleItem[];
  resolveAudio: SampleAudioResolver;
}

/** Badge compact par famille de son, l'esprit des libellés du Studio Kits. */
const TYPE_BADGES: Partial<Record<SampleType, string>> = {
  bass: 'border-(--bas)/30 bg-(--bas)/10 text-(--bas)',
  lead: 'border-(--mel)/30 bg-(--mel)/10 text-(--mel)',
  pad: 'border-(--mel)/30 bg-(--mel)/10 text-(--mel)',
  vocal: 'border-(--vox)/30 bg-(--vox)/10 text-(--vox)',
  fx: 'border-(--fx)/30 bg-(--fx)/10 text-(--fx)',
  loop: 'border-(--loop)/30 bg-(--loop)/10 text-(--loop)',
  'multi-sound': 'border-(--aut)/30 bg-(--aut)/10 text-(--aut)',
};

const budgetSeconds = OP1_SYNTH_FRAMES / 44100;

/** Numéro MIDI d'une fréquence (la note mesurée, en notation machine). */
const midiOfFreq = (freq: number): number => 69 + Math.round(12 * Math.log2(freq / 440));

/** Nom de fichier sûr pour la machine : ascii, tirets. */
const patchFileName = (name: string): string =>
  (name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'patch') + '.aif';

export const SynthKitBuilderModal: React.FC<SynthKitBuilderModalProps> = ({
  isOpen,
  onClose,
  availableSamples,
  resolveAudio,
}) => {
  // ---- gauche : base de sons ---------------------------------------------
  const [searchQuery, setSearchQuery] = useState('');
  const [selected, setSelected] = useState<SampleItem | null>(null);
  const [auditioningId, setAuditioningId] = useState<string | null>(null);

  // ---- milieu : éditeur de patch ------------------------------------------
  const [patchName, setPatchName] = useState('');
  const [baseFreq, setBaseFreq] = useState<number | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [fitStatus, setFitStatus] = useState<'idle' | 'tronque' | 'complet' | 'exact'>('idle');
  const fittedRef = useRef<{ left: Float32Array; right: Float32Array } | null>(null);
  const patchBufferRef = useRef<AudioBuffer | null>(null);
  const [building, setBuilding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingFile, setSendingFile] = useState<string | null>(null);
  const [previewingPatch, setPreviewingPatch] = useState<string | null>(null);
  const [patchFiles, setPatchFiles] = useState<string[]>([]);

  const op1Status = useOp1Store((s) => s.status);
  const machineConnected = op1Status === 'connected';

  // Patches existants de la bibliothèque (aeoner + fabrications).
  useEffect(() => {
    if (!isOpen) return;
    void listSynthPatches().then(setPatchFiles);
  }, [isOpen]);

  const filteredSamples = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    if (!needle) return availableSamples;
    return availableSamples.filter((s) => s.name.toLowerCase().includes(needle));
  }, [availableSamples, searchQuery]);

  /** Écoute rapide d'un son de la base (un clic = une écoute). */
  const audition = useCallback(
    async (sample: SampleItem) => {
      if (auditioningId === sample.id) {
        audioEngine.stop();
        setAuditioningId(null);
        return;
      }
      try {
        const resolved = await resolveAudio(sample);
        audioEngine.play(resolved.audioBuffer, sample.id);
        setAuditioningId(sample.id);
      } catch {
        toast.error('Écoute impossible : ' + sample.name);
      }
    },
    [auditioningId, resolveAudio]
  );

  /** Choisit un son : écoute + mesure de la note + calage au budget 6 s. */
  const chooseSample = useCallback(
    async (sample: SampleItem) => {
      setSelected(sample);
      setPatchName(sample.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 32));
      setBaseFreq(null);
      setFitStatus('idle');
      fittedRef.current = null;
      patchBufferRef.current = null;
      setMeasuring(true);
      try {
        const resolved = await resolveAudio(sample);
        audioEngine.play(resolved.audioBuffer, sample.id);
        setAuditioningId(sample.id);

        const pitch = detectPitchAndKey(resolved.audioBuffer);
        setBaseFreq(pitch?.pitchHz ?? 261.625375);

        const fitted = fitSynthFrames(resolved.audioBuffer);
        fittedRef.current = fitted;
        const ctx = audioEngine.getAudioContext();
        const patchBuffer = ctx.createBuffer(2, OP1_SYNTH_FRAMES, 44100);
        patchBuffer.copyToChannel(fitted.left, 0);
        patchBuffer.copyToChannel(fitted.right, 1);
        patchBufferRef.current = patchBuffer;
        const srcSeconds = resolved.audioBuffer.length / resolved.audioBuffer.sampleRate;
        setFitStatus(srcSeconds > budgetSeconds + 0.01 ? 'tronque' : srcSeconds < 1 ? 'complet' : 'exact');
      } catch {
        toast.error('Mesure impossible : ' + sample.name);
      } finally {
        setMeasuring(false);
      }
    },
    [resolveAudio]
  );

  /** Écoute le patch tel qu'il sera fabriqué (6 s stéréo 44,1 kHz). */
  const previewPatch = useCallback(() => {
    if (!patchBufferRef.current) return;
    audioEngine.play(patchBufferRef.current, 'synth-patch-preview');
    setAuditioningId('patch-preview');
  }, []);

  /** Fabrique le .aif complet (audio 6 s + JSON du patch). */
  const buildPatchBuffer = useCallback(async (): Promise<ArrayBuffer | null> => {
    if (!fittedRef.current || !baseFreq) {
      toast.error('Choisissez un son : la mesure et le calage 6 s manquent.');
      return null;
    }
    setBuilding(true);
    try {
      const meta = defaultSynthPatchJson(patchName, baseFreq);
      const blob = encodeOp1SynthPatch(fittedRef.current.left, fittedRef.current.right, meta);
      return await blob.arrayBuffer();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'fabrication impossible');
      return null;
    } finally {
      setBuilding(false);
    }
  }, [baseFreq, patchName]);

  const handleDownload = useCallback(async () => {
    const aif = await buildPatchBuffer();
    if (!aif) return;
    triggerFileDownload(new Blob([aif], { type: 'audio/aiff' }), patchFileName(patchName));
    toast.success('Patch .aif fabriqué : ' + patchFileName(patchName));
  }, [buildPatchBuffer, patchName]);

  const handleSaveToLibrary = useCallback(async () => {
    const aif = await buildPatchBuffer();
    if (!aif) return;
    setSaving(true);
    const fileName = patchFileName(patchName);
    const res = await saveSynthPatchToLibrary(fileName, aif);
    setSaving(false);
    if (res.ok) {
      toast.success('Patch enregistré : ' + res.rel);
      setPatchFiles(await listSynthPatches());
    } else {
      toast.error('Enregistrement refusé : ' + (res.error ?? ''));
    }
  }, [buildPatchBuffer, patchName]);

  /** Envoi du patch FABRIQUÉ (pas d'un fichier existant) sur la machine. */
  const handleSendBuilt = useCallback(async () => {
    const aif = await buildPatchBuffer();
    if (!aif) return;
    const fileName = patchFileName(patchName);
    setSendingFile('fabrique');
    try {
      const bridge = (await import('../services/op1Machine')).op1Bridge();
      if (!bridge) throw new Error('pont machine indisponible');
      const res = await bridge.sendSynthPatch({ fileName, aif });
      if (res.ok) toast.success(`Patch envoyé sur la machine : synth/${res.aif?.split('/').pop()}`);
      else toast.error('Envoi refusé : ' + (res.error ?? ''));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'envoi impossible');
    } finally {
      setSendingFile(null);
    }
  }, [buildPatchBuffer, patchName]);

  // ---- droite : écoute et envoi des patches existants ----------------------
  const handlePreviewExisting = useCallback(
    async (rel: string) => {
      if (previewingPatch === rel) {
        audioEngine.stop();
        setPreviewingPatch(null);
        return;
      }
      try {
        const ok = await playSynthPatch(rel);
        if (ok) setPreviewingPatch(rel);
        else toast.error('Patch illisible : ' + synthPatchNameOf(rel));
      } catch {
        toast.error('Écoute impossible : ' + synthPatchNameOf(rel));
      }
    },
    [previewingPatch]
  );

  const handleSendExisting = useCallback(
    async (rel: string) => {
      setSendingFile(rel);
      try {
        const res = await sendSynthPatchToMachine(rel);
        if (res.ok) toast.success(`Patch envoyé sur la machine : synth/${synthPatchNameOf(rel)}.aif`);
        else toast.error('Envoi refusé : ' + (res.error ?? ''));
      } finally {
        setSendingFile(null);
      }
    },
    []
  );

  const noteInfo = baseFreq ? frequencyToNote(baseFreq) : null;

  // Le clavier MIDI de la machine (ou tout clavier) joue le patch comme le
  // fera la OP-1 : la note pressée transpose le son à partir de sa note
  // mesurée — le comportement exact du moteur sampler.
  const midiStatus = useMidiInput(
    isOpen,
    (note) => {
      const buffer = patchBufferRef.current;
      if (!buffer || !baseFreq) return;
      const pitchSemitones = note - midiOfFreq(baseFreq);
      audioEngine.play(buffer, `synth-midi:${note}`, { pitchSemitones });
    },
    () => {}
  );

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="full"
      accent="var(--hw)"
      icon={<Waves className="h-5 w-5" />}
      title="Studio Synth OP-1"
      subtitle="Patch sampler Field : 6,00 s stéréo, format aeoner — mesurer, fabriquer, envoyer"
      bodyClassName="flex flex-col overflow-hidden"
    >
      <div className="flex flex-1 overflow-hidden">
        {/* ============ GAUCHE : base de sons ============ */}
        <div className="flex w-80 shrink-0 flex-col border-r border-(--line) bg-(--paper)">
          <div className="space-y-2.5 border-b border-(--line) p-3.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-mono text-xs font-semibold text-(--ink)">
                <FolderOpen className="h-3.5 w-3.5 text-(--focus)" />
                Base de sons ({filteredSamples.length})
              </span>
              <span className="rounded bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--text-2)">
                Un clic : choisir
              </span>
            </div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-(--text-2)" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Chercher un son, basse, piano…"
                className="w-full rounded-lg border border-(--line) bg-(--panel) py-1.5 pl-8 pr-3 font-mono text-xs text-(--ink) placeholder-(--text-2) focus:border-(--focus) focus:outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-(--text-2) hover:text-(--ink)"
                  title="Effacer la recherche"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
            {filteredSamples.length === 0 && (
              <div className="p-6 text-center font-mono text-xs text-(--text-2)">
                Aucun son correspondant.
              </div>
            )}
            {filteredSamples.slice(0, 100).map((sample) => {
              const isCurrent = selected?.id === sample.id;
              const isPlaying = auditioningId === sample.id;
              return (
                <div
                  key={sample.id}
                  onClick={() => void chooseSample(sample)}
                  className={`group flex cursor-pointer items-center justify-between rounded-lg border p-2 select-none transition-all ${
                    isCurrent
                      ? 'border-(--focus)/40 bg-(--rail)'
                      : 'border-(--line) bg-(--panel) hover:border-(--control) hover:bg-(--rail)'
                  }`}
                  title="Un clic : écouter, mesurer et charger dans le patch"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void audition(sample);
                      }}
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors ${
                        isPlaying
                          ? 'bg-(--warning) text-(--text-inv)'
                          : 'bg-(--rail) text-(--text-2) hover:bg-(--focus) hover:text-(--ink)'
                      }`}
                      title={isPlaying ? 'Arrêter' : 'Écouter'}
                    >
                      {isPlaying ? (
                        <Square className="h-2.5 w-2.5 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-2.5 w-2.5 fill-current" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-(--ink) group-hover:text-(--focus)">
                        {sample.name}
                      </p>
                      <p className="font-mono text-[10px] text-(--text-2)">
                        {sample.duration.toFixed(2)} s
                        <span
                          className={`ml-1.5 rounded border px-1 ${
                            TYPE_BADGES[sample.type] ?? 'border-(--line) bg-(--panel) text-(--text-2)'
                          }`}
                        >
                          {sample.type}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ============ MILIEU : éditeur du patch ============ */}
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <Waves className="h-10 w-10 text-(--text-2)" />
              <p className="max-w-md font-mono text-xs leading-relaxed text-(--text-2)">
                Choisissez un son à gauche : le Studio mesure sa note (base_freq), le cale au
                budget exact du sampler — 6,00 s stéréo 44,1 kHz — puis fabrique le .aif au
                format des patches officiels.
              </p>
            </div>
          ) : (
            <div className="space-y-4 p-5">
              {/* Identité du patch */}
              <div className="rounded-xl border border-(--line) bg-(--paper) p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Music className="h-4 w-4 text-(--focus)" />
                  <span className="font-mono text-xs font-semibold text-(--ink)">
                    Patch sampler
                  </span>
                </div>
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-wide text-(--text-2)">
                    Nom affiché sur la machine
                  </span>
                  <input
                    type="text"
                    value={patchName}
                    onChange={(e) => setPatchName(e.target.value.slice(0, 32))}
                    placeholder="mon patch"
                    className="w-full rounded-lg border border-(--line) bg-(--panel) px-3 py-1.5 font-mono text-xs text-(--ink) focus:border-(--focus) focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="rounded-lg border border-(--line) bg-(--panel) p-2">
                    <p className="font-mono text-[9px] uppercase tracking-wide text-(--text-2)">
                      Son source
                    </p>
                    <p className="truncate text-xs text-(--ink)" title={selected.name}>
                      {selected.name}
                    </p>
                  </div>
                  <div className="rounded-lg border border-(--line) bg-(--panel) p-2">
                    <p className="font-mono text-[9px] uppercase tracking-wide text-(--text-2)">
                      Note mesurée
                    </p>
                    <p className="text-xs text-(--ink)">
                      {measuring ? (
                        <span className="text-(--text-2)">mesure…</span>
                      ) : noteInfo ? (
                        <>
                          {noteInfo.fullNote}
                          <span className="ml-1 font-mono text-[10px] text-(--text-2)">
                            {Math.round(baseFreq!)} Hz
                          </span>
                        </>
                      ) : (
                        <span className="text-(--text-2)">C4 par défaut</span>
                      )}
                    </p>
                  </div>
                  <div className="rounded-lg border border-(--line) bg-(--panel) p-2">
                    <p className="font-mono text-[9px] uppercase tracking-wide text-(--text-2)">
                      Budget 6 s
                    </p>
                    <p className="text-xs text-(--ink)">
                      {fitStatus === 'idle' ? '—' : fitStatus === 'tronque' ? 'tronqué à 6 s' : fitStatus === 'complet' ? 'complété au silence' : 'exact'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-(--line) bg-(--panel) p-2">
                    <p className="font-mono text-[9px] uppercase tracking-wide text-(--text-2)">
                      Format
                    </p>
                    <p className="text-xs text-(--ink)">AIFC · stéréo · 16 bits</p>
                  </div>
                </div>
                {/* Réglages usine, lisibles : l'enveloppe reprise d'un patch officiel. */}
                <div className="flex items-center justify-between rounded-lg border border-(--line) bg-(--panel) px-3 py-2">
                  <span className="flex items-center gap-1.5 font-mono text-[10px] text-(--text-2)">
                    <Activity className="h-3 w-3" />
                    Enveloppe et encodeurs : réglages usine du sampler
                  </span>
                  <button
                    onClick={previewPatch}
                    className="flex items-center gap-1.5 rounded border border-(--control) bg-(--rail) px-2.5 py-1 font-mono text-[10px] text-(--ink) transition hover:bg-(--focus) hover:text-(--text-inv)"
                    title="Écouter le patch tel qu'il sera fabriqué (6 s stéréo)"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Écouter le patch
                  </button>
                </div>
                {/* Le clavier de la machine joue le patch, comme sur la OP-1. */}
                <p
                  className={`font-mono text-[10px] ${
                    /MIDI :/.test(midiStatus) ? 'text-(--focus)' : 'text-(--text-2)'
                  }`}
                >
                  {/MIDI :/.test(midiStatus)
                    ? `${midiStatus} — les touches de la machine jouent le patch à la hauteur (base ${noteInfo?.fullNote ?? 'C4'})`
                    : `○ ${midiStatus}`}
                </p>
              </div>

              {/* Actions */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <button
                  onClick={() => void handleDownload()}
                  disabled={building || measuring}
                  className="flex items-center justify-center gap-2 rounded-lg border border-(--line) bg-(--panel) px-4 py-2.5 font-mono text-xs text-(--ink) transition hover:bg-(--rail) disabled:opacity-40"
                  title="Fabriquer le .aif et le télécharger"
                >
                  <Download className="h-3.5 w-3.5" />
                  Fabriquer le .aif
                </button>
                <button
                  onClick={() => void handleSaveToLibrary()}
                  disabled={building || saving || measuring || !isDesktop()}
                  className="flex items-center justify-center gap-2 rounded-lg border border-(--line) bg-(--panel) px-4 py-2.5 font-mono text-xs text-(--ink) transition hover:bg-(--rail) disabled:opacity-40"
                  title={`Enregistrer dans ${SYNTH_PATCHES_DIR}`}
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? 'enregistrement…' : 'Enregistrer dans la bibliothèque'}
                </button>
                <button
                  onClick={() => void handleSendBuilt()}
                  disabled={building || sendingFile !== null || measuring || !machineConnected}
                  className={`flex items-center justify-center gap-2 rounded-lg border px-4 py-2.5 font-mono text-xs transition disabled:opacity-40 ${
                    machineConnected
                      ? 'border-(--hw)/40 bg-(--hw-surface) text-(--hw) hover:bg-(--hw) hover:text-(--text-inv)'
                      : 'border-(--line) bg-(--panel) text-(--text-2)'
                  }`}
                  title={
                    machineConnected
                      ? 'Envoyer le patch dans synth/ de la machine'
                      : 'Branche la OP-1 (mode disque) pour envoyer'
                  }
                >
                  {machineConnected ? <Send className="h-3.5 w-3.5" /> : <Usb className="h-3.5 w-3.5" />}
                  {sendingFile === 'fabrique' ? 'envoi…' : 'Envoyer sur la machine'}
                </button>
              </div>

              <p className="font-mono text-[10px] leading-relaxed text-(--text-2)">
                Le .aif embarque le JSON du patch (chunk APPL « op-1 ») : note mesurée en
                base_freq, enveloppe et encodeurs aux réglages usine, 6,00 s stéréo 44,1 kHz
                — identique aux patches officiels aeoner.
              </p>
            </div>
          )}
        </div>

        {/* ============ DROITE : patches existants ============ */}
        <KitBrowserColumn
          packs={patchFiles}
          covers={{}}
          previewing={previewingPatch}
          onPreview={(rel) => void handlePreviewExisting(rel)}
          onSend={machineConnected ? (rel) => void handleSendExisting(rel) : null}
          sending={sendingFile}
          machineConnected={machineConnected}
          titleLabel="Patches synth"
          nameOf={synthPatchNameOf}
          previewHint="Écouter ce patch (6 s)"
          sendHint="Envoyer ce patch sur la machine OP-1 (synth/)"
        />
      </div>
    </Modal>
  );
};
