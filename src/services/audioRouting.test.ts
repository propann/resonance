// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutputRouting, useAudioRouting } from './audioRouting';

afterEach(() => {
  localStorage.clear();
  useAudioRouting.setState({ outputId: '', outputStatus: '', outputBusy: false });
});
describe('routage de sortie', () => {
  it('propose les réglages système lorsque setSinkId est indisponible', async () => {
    const route = new OutputRouting();
    route.attach({});
    await route.select('op1');
    expect(useAudioRouting.getState().outputStatus).toContain('réglages audio');
    expect(useAudioRouting.getState().outputId).toBe('');
    expect(localStorage.getItem('resonance.audio-output')).toBeNull();
  });
  it('ne persiste pas un choix rejeté ou un sinkId incohérent, et accepte un défaut explicite', async () => {
    const route = new OutputRouting();
    const ctx = { sinkId: '', setSinkId: vi.fn(async (_id: string) => {}) };
    route.attach(ctx);
    await route.select('op1');
    expect(useAudioRouting.getState().outputStatus).toContain('Impossible');
    expect(useAudioRouting.getState().outputId).toBe('');
    ctx.setSinkId.mockRejectedValueOnce(new Error('missing'));
    await route.select('missing');
    expect(useAudioRouting.getState().outputStatus).toContain('Impossible');
    await route.select('');
    expect(useAudioRouting.getState().outputStatus).toContain('défaut système');
  });
  it('signale la disparition de la sortie et vérifie à nouveau sans basculer silencieusement', async () => {
    const enumerateDevices = vi.fn(async () => [{ kind: 'audiooutput', deviceId: 'op1' }]);
    const media = Object.assign(new EventTarget(), { enumerateDevices });
    Object.defineProperty(navigator,'mediaDevices',{value:media,configurable:true});
    const route = new OutputRouting();
    const ctx = { sinkId: '', setSinkId: vi.fn(async (id:string) => { ctx.sinkId=id; }) };
    route.attach(ctx);
    await route.select('op1');
    enumerateDevices.mockResolvedValueOnce([]);
    media.dispatchEvent(new Event('devicechange'));
    await Promise.resolve();
    expect(useAudioRouting.getState().outputStatus).toContain('absente');
    expect(useAudioRouting.getState().outputId).toBe('op1');
    expect(ctx.setSinkId).toHaveBeenCalledTimes(1);
    ctx.sinkId = '';
    media.dispatchEvent(new Event('devicechange'));
    await Promise.resolve();
    expect(useAudioRouting.getState().outputStatus).toContain('non confirmée');
    await route.select('');
    expect(ctx.setSinkId).toHaveBeenLastCalledWith('');
    expect(localStorage.getItem('resonance.audio-output')).toBe('');
  });
});
