/**
 * Studio Synth — fenêtre jumelle du Studio Kits (drum), le même esprit en
 * trois colonnes (DA 7.5/7.6) :
 *
 *   gauche  — la base de sons : recherche, écoute rapide, un clic choisit ;
 *   milieu  — l'éditeur du patch : mesure de la note (base_freq), budget
 *             6 s mono maximum, nom, fabrication .aif, envoi machine ;
 *   droite  — les patches existants : aeoner et fabrications maison,
 *             écoute et envoi d'un geste.
 *
 * Fabrication OP-1 Original AIFF PCM mono ; Field seulement en catalogue/écoute.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Music,
  Play,
  Square,
  Waves,
  Download,
  Save,
  Send,
  Activity,
  Usb,
} from 'lucide-react';
import { Modal } from './Modal';
import { StudioSampleExplorer } from './StudioSampleExplorer';
import { KitBrowserColumn } from './KitBrowserColumn';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import type { SampleItem } from '../types/sample';
import { audioEngine } from '../services/audioEngine';
import { detectPitchAndKey, frequencyToNote } from '../services/audioAnalyzer';
import { toast } from '../stores/toastStore';
import { Op1StorageReserve } from './Op1StorageReserve';
import { useOp1Store } from '../stores/op1Store';
import { desktopFS, isDesktop } from '../services/desktopBridge';
import { useMidiInput } from '../hooks/useMidiInput';
import { PlayInputControls } from './PlayInputControls';
import { EngineKeyboard } from './EngineKeyboard';
import { DEFAULT_OCTAVE } from '../services/playableKeys';
import { triggerFileDownload } from '../services/audioConverter';
import {
  fitSynthFrames,
} from '../services/op1SynthPatch';
import { encodeOp1SamplerPatch, writeOp1Aiff, sanitizeOp1Name, OP1_SAMPLE_RATE, OP1_MAX_SAMPLER_SEC } from '../services/hardware/op1og';
import {
  requireOriginalSampler,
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
  libraryRoot?: string|null;
  resolveAudio: SampleAudioResolver;
}

const budgetSeconds = OP1_MAX_SAMPLER_SEC;

/** Numéro MIDI d'une fréquence (la note mesurée, en notation machine). */
const midiOfFreq = (freq: number): number => 69 + 12 * Math.log2(freq / 440);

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
  libraryRoot,
  resolveAudio,
}) => {
  // ---- gauche : base de sons ---------------------------------------------
  const originalMeta=useRef<Record<string,unknown>|null>(null);
  const loadRequest=useRef(0);
  const [loadedRel,setLoadedRel]=useState<string|null>(null);
  const [dirty,setDirty]=useState(false);
  const [selected, setSelected] = useState<SampleItem | null>(null);
  const [auditioningId, setAuditioningId] = useState<string | null>(null);

  // ---- milieu : éditeur de patch ------------------------------------------
  const [patchName, setPatchName] = useState('');
  const [baseFreq, setBaseFreq] = useState<number | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [fitStatus, setFitStatus] = useState<'idle' | 'tronque' | 'complet' | 'exact'>('idle');
  const fittedRef = useRef<{ left: Float32Array; right: Float32Array } | null>(null);
  const patchBufferRef = useRef<AudioBuffer | null>(null);
  const owners = useRef(new Map<number,number>());
  const [heldNotes,setHeldNotes] = useState<ReadonlySet<number>>(new Set());
  const [octave,setOctave] = useState(DEFAULT_OCTAVE);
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
    void listSynthPatches().then(setPatchFiles).catch(error=>toast.error(`Liste des patches : ${String(error)}`));
  }, [isOpen]);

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
      if(dirty && !window.confirm("Abandonner les modifications non enregistrées ?"))return;
      const request=++loadRequest.current;originalMeta.current=null;setLoadedRel(null);setDirty(true);
      setSelected(sample);
      setPatchName(sample.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 24));
      setBaseFreq(null);
      setFitStatus('idle');
      fittedRef.current = null;
      patchBufferRef.current = null;
      setMeasuring(true);
      try {
        const resolved = await resolveAudio(sample);
        if(request!==loadRequest.current)return;
        audioEngine.play(resolved.audioBuffer, sample.id);
        setAuditioningId(sample.id);

        const pitch = detectPitchAndKey(resolved.audioBuffer);
        setBaseFreq(pitch?.pitchHz ?? null);
        if(!pitch?.pitchHz)toast.error("Note indéterminée : renseignez la fréquence de référence avant export.");

        const fitted = fitSynthFrames(resolved.audioBuffer);
        const frames=Math.min(OP1_SAMPLE_RATE*OP1_MAX_SAMPLER_SEC,Math.max(1,Math.round(resolved.audioBuffer.duration*OP1_SAMPLE_RATE)));
        const mono=Float32Array.from(fitted.left.subarray(0,frames),(v,i)=>(v+fitted.right[i])/2);
        if(!mono.some(v=>Math.abs(v)>1/32768))throw new Error('Signal mono silencieux');
        fittedRef.current={left:mono,right:mono};
        const patchBuffer = audioEngine.getAudioContext().createBuffer(1, mono.length, OP1_SAMPLE_RATE);
        patchBuffer.copyToChannel(mono,0);
        patchBufferRef.current=patchBuffer;
        const srcSeconds = resolved.audioBuffer.length / resolved.audioBuffer.sampleRate;
        setFitStatus(srcSeconds > budgetSeconds + 0.01 ? 'tronque' : 'exact');
      } catch {
        toast.error('Mesure impossible : ' + sample.name);
      } finally {
        if(request===loadRequest.current)setMeasuring(false);
      }
    },
    [resolveAudio,dirty]
  );

  /** Écoute le patch tel qu'il sera fabriqué (6 s mono 44,1 kHz). */
  const previewPatch = useCallback(() => {
    if (!patchBufferRef.current) return;
    audioEngine.play(patchBufferRef.current, 'synth-patch-preview', {loop:false,reverse:false,pitchSemitones:0,loudnessGainDb:0});
    setAuditioningId('patch-preview');
  }, []);

  /** Fabrique un AIFF mono OG d’au plus 6 s. */
  const buildPatchBuffer = useCallback(async (): Promise<ArrayBuffer | null> => {
    if (!fittedRef.current || !baseFreq || !Number.isFinite(baseFreq) || baseFreq < 20 || baseFreq > 8000) {
      toast.error('Choisissez un son : la mesure et le calage 6 s manquent.');
      return null;
    }
    setBuilding(true);
    try {
      const mono=fittedRef.current.left;
      const buf=audioEngine.getAudioContext().createBuffer(1,mono.length,OP1_SAMPLE_RATE);buf.copyToChannel(mono,0);
      const blob=originalMeta.current ? writeOp1Aiff(mono,{...originalMeta.current,name:sanitizeOp1Name(patchName),base_freq:baseFreq}) : encodeOp1SamplerPatch(buf,{name:patchName,baseFreq});
      requireOriginalSampler(await blob.arrayBuffer());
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
      setDirty(false);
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
      const status = await useOp1Store.getState().refresh();
      if (!status.root) throw new Error('Volume OP-1 ambigu ou absent.');
      const res = await bridge.sendSynthPatch({ target:'op-1-original', expectedRoot:status.root, fileName, aif });
      void useOp1Store.getState().refresh();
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

  const handleLoadExisting=async(rel:string)=>{
    if(dirty&&!window.confirm('Abandonner les modifications non enregistrées ?'))return;
    const request=++loadRequest.current;setMeasuring(true);
    try {
      if(!isDesktop())throw new Error('Dossier local indisponible');
      const bytes=await desktopFS().readFile(rel,libraryRoot??undefined);
      const {header,decoded:audio}=requireOriginalSampler(bytes);
      const meta=header.json!;
      if(request!==loadRequest.current)return;
      audioEngine.stop();setPreviewingPatch(null);originalMeta.current=meta;
      const patchBuffer=audioEngine.getAudioContext().createBuffer(1,audio.left.length,OP1_SAMPLE_RATE);
      patchBuffer.copyToChannel(audio.left,0);patchBufferRef.current=patchBuffer;
      fittedRef.current={left:audio.left,right:audio.left};setPatchName(String(meta.name??synthPatchNameOf(rel)));setBaseFreq(Number(meta.base_freq));setFitStatus('exact');setLoadedRel(rel);setSelected({id:`patch:${rel}`,name:synthPatchNameOf(rel)} as SampleItem);setDirty(false);
    } catch(error){if(request===loadRequest.current)toast.error(`Chargement refusé : ${error instanceof Error?error.message:String(error)}`);}
    finally{if(request===loadRequest.current)setMeasuring(false);}
  };

  const noteInfo = baseFreq ? frequencyToNote(baseFreq) : null;

  // PC, souris et MIDI partagent le même sampler mono et les mêmes
  // contrôles ; au dernier relâchement le son correspondant est arrêté.
  const pressNote = (note:number, velocity?:number) => {
    const buffer=patchBufferRef.current;
    if(!buffer||!baseFreq||measuring)return;
    const count=owners.current.get(note)??0;
    owners.current.set(note,count+1);
    setHeldNotes(new Set(owners.current.keys()));
    if(count) return;
    const pitchSemitones=note-midiOfFreq(baseFreq);
    audioEngine.play(buffer,`synth-midi:${note}`,{pitchSemitones,loop:false,reverse:false,loudnessGainDb:0,velocity});
  };
  const releaseNote = (note:number) => {
    const count=owners.current.get(note)??0;
    if(count>1){owners.current.set(note,count-1);return;}
    owners.current.delete(note);
    setHeldNotes(new Set(owners.current.keys()));
    if(audioEngine.getState().sampleId===`synth-midi:${note}`)audioEngine.stop();
  };
  const midiStatus=useMidiInput(isOpen,pressNote,releaseNote);
  useEffect(()=>{
    if(!isOpen)return;
    return ()=>{
      owners.current.clear();
      if(audioEngine.getState?.().sampleId?.startsWith('synth-midi:'))audioEngine.stop();
      setHeldNotes(new Set());
    };
  },[isOpen]);

  return (
    <Modal
      open={isOpen}
      onClose={()=>{if(!dirty||window.confirm("Abandonner les modifications non enregistrées ?")){loadRequest.current++;onClose();}}}
      size="full"
      accent="var(--hw)"
      icon={<Waves className="h-5 w-5" />}
      title="Studio Synth OP-1"
      subtitle="OP-1 Original · sampler mono, 44,1 kHz, maximum 6 s"
      bodyClassName="flex flex-col overflow-hidden"
    >
      <div className="flex flex-1 overflow-hidden">
        <StudioSampleExplorer samples={availableSamples} selectedId={selected?.id} onSelect={s=>void chooseSample(s)} onPreview={s=>void audition(s)}/>

        {/* ============ MILIEU : éditeur du patch ============ */}
        <div className="flex min-w-0 flex-1 flex-col overflow-y-auto">
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <Waves className="h-10 w-10 text-(--text-2)" />
              <p className="max-w-md font-mono text-xs leading-relaxed text-(--text-2)">
                Choisissez un son à gauche : le Studio mesure sa note (base_freq), le cale au
                budget exact du sampler — 6 s maximum mono 44,1 kHz — puis fabrique le .aif au
                format OP-1 Original.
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
                    onChange={(e) => {setPatchName(e.target.value.slice(0, 24));setDirty(true);}}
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
                        <span className="text-(--text-2)">Fréquence à renseigner</span>
                      )}
                    </p>
                    <input type="number" aria-label="Fréquence de référence (Hz)" min="20" max="8000" step="0.01" value={baseFreq??''} onChange={e=>{setBaseFreq(e.target.value===''?null:Number(e.target.value));setDirty(true);}} className="w-full text-xs bg-(--rail) border border-(--line)"/>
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
                    <p className="text-xs text-(--ink)">AIFF · mono · 16 bits</p>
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
                    title="Écouter le patch tel qu'il sera fabriqué (6 s mono)"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    Écouter le patch
                  </button>
                </div>
                <PlayInputControls midi={midiStatus}/>
                {!measuring && baseFreq && patchBufferRef.current && (
                  <EngineKeyboard heldNotes={heldNotes} onPress={pressNote} onRelease={releaseNote}
                    octave={octave} onOctaveChange={setOctave} midiStatus={midiStatus.status}/>
                )}
                <p className="font-mono text-[10px] text-(--text-2)">Aperçu sampler mono : transposition par rapport à la fréquence de référence, une voix à la fois.</p>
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
                base_freq, enveloppe et encodeurs aux réglages usine, 6 s maximum mono 44,1 kHz
                — format OP-1 Original. Les formats Field sont conservés sans conversion.
              </p>
            </div>
          )}
        </div>

        {/* ============ DROITE : patches existants ============ */}
        <KitBrowserColumn
          packs={patchFiles}
          covers={{}}
          selected={loadedRel} loading={measuring} onLoad={rel=>void handleLoadExisting(rel)}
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
      <Op1StorageReserve />
    </Modal>
  );
};
