import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SampleItem } from '../types/sample';
import { clearBufferCache } from './audioBufferCache';
const mocks = vi.hoisted(() => ({ read: vi.fn(), decode: vi.fn(), stat: vi.fn() }));
vi.mock('./localLibrary', () => ({ readLibraryAudioFile: mocks.read, statLibraryFile: mocks.stat }));
vi.mock('./audioEngine', () => ({ audioEngine: { decodeAudioData: mocks.decode } }));
import { createSampleAudioResolver } from './sampleAudioResolver';
const sample = { id: 'disk-same-path', diskPath: '01_ONE_SHOTS/kick.wav', name: 'kick.wav' } as SampleItem;
const sound = (duration: number) => ({ duration, length: 44100 * duration, sampleRate: 44100, numberOfChannels: 1 }) as AudioBuffer;

describe('résolution des sources : une bibliothèque = un espace de cache', () => {
  beforeEach(() => { clearBufferCache(); mocks.read.mockReset(); mocks.decode.mockReset(); mocks.stat.mockReset().mockResolvedValue({ size: 7, mtimeMs: 1 }); });
  it('ne rejoue jamais le cache de la racine A dans la racine B, même chemin relatif', async () => {
    const a = sound(1), b = sound(2);
    mocks.read.mockResolvedValue(new File(['fixture'], 'kick.wav'));
    mocks.decode.mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    const ra = createSampleAudioResolver('/fixture/A', () => true);
    const rb = createSampleAudioResolver('/fixture/B', () => true);
    expect((await ra(sample)).audioBuffer).toBe(a);
    expect((await rb(sample)).audioBuffer).toBe(b);
    expect((await ra(sample)).audioBuffer).toBe(a);
    expect(mocks.read.mock.calls).toEqual([['/fixture/A', sample.diskPath], ['/fixture/B', sample.diskPath]]);
    expect(mocks.decode).toHaveBeenCalledTimes(2);
  });
  it('refuse la lecture si le dossier change pendant le décodage, même pour des requêtes regroupées', async () => {
    let current = true;
    let finish!: (buffer: AudioBuffer) => void;
    let started!: () => void;
    const decoding = new Promise<void>((resolve) => { started = resolve; });
    mocks.read.mockResolvedValue(new File(['fixture'], 'kick.wav'));
    mocks.decode.mockImplementation(() => { started(); return new Promise<AudioBuffer>((resolve) => { finish = resolve; }); });
    const resolve = createSampleAudioResolver('/fixture/A', () => current);
    const first = resolve(sample);
    const second = resolve(sample);
    const firstResult = expect(first).rejects.toThrow('Dossier de bibliothèque changé');
    const secondResult = expect(second).rejects.toThrow('Dossier de bibliothèque changé');
    await decoding; current = false; finish(sound(1));
    await Promise.all([firstResult, secondResult]);
    expect(mocks.read).toHaveBeenCalledTimes(1);
  });
  it('relit un fichier remplacé sous le même nom, et seulement lui (N05)', async () => {
    const before = sound(1), after = sound(2);
    mocks.read.mockResolvedValue(new File(['fixture'], 'kick.wav'));
    mocks.decode.mockResolvedValueOnce(before).mockResolvedValueOnce(after);
    const resolve = createSampleAudioResolver('/fixture/A', () => true);
    await resolve(sample);
    expect((await resolve(sample)).audioBuffer).toBe(before);
    mocks.stat.mockResolvedValue({ size: 7, mtimeMs: 2 });
    expect((await resolve(sample)).audioBuffer).toBe(after);
    expect((await resolve(sample)).audioBuffer).toBe(after);
    expect(mocks.read).toHaveBeenCalledTimes(2);
  });
});
