// @vitest-environment jsdom
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hydrateManifestEntries } from '../services/libraryManifest';
import { DEFAULT_FOLDERS } from '../data/defaultSampleLibrary';
import { LibraryFolderTree } from './LibraryFolderTree';
import { StudioSampleExplorer } from './StudioSampleExplorer';
import { KitBrowserColumn } from './KitBrowserColumn';
import { packGroup } from '../services/kitCatalogue';
import { folderMatcher } from '../services/libraryFolders';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mounted: Array<ReturnType<typeof createRoot>> = [];
afterEach(() => {
  act(() => mounted.splice(0).forEach((root) => root.unmount()));
  document.body.innerHTML = '';
});
function mount(element: ReactNode) {
  const node = document.createElement('div');
  document.body.append(node);
  const root = createRoot(node);
  mounted.push(root);
  act(() => root.render(element));
  return node;
}
function click(button: HTMLElement) {
  act(() => button.click());
}
function button(node: HTMLElement, text: string) {
  const result = [...node.querySelectorAll('button')].find((e) => e.textContent?.includes(text));
  if (!result) throw new Error(`button ${text} absent`);
  return result;
}
const fixture = () =>
  hydrateManifestEntries(
    Array.from({ length: 121 }, (_, i) => ({
      fileName: `AUDIT_${i}.wav`,
      path: i < 120 ? '/01_ONE_SHOTS/01_DRUMS/01_KICKS' : '/01_ONE_SHOTS/01_DRUMS/06_PERCS',
      type: i < 120 ? 'kick' : 'percussion',
      duration: 0.1,
      sampleRate: 44100,
    }))
  );
describe('shared studio navigation', () => {
  it('selects canonical folders, exact counts, pages beyond the first 100 and previews independently', () => {
    const select = vi.fn(),
      preview = vi.fn();
    const node = mount(
      <StudioSampleExplorer samples={fixture()} onSelect={select} onPreview={preview} />
    );
    click(button(node, 'Kicks'));
    expect(node.textContent).toContain('120 sons');
    click(button(node, 'Suivant'));
    click(button(node, 'Suivant'));
    expect(node.textContent).toContain('page 3/3');
    click(button(node, 'AUDIT_119'));
    expect(select).toHaveBeenCalledOnce();
    expect(preview).not.toHaveBeenCalled();
    click(node.querySelector('[aria-label="Écouter AUDIT_119.wav"]') as HTMLElement);
    expect(preview).toHaveBeenCalledOnce();
    click(button(node, 'Percussions'));
    expect(node.textContent).toContain('1 sons');
    expect(node.textContent).toContain('AUDIT_120');
  });
  it('studio batterie : choisir ne place rien, le bouton + place, la ligne se glisse', () => {
    const select = vi.fn(), place = vi.fn(), drag = vi.fn();
    const node = mount(
      <StudioSampleExplorer samples={fixture()} onSelect={select} onPlace={place} placeLabel="la touche C1" onDragStart={drag} />
    );
    click(button(node, 'AUDIT_0'));
    expect(select).toHaveBeenCalledOnce();
    expect(place).not.toHaveBeenCalled();
    const plus = node.querySelector<HTMLElement>('[aria-label$="sur la touche C1"]')!;
    click(plus);
    expect(place).toHaveBeenCalledOnce();
    act(() => void plus.closest('[draggable="true"]')!.dispatchEvent(new Event('dragstart', { bubbles: true })));
    expect(drag).toHaveBeenCalledOnce();
  });
  it('styles only known factory names, loading never auditions', () => {
    const a = '03_HARDWARE/OP-1_DRUM_PATCHES/AZ_HOUSE_KIT.pack.json',
      b = '03_HARDWARE/OP-1_DRUM_PATCHES/MyHouse.pack.json';
    const load = vi.fn(),
      preview = vi.fn();
    const node = mount(
      <KitBrowserColumn
        packs={[a, b]}
        covers={{}}
        previewing={null}
        onPreview={preview}
        onLoad={load}
      />
    );
    expect(packGroup(a)).toBe('House');
    expect(packGroup(b)).toBe('Non classé');
    expect(node.textContent).toContain('House (1)');
    click(button(node, 'AZ_HOUSE_KIT'));
    expect(load).toHaveBeenCalledWith(a);
    click(node.querySelector<HTMLButtonElement>('[aria-label="Modifier MyHouse"]')!);
    expect(load).toHaveBeenLastCalledWith(b);
    expect(preview).not.toHaveBeenCalled();
  });
  it('does not conceal different physical and indexed counts', () => {
    const node=mount(<LibraryFolderTree folders={DEFAULT_FOLDERS} samples={fixture()} selected={null} onSelect={vi.fn()} physicalSampleCount={130} diskFolderCounts={{'01_ONE_SHOTS/01_DRUMS/01_KICKS':129}} />);
    expect(node.querySelector('[title="121 indexés, 130 sur disque"]')?.textContent).toContain('121');
    expect(node.querySelector('[title="120 indexés, 129 sur disque"]')?.textContent).toContain('129 disque');
  });
  it('a stale ID cannot duplicate a sound across physical folders', () => {
    const s = { folderId: 'f-os-drums-kicks', folderPath: '/01_ONE_SHOTS/01_DRUMS/06_PERCS' };
    expect(folderMatcher('f-os-drums-kicks')(s)).toBe(false);
    expect(folderMatcher('f-os-drums-percs')(s)).toBe(true);
  });
});
