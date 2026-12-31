/**
 * Test PACK BATTERIE : depuis la page moteurs, le bouton « → Kit OP-1 »
 * fabrique un kit 12 s 24 pads et écrit un .aif dans
 * 03_HARDWARE/OP-1_DRUM_PATCHES du dossier de travail. Usage : node test-pack.mjs <port>
 */
const port = process.argv[2] || '9245';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextId = 1; const pending = new Map(); let ws;
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = nextId++; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p }));
});
const evalJs = async (e, aw = false) => {
  const r = await send('Runtime.evaluate', { expression: e, awaitPromise: aw, returnByValue: true });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description ?? '').slice(0, 200));
  return r.result.value;
};
async function clickText(texte, timeout = 15000, prefix = false) {
  for (let i = 0; i < Math.ceil(timeout / 300); i++) {
    const pos = await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => {
        const t = (x.textContent || '').trim().replace(/\\s+/g, ' ');
        return (${prefix} ? t.startsWith(${JSON.stringify(texte)}) : t.includes(${JSON.stringify(texte)})) && x.getBoundingClientRect().width > 0;
      });
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    })()`);
    if (pos) {
      const { x, y } = JSON.parse(pos);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      return;
    }
    await sleep(300);
  }
  throw new Error('bouton introuvable : ' + texte);
}

(async () => {
  const targets = await (await fetch(`http://localhost:${port}/json`)).json();
  const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res } = pending.get(m.id); pending.delete(m.id); res(m.result); } };

  // 1. Ouvrir la page moteurs et attendre Plaits chargé
  await clickText('PAGE MOTEURS', 20000);
  await (async () => {
    for (let i = 0; i < 60; i++) {
      if (await evalJs(`[...document.querySelectorAll('span')].some(s => /v\\d+\\.\\d+.*16 modèle/.test(s.textContent || ''))`)) return;
      await sleep(1000);
    }
    throw new Error('Plaits pas chargé');
  })();
  console.log('page moteurs     : Plaits chargé (16 modèles)');

  // 2. Le dossier packs avant
  const avant = await evalJs(`window.resonanceFS.readDir('03_HARDWARE/OP-1_DRUM_PATCHES', { stats: false }).then(l => l.map(e => e.name).filter(n => n.endsWith('.aif')))`, true);
  console.log('packs .aif avant :', JSON.stringify(avant));

  // 3. Cliquer « → Kit OP-1 »
  await clickText('Kit OP-1', 20000);
  console.log('fabrication      : clic « → Kit OP-1 »');

  // 4. Attendre le toast succès + le nouveau .aif
  let nouveau = null;
  for (let i = 0; i < 60; i++) {
    const apres = await evalJs(`window.resonanceFS.readDir('03_HARDWARE/OP-1_DRUM_PATCHES', { stats: false }).then(l => l.map(e => e.name).filter(n => n.endsWith('.aif')))`, true);
    nouveau = apres.find((n) => !avant.includes(n));
    if (nouveau) break;
    await sleep(1000);
  }
  if (!nouveau) throw new Error('aucun nouveau .aif fabriqué');
  console.log('NOUVEAU PACK     :', nouveau);

  // 5. Taille et table de convention
  const info = await evalJs(`window.resonanceFS.readDir('03_HARDWARE/OP-1_DRUM_PATCHES', { stats: true }).then(l => l.filter(e => e.name === ${JSON.stringify(nouveau)}).map(e => ({ taille: e.size, mtime: e.mtimeMs }))[0])`, true);
  console.log('taille           :', Math.round(info.taille / 1024), 'Ko');
  const base = nouveau.replace(/\\.aif$/, '');
  const table = await evalJs(`window.resonanceFS.stat(${JSON.stringify('03_HARDWARE/OP-1_DRUM_PATCHES/' + base + '.convention-pads.json')}).then(s => s.exists).catch(() => false)`, true);
  console.log('table convention :', table ? 'présente' : 'absente');
  process.exit(0);
})().catch((e) => { console.error('ÉCHEC PACK :', e.message); process.exit(1); });
