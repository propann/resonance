import { useEffect, useState } from 'react';
import { useAudioRouting } from '../services/audioRouting';
import { audioGraph } from '../services/audioGraph';

/** Enumeration does not ask for microphone permission. Labels may be hidden
 * until the user's explicit recording action grants it. */
export function AudioDeviceControls({ active, capturing }: { active: boolean; capturing: boolean }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [status, setStatus] = useState('');
  const inputId = useAudioRouting(s => s.inputId);
  const outputId = useAudioRouting(s => s.outputId);
  const outputStatus = useAudioRouting(s => s.outputStatus);
  const outputBusy = useAudioRouting(s => s.outputBusy);
  const setInput = useAudioRouting(s => s.setInput);
  const [requested, setRequested] = useState('');
  useEffect(() => {
    if (!active) return;
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) { setStatus('Liste des périphériques indisponible dans cet environnement.'); return; }
    let alive = true;
    const refresh = () => {
      void media.enumerateDevices().then(list => {
        if (!alive) return;
        setDevices(list.filter(d => !!d.deviceId && d.deviceId !== 'default'));
        setStatus(list.some(d => !!d.label) ? '' : 'Noms parfois masqués avant autorisation de capture.');
      }).catch(() => { if (alive) setStatus('Impossible de lister les périphériques audio.'); });
    };
    refresh();
    media.addEventListener?.('devicechange', refresh);
    return () => { alive = false; media.removeEventListener?.('devicechange', refresh); };
  }, [active, capturing]);
  useEffect(() => { if (!outputBusy) setRequested(outputId); }, [outputId, outputBusy]);
  if (!active) return null;
  const inputs = devices.filter(d => d.kind === 'audioinput');
  const outputs = devices.filter(d => d.kind === 'audiooutput');
  const options = (list: MediaDeviceInfo[], chosen: string) => <>
    <option value="">Défaut système</option>
    {chosen && !list.some(d => d.deviceId === chosen) && <option value={chosen}>Périphérique absent ou masqué</option>}
    {list.map((d,i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Périphérique ${i+1} (nom masqué)`}</option>)}
  </>;
  return <section aria-label="Routage audio" className="space-y-2 border border-(--line) bg-(--panel) p-2 text-left font-mono text-xs">
    <strong>Entrée / sortie audio (OP-1 original, USB ou interface audio)</strong>
    <label className="block">Entrée audio
      <select aria-label="Entrée audio" disabled={capturing} className="mt-1 block w-full border border-(--line) bg-(--paper) text-(--ink) p-1"
        value={inputId} onChange={e => setInput(e.target.value)}>{options(inputs,inputId)}</select>
    </label>
    <label className="block">Sortie audio (tout le studio)
      <select aria-label="Sortie audio" disabled={outputBusy || capturing} className="mt-1 block w-full border border-(--line) bg-(--paper) text-(--ink) p-1"
        value={requested} onChange={e => setRequested(e.target.value)}>{options(outputs,requested)}</select>
    </label>
    <button type="button" disabled={outputBusy || capturing} className="border border-(--control) px-2 py-1"
      onClick={() => { void audioGraph.setOutputDevice(requested).catch(() => useAudioRouting.setState({ outputStatus: 'Moteur audio indisponible ; utilisez les réglages audio du système.', outputBusy: false })); }}>Appliquer la sortie</button>
    <p role="status">{outputStatus}</p>
    {status && <p>{status}</p>}
  </section>;
}
