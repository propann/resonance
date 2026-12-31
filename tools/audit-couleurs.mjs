/**
 * Audit de cohérence chromatique : collecte toutes les couleurs réellement
 * affichées (texte, fond, bordure) et compte leurs usages. Une direction
 * artistique tient si la palette est resserrée : les couleurs rares sont
 * des incohérences à harmoniser. Usage : node audit-couleurs.mjs <port>
 */
const port = process.argv[2] || '9247';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextId = 1; const pending = new Map(); let ws;
const send = (m, p = {}) => new Promise((res, rej) => {
  const id = nextId++; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p }));
});
const evalJs = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result.value;

(async () => {
  let ready = false;
  while (!ready) {
    try {
      const targets = await (await fetch(`http://localhost:${port}/json`)).json();
      const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res } = pending.get(m.id); pending.delete(m.id); res(m.result); } };
        ready = true;
      }
    } catch { await sleep(1000); }
  }
  await sleep(4000);

  const res = await evalJs(`(() => {
    const vus = new Set();
    const couleurs = {};
    const note = (kind, c, exemple) => {
      const k = kind + ' ' + c;
      if (!couleurs[k]) couleurs[k] = { kind, c, n: 0, exemples: [] };
      couleurs[k].n++;
      if (couleurs[k].exemples.length < 2) couleurs[k].exemples.push(exemple.slice(0, 30));
    };
    for (const el of document.querySelectorAll('button, span, div, p, h1, h2, h3, li, td, input, label')) {
      if (vus.has(el)) continue;
      vus.add(el);
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.y < 0 || r.y > window.innerHeight) continue;
      const cs = getComputedStyle(el);
      const txt = (el.textContent || '').trim();
      // couleur de texte : seulement si l'élément porte du texte directement
      if (txt && [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent || '').trim())) {
        note('texte', cs.color, txt);
      }
      if (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
        note('fond', cs.backgroundColor, txt || el.className.slice(0, 25));
      }
      if (cs.borderColor && !cs.borderColor.includes('rgba(0, 0, 0, 0)')) {
        for (const b of cs.borderColor.split(' ')) {
          if (b && b !== 'rgba(0, 0, 0, 0)' && b !== cs.color) note('bord', b, txt || el.className.slice(0, 25));
        }
      }
    }
    return JSON.stringify(Object.values(couleurs));
  })()`);

  const items = JSON.parse(res);
  const parKind = { texte: [], fond: [], bord: [] };
  for (const it of items) parKind[it.kind].push(it);
  for (const k of ['texte', 'fond', 'bord']) {
    parKind[k].sort((a, b) => b.n - a.n);
    console.log('=== ' + k.toUpperCase() + ' : ' + parKind[k].length + ' couleurs distinctes ===');
    for (const it of parKind[k]) {
      const marqueur = it.n === 1 ? '  <-- unique (incohérence ?)' : it.n <= 3 ? '  <-- rare' : '';
      console.log('  ' + String(it.n).padStart(4) + '×  ' + it.c.padEnd(22) + marqueur);
      if (marqueur) console.log('         ex: « ' + it.exemples[0] + ' »');
    }
  }
  process.exit(0);
})();
