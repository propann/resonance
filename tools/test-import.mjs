/**
 * Test IMPORTER de bout en bout sur le bac à sable :
 * DOM.setFileInputFiles sur l'input caché → le studio auto-curateur s'ouvre,
 * analyse, puis « Valider & Ranger » écrit les fichiers renommés et classés
 * sur le disque. Usage : node test-import.mjs <port>
 */
const port = process.argv[2] || '9245';
const WAV_A_IMPORTER = [
  'C:\\Users\\azoth\\resonance-bac-a-sable-a-importer\\test_kick_brut.wav',
  'C:\\Users\\azoth\\resonance-bac-a-sable-a-importer\\test_snare_brut.wav',
  'C:\\Users\\azoth\\resonance-bac-a-sable-a-importer\\test_hihat_brut.wav',
];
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
async function clickText(texte, timeout = 15000) {
  for (let i = 0; i < Math.ceil(timeout / 300); i++) {
    const pos = await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes(${JSON.stringify(texte)}) && x.getBoundingClientRect().width > 0 && !x.disabled);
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

  // 1. L'input caché : nodeId via DOM
  const { root } = await send('DOM.getDocument', {});
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type="file"]' });
  if (!nodeId) throw new Error('input file introuvable dans le DOM');
  console.log('input caché       : nodeId', nodeId);

  // 2. Injecter les 3 WAV — déclenche onChange → studio curateur
  await send('DOM.setFileInputFiles', { files: WAV_A_IMPORTER, nodeId });
  console.log('3 WAV injectés   :', WAV_A_IMPORTER.length);

  // 3. La modale s'ouvre et analyse
  await (async () => {
    for (let i = 0; i < 40; i++) {
      if (await evalJs(`document.body.textContent.includes('Studio Auto-Curateur')`)) return;
      await sleep(500);
    }
    throw new Error('la modale curateur ne s\'ouvre pas');
  })();
  console.log('studio curateur  : ouvert');

  // 4. Attendre que les items soient prêts : « Valider & Ranger (N) » non désactivé
  let pret = 0;
  for (let i = 0; i < 120; i++) {
    pret = await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').includes('Valider & Ranger'));
      if (!b || b.disabled) return 0;
      const m = b.textContent.match(/\\((\\d+)\\)/);
      return m ? parseInt(m[1], 10) : 0;
    })()`);
    if (pret >= 3) break;
    await sleep(1000);
  }
  console.log('items prêts       :', pret);
  if (pret < 3) throw new Error('les 3 fichiers ne sont pas prêts (analyse pas finie) : ' + pret);

  // 5. Cliquer Valider & Ranger
  await clickText('Valider & Ranger');
  console.log('rangement lancé  : clic Valider & Ranger');

  // 6. La notification puis la fermeture auto
  let succes = false;
  for (let i = 0; i < 30; i++) {
    succes = await evalJs(`document.body.textContent.includes('classés avec succès')`);
    if (succes) break;
    await sleep(500);
  }
  console.log('notification     :', succes ? '« formatés, renommés et classés » reçue' : 'non vue (délai ?)');
  await sleep(2500); // fermeture auto 1,2 s

  const fermee = !(await evalJs(`document.body.textContent.includes('Studio Auto-Curateur')`));
  console.log('modale refermée  :', fermee ? 'oui' : 'non');
  process.exit(0);
})().catch((e) => { console.error('ÉCHEC IMPORT :', e.message); process.exit(1); });
