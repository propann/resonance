/**
 * Bascule le dossier de travail persisté de l'app (setting libraryRoot) via
 * le bridge resonanceFS — le canal de contrôle des agents IA. L'app relit ce
 * réglage au démarrage : pour changer réellement de bibliothèque, basculer
 * puis relancer l'exe. RESTAURE remet la valeur notée dans
 * libraryRoot-reel.json du bac à sable (C:/Users/azoth/resonance-bac-a-sable).
 *
 *   Resonance.exe --remote-debugging-port=9245
 *   node tools/bascule-dossier.mjs 9245 "C:/Users/azoth/resonance-bac-a-sable"
 *   node tools/bascule-dossier.mjs 9245 RESTAURE
 */
/** Bascule le dossier de travail persisté de l'app (setting libraryRoot).
 *  Usage : node bascule-dossier.mjs <port> <chemin|RESTAURE> */
const port = process.argv[2] || '9245';
const cible = process.argv[3];
import fs from 'node:fs';

let nextId = 1; const pending = new Map(); let ws;
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = nextId++; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p }));
});
const evalJs = async (e, aw = false) => {
  const r = await send('Runtime.evaluate', { expression: e, awaitPromise: aw, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 200));
  return r.result.value;
};

(async () => {
  const targets = await (await fetch('http://localhost:' + port + '/json')).json();
  const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res } = pending.get(m.id); pending.delete(m.id); res(m.result); } };

  const actuel = await evalJs('window.resonanceFS.getSetting("libraryRoot")', true);
  console.log('libraryRoot actuel :', actuel);
  if (!actuel) { console.error('aucun libraryRoot — abandon'); process.exit(2); }

  // trace de la valeur réelle pour la restauration, toujours
  fs.writeFileSync('C:/Users/azoth/resonance-bac-a-sable/libraryRoot-reel.json', JSON.stringify({ libraryRoot: actuel }));

  if (cible && cible !== 'RESTAURE') {
    const ok = await evalJs(`window.resonanceFS.setSetting("libraryRoot", ${JSON.stringify(cible)})`, true);
    console.log('setSetting ->', cible, ':', ok);
  } else {
    const restaure = JSON.parse(fs.readFileSync('C:/Users/azoth/resonance-bac-a-sable/libraryRoot-reel.json')).libraryRoot;
    const ok = await evalJs(`window.resonanceFS.setSetting("libraryRoot", ${JSON.stringify(restaure)})`, true);
    console.log('RESTAURÉ ->', restaure, ':', ok);
  }
  const relu = await evalJs('window.resonanceFS.getSetting("libraryRoot")', true);
  console.log('libraryRoot relu :', relu);
  process.exit(0);
})().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
