// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useResizablePanels } from '../hooks/useResizablePanels';
import { Modal } from './Modal';
import { Splitter } from './Splitter';
import { ToolsMenu } from './ToolsMenu';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  localStorage.clear();
  window.innerWidth = 1800;
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  delete window.resonanceTools;
});
const key = (target: Element, name: string) => act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })); });
const click = (text: string) => act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!.click(); });

it('les bordures se règlent à la souris et au clavier, dans leurs limites', () => {
  const Panels = () => {
    const { sidebar, atelier } = useResizablePanels();
    return <><Splitter orientation="vertical" panel={sidebar} title="gauche" /><Splitter orientation="vertical" panel={atelier} title="droite" /></>;
  };
  act(() => root.render(<Panels />));
  const [left, right] = [...host.querySelectorAll('[role=separator]')];
  const size = (el: Element) => Number(el.getAttribute('aria-valuenow'));
  const [l, r] = [size(left), size(right)];
  key(left, 'ArrowRight');
  expect(size(left)).toBeGreaterThan(l);
  key(right, 'ArrowRight');
  expect(size(right)).toBeLessThan(r);
  act(() => { left.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, bubbles: true })); });
  act(() => { document.dispatchEvent(new MouseEvent('mousemove', { clientX: -5000 })); });
  act(() => { document.dispatchEvent(new MouseEvent('mouseup')); });
  expect(size(left)).toBe(Number(left.getAttribute('aria-valuemin')));
  act(() => { document.dispatchEvent(new MouseEvent('mousemove', { clientX: 900 })); });
  expect(size(left)).toBe(Number(left.getAttribute('aria-valuemin')));
});

it('Échap ferme la fenêtre du dessus, puis le focus revient même si le bouton a disparu', () => {
  const Windows = () => {
    const [a, setA] = useState(true);
    const [b, setB] = useState(true);
    return <><Modal open={a} onClose={() => setA(false)} title="A">a</Modal><Modal open={b} onClose={() => setB(false)} title="B">b</Modal></>;
  };
  const trigger = document.body.appendChild(document.createElement('button'));
  trigger.focus();
  act(() => root.render(<Windows />));
  expect(document.querySelectorAll('[role=dialog]')).toHaveLength(2);
  trigger.remove();
  key(document.body, 'Escape');
  expect(document.querySelector('[role=dialog]')!.textContent).toContain('A');
  key(document.body, 'Escape');
  expect(document.querySelector('[role=dialog]')).toBeNull();
  expect(document.activeElement).toBe(host);
});

it('le menu Outils dit quand la liste ne charge pas, puis permet de réessayer', async () => {
  const list = vi.fn().mockRejectedValueOnce(new Error('pont coupé')).mockResolvedValue([{ id: 'tri', label: 'Trier' }]);
  window.resonanceTools = { list, run: vi.fn().mockRejectedValue(new Error('refus')), stop: vi.fn(), status: vi.fn().mockResolvedValue([]), onOutput: () => undefined, onDone: () => undefined };
  await act(async () => { root.render(<ToolsMenu />); });
  await click('Outils');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('pont coupé');
  await click('Réessayer');
  expect(host.textContent).toContain('Trier');
  await click('Lancer');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('refus');
});
