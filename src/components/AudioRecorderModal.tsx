import { gainToTarget } from '../services/audioTargets';
import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, Play, Pause, Check } from 'lucide-react';
import { AudioDeviceControls } from './AudioDeviceControls';
import { audioInputError, studioInputConstraints, useAudioRouting } from '../services/audioRouting';
import { Modal } from './Modal';
import { SampleItem } from '../types/sample';
import { audioEngine } from '../services/audioEngine';
import { useAudition } from '../stores/transportStore';
import {
  calculateAudioMetrics,
  classifySample,
  detectAutoSlices,
  detectBpm,
  detectPitchAndKey,
  detectLoopVsOneShot,
  classifyGenre,
  assignEp133Slot,
} from '../services/audioAnalyzer';
import { audioBufferToWavBlob } from '../services/audioConverter';

interface AudioRecorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveRecordedSample: (newSample: SampleItem) => void;
}

export const AudioRecorderModal: React.FC<AudioRecorderModalProps> = ({
  isOpen,
  onClose,
  onSaveRecordedSample,
}) => {
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [starting, setStarting] = useState(false);
  const [captureStatus, setCaptureStatus] = useState('');
  const inputId = useAudioRouting(s => s.inputId);
  const captureEpoch = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const [recordedBuffer, setRecordedBuffer] = useState<AudioBuffer | null>(null);
  const [recordingDuration, setRecordingDuration] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [sampleName, setSampleName] = useState<string>('Mic_Recording_01');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const clearCapture = () => {
    if (timerRef.current !== null) clearInterval(timerRef.current);
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    timerRef.current = null;
    animationFrameRef.current = null;
    sourceRef.current?.disconnect();
    sourceRef.current = null;
    analyserRef.current = null;
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!isOpen) return;
    return () => {
      ++captureEpoch.current;
      const recorder = mediaRecorderRef.current;
      if (recorder?.state === 'recording') recorder.stop();
      clearCapture();
      mediaRecorderRef.current = null;
      setStarting(false);
      setIsRecording(false);
      setRecordedBuffer(null);
      setRecordingDuration(0);
      setCaptureStatus('');
    };
  }, [isOpen]);

  const startRecording = async () => {
    const epoch = ++captureEpoch.current;
    setStarting(true);
    setRecordedBuffer(null);
    setCaptureStatus('Ouverture de l’entrée audio…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia(studioInputConstraints(inputId));
      if (epoch !== captureEpoch.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('Entrée sans piste audio');
      setCaptureStatus(`Entrée active : ${track.label || 'nom non fourni'}`);
      const ctx = audioEngine.getAudioContext();
      const source = ctx.createMediaStreamSource(stream);
      sourceRef.current = source;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks: Blob[] = [];
      let interrupted = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        if (epoch !== captureEpoch.current) return;
        clearCapture();
        setIsRecording(false);
        setStarting(true); // no new take until this one finishes decoding
        if (!interrupted) setCaptureStatus('Capture terminée — décodage…');
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
          if (epoch !== captureEpoch.current) return;
          setRecordedBuffer(decoded);
          if (!interrupted) setCaptureStatus('Capture terminée.');
        } catch {
          if (epoch === captureEpoch.current) setCaptureStatus('Capture interrompue ou illisible.');
        } finally {
          if (epoch === captureEpoch.current) setStarting(false);
        }
      };
      const interrupt = () => {
        if (epoch !== captureEpoch.current) return;
        interrupted = true;
        setCaptureStatus('Entrée audio interrompue. Rebranchez-la ou choisissez « Défaut système ». La prise peut être partielle.');
        if (recorder.state === 'recording') recorder.stop();
      };
      track.addEventListener('ended', interrupt, { once: true });
      recorder.onerror = interrupt;
      recorder.start(100);
      setIsRecording(true);
      setRecordingDuration(0);
      const startTime = Date.now();
      timerRef.current = window.setInterval(() => {
        setRecordingDuration((Date.now() - startTime) / 1000);
      }, 100);
      drawLiveScope();
    } catch (error) {
      if (epoch === captureEpoch.current) {
        clearCapture();
        setCaptureStatus(audioInputError(error));
      }
    } finally {
      if (epoch === captureEpoch.current) setStarting(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
      setStarting(true);
    }
  };

  const drawLiveScope = () => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      animationFrameRef.current = requestAnimationFrame(render);
      analyser.getByteTimeDomainData(dataArray);

      // Écran de mesure DS 2.2 — couleurs réelles (le canvas ne résout pas var()).
      ctx.fillStyle = '#191F21';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.lineWidth = 2;
      ctx.strokeStyle = '#64D9BC';
      ctx.beginPath();

      const sliceWidth = (canvas.width * 1.0) / bufferLength;
      let x = 0;

      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0;
        const y = (v * canvas.height) / 2;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        x += sliceWidth;
      }

      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();
    };

    render();
  };

  const handlePlayPreview = () => {
    if (!recordedBuffer) return;
    if (isPlaying) {
      audioEngine.stop();
      setIsPlaying(false);
    } else {
      audioEngine.play(recordedBuffer, 'rec-preview');
      setIsPlaying(true);
      setTimeout(() => setIsPlaying(false), recordedBuffer.duration * 1000);
    }
  };

  // Space previews the take; while recording it does nothing, so a stray press
  // cannot cut a take short.
  useAudition('Enregistrement', handlePlayPreview, isOpen && !isRecording);

  const handleSaveToLibrary = () => {
    if (!recordedBuffer) return;

    const metrics = calculateAudioMetrics(recordedBuffer);
    const pitchKey = detectPitchAndKey(recordedBuffer);
    const loopAnalysis = detectLoopVsOneShot(recordedBuffer);
    const bpm = loopAnalysis.bpm || detectBpm(recordedBuffer);
    const slices = detectAutoSlices(recordedBuffer, { sensitivity: 0.5 });
    const classification = classifySample(recordedBuffer, sampleName, metrics, slices.length);
    const genre = classifyGenre(sampleName, bpm, loopAnalysis.isLoop, classification.type);
    const ep133Slot = assignEp133Slot(classification.type, loopAnalysis.isLoop, Math.floor(Math.random() * 80) + 1);

    const loudnessGainDb = gainToTarget(metrics.lufs, loopAnalysis.isLoop);

    // La prise telle quelle : ce qui est écouté, mesuré et enregistré est le même son (N80).
    const wavBlob = audioBufferToWavBlob(recordedBuffer, { bitDepth: 24, normalize: false, removeDc: false });

    const newSample: SampleItem = {
      id: `rec-${Date.now().toString(36)}`,
      name: sampleName,
      originalFileName: `${sampleName}.wav`,
      format: 'wav',
      size: wavBlob.size,
      duration: recordedBuffer.duration,
      sampleRate: recordedBuffer.sampleRate,
      bitDepth: 24,
      channels: recordedBuffer.numberOfChannels,
      bpm,
      key: pitchKey?.keyString,
      musicalMode: pitchKey?.mode,
      confidence: pitchKey?.confidence,
      pitchHz: pitchKey?.pitchHz,
      type: classification.type,
      category: loopAnalysis.isLoop ? 'loop' : 'one-shot',
      genre,
      isLoop: loopAnalysis.isLoop,
      loopBars: loopAnalysis.estimatedBars,
      lufs: metrics.lufs,
      loudnessGainDb,
      ep133Slot,
      tags: [...classification.tags, 'recorded', 'mic', genre.split(' ')[0]],
      folderId: 'f-drums',
      folderPath: '/Recorded Samples',
      favorite: false,
      rating: 0,
      spectralCentroid: metrics.spectralCentroid,
      dynamicRangeDb: metrics.dynamicRangeDb,
      peakDb: metrics.peakDb,
      rmsDb: metrics.rmsDb,
      zeroCrossingRate: metrics.zeroCrossingRate,
      slices,
      blobUrl: URL.createObjectURL(wavBlob),
      audioBuffer: recordedBuffer,
      dateAdded: Date.now(),
      isMultiSound: classification.isMultiSound,
    };

    onSaveRecordedSample(newSample);
    onClose();
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="sm"
      accent='var(--error)'
      icon={<Mic className="h-5 w-5" />}
      title="Enregistreur micro & studio line-in"
      subtitle="Capture directe avec auto-triage et découpe automatique"
    >
        {/* Body */}
        <div className="space-y-5 text-center">
          <AudioDeviceControls active={isOpen} capturing={isRecording || starting} />
          <p role="status" className="text-xs text-(--text-2)">{captureStatus}</p>
          {/* Waveform / Live Canvas */}
          <div className="relative w-full h-32 bg-(--paper) rounded-lg border border-(--line) overflow-hidden flex items-center justify-center">
            <canvas ref={canvasRef} width={400} height={128} className="w-full h-full block" />
            {isRecording && (
              <div className="absolute top-3 right-3 flex items-center gap-2 bg-(--panel) border border-(--error)/50 px-2.5 py-1 rounded-full text-xs font-mono text-(--error)">
                <span className="w-2 h-2 rounded-full bg-(--error) animate-ping" />
                <span>REC {recordingDuration.toFixed(1)}s</span>
              </div>
            )}
          </div>

          {/* Record / Stop Button */}
          <div className="flex items-center justify-center gap-4">
            {!isRecording ? (
              <button
                id="start-recording-btn"
                onClick={startRecording}
                disabled={starting}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-(--error) hover:opacity-90 text-(--text-inv) font-bold text-xs shadow-md transition font-mono active:scale-95"
              >
                <Mic className="w-4 h-4" />
                <span>Démarrer l'Enregistrement</span>
              </button>
            ) : (
              <button
                id="stop-recording-btn"
                onClick={stopRecording}
                className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-(--hw) hover:opacity-90 text-(--text-inv) font-bold text-xs shadow-md transition font-mono active:scale-95 animate-pulse"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Arrêter ({recordingDuration.toFixed(1)}s)</span>
              </button>
            )}

            {recordedBuffer && !isRecording && (
              <button
                id="preview-recording-btn"
                onClick={handlePlayPreview}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-(--panel) hover:bg-(--rail) text-(--ink) border border-(--line) font-semibold text-xs transition font-mono"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>Écouter</span>
              </button>
            )}
          </div>

          {/* Sample Naming */}
          {recordedBuffer && (
            <div className="text-left space-y-1.5 pt-2 border-t border-(--line) animate-in fade-in">
              <label className="block text-xs font-semibold text-(--ink) font-mono">
                Nom du Sample Enregistré
              </label>
              <input
                type="text"
                value={sampleName}
                onChange={(e) => setSampleName(e.target.value)}
                className="w-full bg-(--panel) border border-(--line) rounded-lg px-3 py-2 text-xs font-mono text-(--focus) focus:outline-none focus:border-(--focus)"
              />
            </div>
          )}
        </div>

        {/* Footer action */}
        <div className="mt-6 flex items-center justify-end border-t border-(--line) pt-4">
          <button
            id="save-recording-to-lib-btn"
            onClick={handleSaveToLibrary}
            disabled={!recordedBuffer || isRecording}
            className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-(--focus) hover:opacity-90 text-(--text-inv) font-bold text-xs shadow-md transition disabled:opacity-40 font-mono"
          >
            <Check className="w-4 h-4" />
            <span>Ajouter à la Bibliothèque</span>
          </button>
        </div>
    </Modal>
  );
};
