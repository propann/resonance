import { create } from 'zustand';

const INPUT = 'resonance.audio-input';
const OUTPUT = 'resonance.audio-output';
function read(key: string) { try { return localStorage.getItem(key) || ''; } catch { return ''; } }
function write(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* optional */ } }

/** Preferences are not proof that a route actually exists on this machine. */
interface AudioRoutingState {
  inputId: string;
  outputId: string;
  outputStatus: string;
  outputBusy: boolean;
  setInput: (id: string) => void;
}
export const useAudioRouting = create<AudioRoutingState>((set) => ({
  inputId: read(INPUT),
  outputId: read(OUTPUT),
  outputStatus: 'Sortie non vérifiée — le moteur audio est en attente.',
  outputBusy: false,
  setInput: (inputId) => { write(INPUT, inputId); set({ inputId }); },
}));

export function studioInputConstraints(id: string): MediaStreamConstraints {
  return { audio: {
    ...(id ? { deviceId: { exact: id } } : {}),
    echoCancellation: false, noiseSuppression: false, autoGainControl: false,
    channelCount: { ideal: 2 },
  } };
}
export function audioInputError(error: unknown): string {
  const name = (error as { name?: string })?.name;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Entrée audio introuvable. Rebranchez-la ou choisissez « Défaut système ».';
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Accès audio refusé. Vérifiez les permissions du système et de l’application.';
  return 'Impossible de démarrer la capture. Vérifiez le périphérique et ses permissions.';
}

type RoutableContext = { setSinkId?: (id: string) => Promise<void>; sinkId?: string | { type: string }; };

export class OutputRouting {
  private context?: RoutableContext;
  private running: Promise<void> = Promise.resolve();
  private revision = 0;
  private deviceRevision = 0;
  attach(context: RoutableContext) {
    ++this.deviceRevision;
    this.context = context;
    const saved = useAudioRouting.getState().outputId;
    if (saved) void this.select(saved);
    else if (!context.setSinkId) this.status('Sélection de sortie indisponible ici. Choisissez la sortie dans les réglages audio de votre système.');
    else this.status('Sortie : défaut système.');
    navigator.mediaDevices?.addEventListener?.('devicechange', this.deviceChanged);
  }
  private status(outputStatus: string) { useAudioRouting.setState({ outputStatus }); }
  private deviceChanged = () => {
    const current = useAudioRouting.getState();
    if (!current.outputId || current.outputBusy) return;
    const ticket = ++this.deviceRevision;
    const selection = this.revision;
    const stillCurrent = () => ticket === this.deviceRevision &&
      selection === this.revision &&
      useAudioRouting.getState().outputId === current.outputId &&
      !useAudioRouting.getState().outputBusy;
    void navigator.mediaDevices?.enumerateDevices().then(devices => {
      if (!stillCurrent()) return;
      if (!devices.some(d => d.kind === 'audiooutput' && d.deviceId === current.outputId)) {
        this.status('Sortie choisie absente ou non visible. Routage à vérifier ; choisissez le défaut système ou rebranchez-la.');
      } else if (this.context?.sinkId !== current.outputId) {
        this.status('La sortie choisie est visible mais non confirmée. Sélectionnez-la à nouveau.');
      } else {
        this.status('Sortie sélectionnée : routage confirmé par Web Audio.');
      }
    }).catch(() => {
      if (stillCurrent()) this.status('Liste des sorties indisponible ; routage à vérifier.');
    });
  };
  select(id: string): Promise<void> {
    const ticket = ++this.revision;
    useAudioRouting.setState({ outputBusy: true, outputStatus: 'Application de la sortie…' });
    this.running = this.running.catch(() => {}).then(async () => {
      if (ticket !== this.revision) return;
      const ctx = this.context;
      let status: string;
      if (!ctx?.setSinkId) {
        status = 'Sélection de sortie indisponible ici. Choisissez la sortie dans les réglages audio de votre système.';
        if (!id) { write(OUTPUT, ''); useAudioRouting.setState({ outputId: '' }); }
      } else {
        try {
          await ctx.setSinkId(id);
          if (ticket !== this.revision) return;
          // A fulfilled promise is the browser's acknowledgement. If it also
          // exposes sinkId, reject a mismatch instead of claiming success.
          if (ctx.sinkId !== undefined && ctx.sinkId !== id) {
            throw new Error('Sortie non confirmée');
          }
          write(OUTPUT, id);
          useAudioRouting.setState({ outputId: id });
          status = id ? 'Sortie sélectionnée : routage confirmé par Web Audio.' : 'Sortie : défaut système.';
        } catch {
          status = 'Impossible d’appliquer la sortie choisie. Routage à vérifier ; choisissez le défaut système ou réessayez.';
        }
      }
      if (ticket === this.revision) useAudioRouting.setState({ outputBusy: false, outputStatus: status });
    });
    return this.running;
  }
}
export const outputRouting = new OutputRouting();
