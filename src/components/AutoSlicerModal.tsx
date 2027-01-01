import React, { useState, useEffect, useRef } from 'react';
import { Scissors, Download, Play, Trash2, Sparkles, Layers, FolderPlus, Check } from 'lucide-react';
import { Modal } from './Modal';
import { SampleItem, SliceRegion, SampleType } from '../types/sample';
import { planOneShots, validatedFrameRegions, type OneShotOptions } from '../services/oneShotPlan';
import type { SampleAudioResolver } from '../services/sampleAudioResolver';
import { toast } from '../stores/toastStore';
import { audioEngine } from '../services/audioEngine';
import { useAudition } from '../stores/transportStore';
import { exportSlicesZip, triggerFileDownload, audioBufferToWavBlob } from '../services/audioConverter';

interface AutoSlicerModalProps {
  sample: SampleItem;
  resolveAudio?: SampleAudioResolver;
  isOpen: boolean;
  onClose: () => void;
  onUpdateSampleSlices: (sampleId: string, slices: SliceRegion[]) => void;
  onExtractSlicesToLibrary: (newSamples: SampleItem[]) => void;
}

const PAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I'];

export const AutoSlicerModal: React.FC<AutoSlicerModalProps> = ({
  sample: sourceSample,
  resolveAudio,
  isOpen,
  onClose,
  onUpdateSampleSlices,
  onExtractSlicesToLibrary,
}) => {
  const [resolved,setResolved]=useState<SampleItem|null>(null);
  const [loading,setLoading]=useState(false);
  const [loadError,setLoadError]=useState<string|null>(null);
  const sample=sourceSample.audioBuffer?sourceSample:resolved?.id===sourceSample.id?resolved:sourceSample;
  useEffect(()=>{let current=true;setResolved(null);setLoadError(null);setLoading(false);
    if(isOpen&&!sourceSample.audioBuffer&&resolveAudio){setLoading(true);void resolveAudio(sourceSample).then(s=>{if(current)setResolved(s);}).catch(e=>{if(current)setLoadError(e instanceof Error?e.message:String(e));}).finally(()=>{if(current)setLoading(false);});}
    return()=>{current=false;};
  },[sourceSample.id,sourceSample.audioBuffer,isOpen,resolveAudio]);
  const previewTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(previewTimer.current)clearTimeout(previewTimer.current);},[]);
  const [sensitivity, setSensitivity] = useState<number>(0.6);
  const [minDurationMs, setMinDurationMs] = useState<number>(100);
  const [silenceThresholdDb, setSilenceThresholdDb] = useState<number>(-38);
  const [lastPlanSettings,setLastPlanSettings]=useState<OneShotOptions|undefined>(undefined);
  const [notice,setNotice] = useState<string[]>([]);
  const [slices, setSlices] = useState<SliceRegion[]>(sample.slices || []);
  const [activePlayingSliceId, setActivePlayingSliceId] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [extractedSuccess, setExtractedSuccess] = useState<boolean>(false);

  // Sync slices when sample changes
  useEffect(() => {
    if (sample.slices && sample.slices.length > 0) {
      setSlices(sample.slices);setLastPlanSettings(undefined);setNotice(["Découpes enregistrées : vérifier les bornes avant export."]);
    } else if (sample.audioBuffer) {
      const auto = planOneShots(sample.audioBuffer, {
        sensitivity,
        minSliceDurationMs: minDurationMs,
        silenceThresholdDb,
      });
      setSlices(auto.regions);setLastPlanSettings(auto.settings);setNotice(auto.warnings);
    } else { setSlices([]); setNotice([]); }
  }, [sample]);

  // Recalculate auto slices on parameter change
  const handleRecalculateSlices = () => {
    if (!sample.audioBuffer) return;
    const detected = planOneShots(sample.audioBuffer, {
      sensitivity,
      minSliceDurationMs: minDurationMs,
      silenceThresholdDb,
    });
    setSlices(detected.regions);setLastPlanSettings(detected.settings);setNotice(detected.warnings);
  };

  // Play specific slice
  const handlePlaySlice = (slice: SliceRegion) => {
    if (!sample.audioBuffer) return;
    setActivePlayingSliceId(slice.id);
    audioEngine.play(sample.audioBuffer, sample.id, {
      startSec: slice.startSec,
      endSec: slice.endSec, loop:false, reverse:false, pitchSemitones:0, loudnessGainDb:0,
    });

    const durationMs = (slice.endSec - slice.startSec) * 1000;
    if(previewTimer.current)clearTimeout(previewTimer.current);
    previewTimer.current=setTimeout(() => {
      setActivePlayingSliceId((curr) => (curr === slice.id ? null : curr));
    }, durationMs);
  };

  // Play/pause entire sample
  const handleTogglePlayFull = () => {
    if (!sample.audioBuffer) return;
    if (audioEngine.getState().isPlaying) {
      audioEngine.pause();
    } else {
      audioEngine.play(sample.audioBuffer, sample.id, {loop:false,reverse:false,pitchSemitones:0,loudnessGainDb:0});
    }
  };

  // Space plays the whole sample; it goes through the shared transport so the
  // app-level shortcut and this window never fire together.
  useAudition('Découpe', handleTogglePlayFull, isOpen);

  // Keyboard trigger MPC pads (1-8, Q-I)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTextInput =
        (target instanceof HTMLInputElement &&
          target.type !== 'range' &&
          target.type !== 'checkbox' &&
          target.type !== 'radio') ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;

      if (isTextInput) return;

      const keyUpper = e.key.toUpperCase();
      const padIdx = PAD_KEYS.indexOf(keyUpper);
      if (padIdx !== -1 && padIdx < slices.length) {
        e.preventDefault();
        handlePlaySlice(slices[padIdx]);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [isOpen, slices, sample]);

  // Save Slices to Sample
  const handleSaveSlices = () => {
    if(sample.audioBuffer && slices.length){try{validatedFrameRegions(sample.audioBuffer,slices);}catch(error){toast.error(String(error));return;}}
    onUpdateSampleSlices(sample.id, slices);
    onClose();
  };

  // 1-Click Extract Slices to New Library Samples
  const handleExtractToLibrary = () => {
    if (!sample.audioBuffer) return;
    const source=sample.audioBuffer;
    const newItems: SampleItem[] = [];
    try {
      const regions=validatedFrameRegions(source,slices);
      for(const [idx,{slice,start,end}] of regions.entries()){
        const audioBuffer=audioEngine.getAudioContext().createBuffer(source.numberOfChannels,end-start,source.sampleRate);
        for(let c=0;c<source.numberOfChannels;c++)audioBuffer.copyToChannel(source.getChannelData(c).subarray(start,end),c);
        const wavBlob=audioBufferToWavBlob(audioBuffer,{bitDepth:32,preservePcm:true});
        const name=`${sample.name}_Hit_${String(idx+1).padStart(2,'0')}`;
        newItems.push({...sample,id:`extracted-${sample.id}-${start}-${end}-${Date.now().toString(36)}`,name,originalFileName:`${name}.wav`,format:'wav',size:wavBlob.size,duration:audioBuffer.duration,sampleRate:source.sampleRate,bitDepth:32,channels:source.numberOfChannels,type:slice.detectedType??'other',category:'one-shot',isLoop:false,bpm:undefined,key:undefined,musicalMode:undefined,confidence:undefined,pitchHz:undefined,loopBars:undefined,isMultiSound:false,genre:'Universal / Multi-Genre',lufs:0,loudnessGainDb:0,measurementsAvailable:false,ep133Slot:undefined,tags:['sliced-one-shot','à vérifier'],folderId:'',folderPath:'',diskPath:undefined,sliceOrigin:{sourceId:sample.id,sourceName:sample.originalFileName,startFrame:start,endFrameExclusive:end,sampleRate:source.sampleRate},favorite:false,rating:0,spectralCentroid:0,dynamicRangeDb:0,peakDb:0,rmsDb:0,zeroCrossingRate:0,slices:[],blobUrl:URL.createObjectURL(wavBlob),audioBuffer,dateAdded:Date.now()});
      }
    } catch(error){for(const item of newItems)URL.revokeObjectURL(item.blobUrl);toast.error(error instanceof Error?error.message:String(error));return;}
    onExtractSlicesToLibrary(newItems);
    setExtractedSuccess(true);
    setTimeout(() => {
      setExtractedSuccess(false);
      onClose();
    }, 1200);
  };

  // 1-Click Export Slices to ZIP Archive
  const handleExportZip = async () => {
    if (!sample.audioBuffer) return;
    try {
      setIsExportingZip(true);
      const zipBlob = await exportSlicesZip(sample, slices,lastPlanSettings);
      triggerFileDownload(zipBlob, `${sample.name}_Slices_Pack.zip`);
    } catch (err) {
      toast.error(err instanceof Error?err.message:'Export impossible.');
    } finally {
      setIsExportingZip(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="xl"
      accent='var(--focus)'
      icon={<Scissors className="h-5 w-5" />}
      title="Assistant découpe — candidats one-shots"
      subtitle={`${sample.name} • ${sample.audioBuffer?.duration.toFixed(2) ?? "—"}s • ${sample.audioBuffer?.numberOfChannels ?? "—"} canal(aux) PCM`}
      bodyClassName="flex flex-col overflow-hidden"
      headerRight={
        <span className="rounded border border-(--focus)/30 bg-(--sel)/15 px-2 py-0.5 font-mono text-[10px] text-(--focus)">
          {slices.length} slices
        </span>
      }
    >
        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Slicer Settings Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-(--panel) p-4 rounded-xl border border-(--line)">
            {/* Sensitivity */}
            <div>
              <div className="flex justify-between text-xs font-semibold text-(--ink) mb-1.5 font-mono">
                <span>Sensibilité d'Attaque (Transient)</span>
                <span className="text-(--focus)">{(sensitivity * 100).toFixed(0)}%</span>
              </div>
              <input
                id="slicer-sensitivity-range"
                type="range"
                min="0.1"
                max="1.0"
                step="0.05"
                value={sensitivity}
                onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                onMouseUp={handleRecalculateSlices}
                className="w-full h-1 bg-(--rail) rounded-lg cursor-pointer"
              />
            </div>

            {/* Min Duration */}
            <div>
              <div className="flex justify-between text-xs font-semibold text-(--ink) mb-1.5 font-mono">
                <span>Durée Minimale par Son</span>
                <span className="text-(--focus)">{minDurationMs} ms</span>
              </div>
              <input
                id="slicer-min-duration-range"
                type="range"
                min="30"
                max="500"
                step="10"
                value={minDurationMs}
                onChange={(e) => setMinDurationMs(parseInt(e.target.value))}
                onMouseUp={handleRecalculateSlices}
                className="w-full h-1 bg-(--rail) rounded-lg cursor-pointer"
              />
            </div>

            {/* Silence Gate */}
            <div>
              <div className="flex justify-between text-xs font-semibold text-(--ink) mb-1.5 font-mono">
                <span>Seuil de Silence (Gate)</span>
                <span className="text-(--focus)">{silenceThresholdDb} dB</span>
              </div>
              <input
                id="slicer-silence-range"
                type="range"
                min="-60"
                max="-18"
                step="2"
                value={silenceThresholdDb}
                onChange={(e) => setSilenceThresholdDb(parseInt(e.target.value))}
                onMouseUp={handleRecalculateSlices}
                className="w-full h-1 bg-(--rail) rounded-lg cursor-pointer"
              />
            </div>
          </div>

          <div role="status" className="text-xs text-(--text-2)">{loading&&<p>Chargement du son sélectionné…</p>}{loadError&&<p className="text-(--error)">{loadError}</p>}{!sample.audioBuffer&&!loading&&!loadError&&<p>PCM indisponible.</p>}Candidats à écouter et vérifier. Aucun classement automatique ; copie PCM intacte, aucun fichier source modifié.{notice.map((msg,i)=><p key={i} className="text-(--warning)">{msg}</p>)}</div>
          {/* 16-Pad MPC Drum Grid Visual Trigger */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-(--text-2) font-mono flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-(--focus)" />
                <span>Pad Sampler / Clavier Virtuel (Touches 1-8 / Q-I)</span>
              </span>
              <span className="text-[11px] text-(--text-2) font-mono">
                Cliquez ou tapez au clavier pour jouer chaque son en direct
              </span>
            </div>

            <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
              {slices.slice(0, 16).map((slice, idx) => {
                const isPlaying = activePlayingSliceId === slice.id;
                const shortcut = PAD_KEYS[idx] || '';

                return (
                  <button
                    key={slice.id}
                    id={`mpc-pad-${slice.id}`}
                    onClick={() => handlePlaySlice(slice)}
                    className={`h-20 rounded-xl p-2.5 flex flex-col justify-between items-start border transition-all text-left relative overflow-hidden ${
                      isPlaying
                        ? 'bg-(--focus) text-(--text-inv) border-(--focus) font-bold shadow-md'
                        : 'bg-(--panel) hover:bg-(--rail) text-(--ink) border-(--line)'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-mono font-bold bg-(--paper) text-(--text-2) border border-(--line)">
                        {shortcut}
                      </span>
                    </div>

                    <div className="w-full">
                      <div className="text-xs font-bold font-mono truncate">{slice.label}</div>
                      <div className="text-[10px] opacity-75 font-mono">
                        {((slice.endSec - slice.startSec) * 1000).toFixed(0)}ms
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Slices List Table */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-(--text-2) font-mono">
                Liste Détaillée des Morceaux Découpés
              </span>
              <button
                id="recalc-slices-btn"
                disabled={!sample.audioBuffer || loading}
                onClick={handleRecalculateSlices}
                className="flex items-center gap-1 text-xs text-(--focus) hover:text-(--focus) font-semibold transition font-mono"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Recalculer la Découpe</span>
              </button>
            </div>

            <div className="bg-(--panel) rounded-xl border border-(--line) overflow-hidden divide-y divide-(--line) max-h-56 overflow-y-auto">
              {slices.map((slice) => (
                <div
                  key={slice.id}
                  className="flex items-center justify-between px-4 py-2.5 hover:bg-(--panel) transition"
                >
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => handlePlaySlice(slice)}
                      className="w-7 h-7 rounded-lg bg-(--sel)/15 hover:bg-(--sel)/25 text-(--focus) border border-(--focus)/30 flex items-center justify-center transition"
                    >
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    </button>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: slice.color }}
                    />
                    <input
                      type="text"
                      value={slice.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSlices((prev) =>
                          prev.map((s) => (s.id === slice.id ? { ...s, label: val } : s))
                        );
                      }}
                      className="bg-(--panel) text-xs font-bold text-(--ink) px-2 py-1 rounded border border-(--line) focus:outline-none focus:border-(--focus) font-mono w-32"
                    />
                    <span className="text-xs font-mono text-(--text-2)">
                      {slice.startSec.toFixed(3)}s → {slice.endSec.toFixed(3)}s (
                      {((slice.endSec - slice.startSec) * 1000).toFixed(0)}ms)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      value={slice.detectedType || 'other'}
                      onChange={(e) => {
                        const t = e.target.value as SampleType;
                        setSlices((prev) =>
                          prev.map((s) => (s.id === slice.id ? { ...s, detectedType: t } : s))
                        );
                      }}
                      className="bg-(--panel) text-[11px] text-(--ink) px-2 py-1 rounded border border-(--line) focus:outline-none font-mono"
                    >
                      <option value="other">À vérifier</option>
                      <option value="kick">Kick</option>
                      <option value="snare">Snare</option>
                      <option value="hihat">HiHat</option>
                      <option value="clap">Clap</option>
                      <option value="percussion">Percussion</option>
                      <option value="808">808 / Sub</option>
                      <option value="vocal">Vocal</option>
                      <option value="fx">FX</option>
                    </select>

                    <button
                      onClick={() => {
                        setSlices((prev) => prev.filter((s) => s.id !== slice.id));
                      }}
                      className="p-1 rounded text-(--text-2) hover:text-(--error) hover:bg-(--rail) transition"
                      title="Supprimer cette découpe"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Modal Footer Actions */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-(--line) bg-(--panel)">
          <div className="flex items-center gap-2">
            <button
              id="export-zip-btn"
              onClick={handleExportZip}
              disabled={isExportingZip || !slices.length || !sample.audioBuffer}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-(--panel) hover:bg-(--rail) text-(--ink) border border-(--line) text-xs font-bold transition disabled:opacity-50 font-mono"
            >
              <Download className="w-3.5 h-3.5 text-(--focus)" />
              <span>{isExportingZip ? 'Génération ZIP...' : 'Télécharger ZIP (WAV 32f + manifeste)'}</span>
            </button>

            <button
              id="extract-library-btn"
              onClick={handleExtractToLibrary}
              disabled={extractedSuccess || !slices.length || !sample.audioBuffer}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-(--focus)/15 hover:bg-(--focus)/25 text-(--focus) border border-(--focus)/30 text-xs font-bold transition font-mono"
            >
              {extractedSuccess ? <Check className="w-3.5 h-3.5 text-(--focus)" /> : <FolderPlus className="w-3.5 h-3.5 text-(--focus)" />}
              <span>{extractedSuccess ? 'Échantillons Ajoutés !' : 'Extraire en session (sans écriture disque)'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              id="cancel-slicer-btn"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-(--text-2) hover:text-(--ink) transition font-mono"
            >
              Annuler
            </button>
            <button
              id="apply-slices-btn"
              onClick={handleSaveSlices}
              className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-(--focus) hover:opacity-90 text-(--text-inv) font-bold text-xs shadow-md transition font-mono"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Appliquer les Découpes</span>
            </button>
          </div>
        </div>
    </Modal>
  );
};
