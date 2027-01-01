// @vitest-environment node
import { createRequire } from 'node:module';
import * as fs from 'node:fs/promises';
import { existsSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Les vrais gestionnaires de main.cjs, sur des dossiers jetables.
type Handler = (...args: unknown[]) => Promise<unknown>;
const script = path.resolve('desktop/main.cjs');
const nodeRequire = createRequire(script);
const { makeConfigStore } = nodeRequire('./configStore.cjs') as {
  makeConfigStore(p: () => string): { read(): Promise<Record<string, unknown>>; write(p: object): Promise<void> };
};

class FakeChild extends EventEmitter {
  pid = 1234;
  killed = false;
  stdout = new PassThrough();
  stderr = new PassThrough();
  kill() { this.killed = true; return true; }
}

let base: string, A: string, B: string, userData: string;
let children: FakeChild[];
let onDialog: () => Promise<{ canceled: boolean; filePaths: string[] }>;

async function boot(root: string) {
  const handlers = new Map<string, Handler>();
  const electron = {
    app: { isPackaged: false, setName() {}, getPath: () => userData, whenReady: () => new Promise(() => {}), on() {} },
    BrowserWindow: {}, Menu: { setApplicationMenu() {} }, shell: {},
    dialog: { showOpenDialog: () => onDialog() },
    ipcMain: { handle: (k: string, v: Handler) => handlers.set(k, v) },
  };
  const source = (await fs.readFile(script, 'utf8')) +
    `\ncurrentRoot=${JSON.stringify(root)};globalThis.__setWindow=(w)=>{mainWindow=w;};`;
  const context = vm.createContext({
    require: (name: string) => name === 'electron' ? electron
      : name === 'child_process' ? { spawn: () => { const c = new FakeChild(); children.push(c); return c; } }
      : nodeRequire(name),
    __dirname: path.dirname(script), process, Buffer, console, setTimeout, clearTimeout, URL,
  });
  vm.runInContext(source, context, { filename: script });
  const frame = {};
  const webContents = { mainFrame: frame, send() {} };
  (context as { __setWindow(w: unknown): void }).__setWindow({ webContents, isDestroyed: () => false });
  const event = { sender: webContents, senderFrame: frame };
  return {
    call: (name: string, ...args: unknown[]) => Promise.resolve().then(() => handlers.get(name)!(event, ...args)),
    asStranger: (name: string, ...args: unknown[]) =>
      Promise.resolve().then(() => handlers.get(name)!({ sender: {}, senderFrame: {} }, ...args)),
  };
}
const bytes = (s: string) => new TextEncoder().encode(s);

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'resonance-coeur-'));
  [A, B, userData] = ['A', 'B', 'reglages'].map((n) => path.join(base, n));
  for (const d of [A, B, userData]) await fs.mkdir(d);
  children = [];
  onDialog = async () => ({ canceled: true, filePaths: [] });
});
afterEach(async () => { await fs.rm(base, { recursive: true, force: true }); });

describe('suppression (N48, N56)', () => {
  it('ne retire jamais un dossier, ni la bibliothèque elle-même', async () => {
    const { call } = await boot(A);
    await fs.mkdir(path.join(A, 'son.wav'));
    await fs.writeFile(path.join(A, 'son.wav', 'precieux.txt'), 'x');
    await expect(call('fs:remove', 'son.wav', A)).rejects.toThrow(/fichier ordinaire/);
    for (const rel of ['.', '']) await expect(call('fs:remove', rel, A)).rejects.toThrow();
    await expect(call('fs:removeEmptyDir', '.', A)).rejects.toThrow(/elle-même/);
    expect(existsSync(path.join(A, 'son.wav', 'precieux.txt'))).toBe(true);
  });
  it('retire un fichier ordinaire, et un fichier déjà absent ne gêne pas', async () => {
    const { call } = await boot(A);
    await fs.writeFile(path.join(A, 'a.wav'), 'x');
    expect(await call('fs:remove', 'a.wav', A)).toBe(true);
    expect(await call('fs:remove', 'a.wav', A)).toBe(true);
  });
  it('renommer n’écrase pas', async () => {
    const { call } = await boot(A);
    await fs.writeFile(path.join(A, 'a.wav'), 'a');
    await fs.writeFile(path.join(A, 'b.wav'), 'b');
    await expect(call('fs:rename', 'a.wav', 'b.wav', A)).rejects.toThrow(/écrasement/);
    expect(await fs.readFile(path.join(A, 'b.wav'), 'utf8')).toBe('b');
  });
});

