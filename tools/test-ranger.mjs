/**
 * Test RANGER (auto-tri) sur le bac à sable : le kick volontairement mal
 * rangé dans 04_VOCALS doit revenir dans 01_KICKS après
 * FICHIER ▸ Auto-classer. Usage : node test-ranger.mjs <port>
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

  // FICHIER ▸ Auto-classer selon l'arborescence d'or
  await clickText('FICHIER', 10000, true);
  await sleep(300);
  await clickText("Auto-classer selon l'arborescence", 10000, true);
  console.log('auto-tri lancé   : FICHIER ▸ Auto-classer');

  // Le tri d'une petite bibliothèque prend quelques secondes ; le toast
  // « ... dossier(s) » ou la fin du processing signale la fin.
  let fini = false;
  for (let i = 0; i < 90; i++) {
    fini = await evalJs(`window.resonanceFS.stat('01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_Test_Kick_Brut_Gmaj.wav').then(s => s.exists).catch(() => false)`, true);
    if (fini) break;
    await sleep(1000);
  }
  console.log('kick revenu dans 01_KICKS :', fini ? 'OUI' : 'NON');
  const encoreDansVocals = await evalJs(`window.resonanceFS.stat('01_ONE_SHOTS/04_VOCALS/AZ_Kick_Test_Kick_Brut_Gmaj.wav').then(s => s.exists).catch(() => false)`, true);
  console.log('encore dans 04_VOCALS    :', encoreDansVocals ? 'OUI (problème)' : 'non (déplacé)');
  process.exit(fini && !encoreDansVocals ? 0 : 1);
})().catch((e) => { console.error('ÉCHEC RANGER :', e.message); process.exit(1); });
