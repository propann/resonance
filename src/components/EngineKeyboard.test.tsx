// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { EngineKeyboard } from './EngineKeyboard';
import { usePlayInputStore } from '../stores/playInputStore';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it('le clavier de la fenêtre Moteurs libère les notes PC lorsque désactivé et conserve les touches cliquables', async () => {
  const box = document.createElement('div');
  document.body.append(box);
  const root = createRoot(box);
  const press = vi.fn(), release = vi.fn();
  const key = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ', bubbles: true }));
  try {
    usePlayInputStore.getState().setPcEnabled(true);
    await act(async () => root.render(<EngineKeyboard heldNotes={new Set()} onPress={press}
      onRelease={release} octave={3} onOctaveChange={() => {}}/>));
    act(key);
    expect(press).toHaveBeenLastCalledWith(48);
    act(() => usePlayInputStore.getState().setPcEnabled(false));
    expect(release).toHaveBeenLastCalledWith(48);
    act(key);
    expect(press).toHaveBeenCalledTimes(1);
    const note = box.querySelector<HTMLButtonElement>('[title="Note 48"]')!;
    act(() => note.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })));
    expect(press).toHaveBeenLastCalledWith(48,110);
    act(() => note.dispatchEvent(new MouseEvent('pointerup', { bubbles: true })));
    expect(release).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    usePlayInputStore.getState().setPcEnabled(true);
    box.remove();
  }
});