describe('verrou de la bibliothèque (N49, N51, N57)', () => {
  const lockOf = (root: string) => path.join(root, '_MANIFEST', '.machine-tri.lock');
  it('refuse toute écriture pendant qu’un autre programme range', async () => {
    const { call } = await boot(A);
    await fs.mkdir(path.join(A, '_MANIFEST'));
    await fs.writeFile(lockOf(A), JSON.stringify({ token: 't', label: 'machine-tri', pid: process.pid, host: os.hostname() }));
    await fs.writeFile(path.join(A, 'a.wav'), 'a');
    for (const [name, ...args] of [['fs:writeFile', 'n.wav', bytes('x')], ['fs:writeFileExclusive', 'n.wav', bytes('x')],
      ['fs:writeFileAtomic', 'n.wav', bytes('x')], ['fs:appendFile', 'n.wav', bytes('x')], ['fs:remove', 'a.wav'],
      ['fs:rename', 'a.wav', 'n.wav'], ['fs:moveFileExclusive', 'a.wav', 'n.wav'], ['fs:lockLibraryMutation']] as [string, ...unknown[]][]) {
      await expect(call(name, ...args, A), name).rejects.toThrow(/machine-tri/);
    }
    expect((await fs.readdir(A)).sort()).toEqual(['_MANIFEST', 'a.wav']);
  });
  it('dit qui tient le verrou, et se libère au deuxième essai si le retrait échoue', async () => {
    const { call } = await boot(A);
    const token = await call('fs:lockLibraryMutation', A);
    expect(JSON.parse(await fs.readFile(lockOf(A), 'utf8'))).toMatchObject({ token, pid: process.pid, label: 'Resonance' });
    expect(await call('fs:writeFile', 'n.wav', bytes('x'), A)).toBe(true);
    await expect(call('fs:lockLibraryMutation', A)).rejects.toThrow(/en cours/);
    await expect(call('fs:unlockLibraryMutation', 'faux')).rejects.toThrow();
    await fs.rm(lockOf(A));
    expect(await call('fs:unlockLibraryMutation', token)).toBe(true);
    expect(typeof await call('fs:lockLibraryMutation', A)).toBe('string');
  });
  it('ne retire pas le verrou d’un autre', async () => {
    const { call } = await boot(A);
    const token = await call('fs:lockLibraryMutation', A);
    await fs.writeFile(lockOf(A), JSON.stringify({ token: 'autre', pid: process.pid, host: os.hostname() }));
    await call('fs:unlockLibraryMutation', token);
    expect(JSON.parse(await fs.readFile(lockOf(A), 'utf8')).token).toBe('autre');
  });
});

describe('réglages (N50, E13, S06)', () => {
  it('une version abîmée n’écrase pas la copie saine', async () => {
    const file = path.join(userData, 'c.json');
    const store = makeConfigStore(() => file);
    await store.write({ a: 1 });
    await store.write({ b: 2 });
    await fs.writeFile(file, '{abîmé');
    expect(await store.read()).toEqual({ a: 1 });
    await store.write({ c: 3 });
    expect(await store.read()).toEqual({ a: 1, c: 3 });
    expect(JSON.parse(await fs.readFile(file + '.bak', 'utf8'))).toEqual({ a: 1 });
    expect((await fs.readdir(userData)).some((n) => n.includes('.illisible-'))).toBe(true);
  });
  it('un échec est annoncé, puis l’écriture suivante remarche', async () => {
    const dir = path.join(userData, 'bloque');
    await fs.writeFile(dir, 'je suis un fichier');
    const store = makeConfigStore(() => path.join(dir, 'c.json'));
    await expect(store.write({ a: 1 })).rejects.toThrow();
    await fs.rm(dir);
    await store.write({ a: 2 });
    expect(await store.read()).toEqual({ a: 2 });
  });
  it('cfg:set fait remonter l’erreur', async () => {
    const { call } = await boot(A);
    await fs.rm(userData, { recursive: true });
    await fs.writeFile(userData, 'x');
    await expect(call('cfg:set', 'k', 1)).rejects.toThrow();
  });
});

describe('changement de bibliothèque (N47, N52, N58)', () => {
  it('lectures et listes refusent une autre bibliothèque', async () => {
    const { call } = await boot(B);
    await fs.writeFile(path.join(B, 'a.wav'), 'BBBB');
    await expect(call('fs:readFilePart', 'a.wav', 0, 4, A)).rejects.toThrow(/changé/);
    await expect(call('fs:readDir', '.', { stats: false, expectedRoot: A })).rejects.toThrow(/changé/);
    expect(new TextDecoder().decode(await call('fs:readFilePart', 'a.wav', 1, 2, B) as ArrayBuffer)).toBe('BB');
  });
  it('un fichier ou un dossier système n’est pas une bibliothèque', async () => {
    const { call } = await boot(A);
    await fs.writeFile(path.join(base, 'fichier.txt'), 'x');
    await expect(call('fs:setRoot', path.join(base, 'fichier.txt'))).rejects.toThrow(/pas un dossier/);
    if (process.env.SystemRoot) await expect(call('fs:setRoot', process.env.SystemRoot)).rejects.toThrow(/système/);
    expect(await call('fs:setRoot', B)).toBe(B);
  });
  it('la pochette est abandonnée si la bibliothèque change pendant le choix', async () => {
    const { call } = await boot(A);
    const image = path.join(base, 'photo.png');
    await fs.writeFile(image, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]));
    onDialog = async () => { await call('fs:setRoot', B); return { canceled: false, filePaths: [image] }; };
    expect(await call('fs:importAsset', 'covers', 'kit', A)).toMatchObject({ ok: false });
    expect(existsSync(path.join(B, 'covers'))).toBe(false);
    onDialog = async () => ({ canceled: false, filePaths: [image] });
    expect(await call('fs:importAsset', 'covers', 'kit', B)).toMatchObject({ ok: true, rel: 'covers/kit.png' });
    expect(await call('fs:importAsset', 'covers', 'kit', B)).toMatchObject({ ok: true, rel: 'covers/kit_2.png' });
    await fs.writeFile(image, 'pas une image');
    expect(await call('fs:importAsset', 'covers', 'kit', B)).toMatchObject({ ok: false });
  });
});

describe('liens et origine des demandes (N55, N65)', () => {
  it('un lien suspendu ne permet pas d’écrire dehors', async () => {
    const { call } = await boot(A);
    const outside = path.join(base, 'dehors');
    symlinkSync(outside, path.join(A, 'lien'), 'junction');
    await expect(call('fs:writeFile', 'lien/x.wav', bytes('x'), A)).rejects.toThrow(/lien/i);
    expect(existsSync(outside)).toBe(false);
  });
  it('une page étrangère n’obtient rien', async () => {
    const { asStranger } = await boot(A);
    await expect(asStranger('fs:writeFile', 'x.wav', bytes('x'), A)).rejects.toThrow(/origine/);
    expect(existsSync(path.join(A, 'x.wav'))).toBe(false);
  });
});

it('un outil arrêté reste « en cours » jusqu’à sa vraie fin (N54)', async () => {
  const { call } = await boot(A);
  expect(await call('tools:run', 'verifier', {})).toEqual({ ok: true });
  const stopping = call('tools:stop');
  await new Promise((r) => setTimeout(r, 20));
  expect(children[0].killed).toBe(true);
  expect([...(await call('tools:status') as string[])]).toEqual(['verifier']);
  expect(await call('tools:run', 'auditKits', {})).toMatchObject({ ok: false });
  await expect(call('fs:setRoot', B)).rejects.toThrow();
  children[0].emit('close', null);
  expect(await stopping).toBe(true);
  expect(await call('tools:run', 'auditKits', {})).toEqual({ ok: true });
  children[0].emit('close', null);
  expect([...(await call('tools:status') as string[])]).toEqual(['auditKits']);
});
