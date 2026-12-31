/**
 * Audit de lisibilité de l'interface, mesuré sur l'app réelle via CDP.
 * Pour chaque texte visible : taille de police réelle, contraste contre le
 * fond effectif, et famille. Un texte est signalé si taille < 11px ou
 * contraste < 4.5 (WCAG AA texte courant ; 3:1 pour le grand texte ≥ 18px).
 *
 *   Resonance.exe --remote-debugging-port=9241
 *   node audit-visuel.mjs 9241
 */
const port = process.argv[2] || '9241';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextId = 1; const pending = new Map(); let ws;
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
});
const evalJs = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true })).result.value;

// connexion
let ready = false;
while (!ready) {
  try {
    const targets = await (await fetch(`http://localhost:${port}/json`)).json();
    const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
    if (page) {
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) { const { res } = pending.get(m.id); pending.delete(m.id); res(m.result); }
      };
      ready = true;
    }
  } catch { await sleep(1000); }
}
await sleep(3000);

const audit = await evalJs(`(() => {
  const lum = (r, g, b) => {
    const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const parse = (c) => {
    const m = c.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
  };
  const fondEffectif = (el) => {
    let n = el;
    while (n && n !== document.documentElement) {
      const bg = getComputedStyle(n).backgroundColor;
      const p = parse(bg);
      if (p && p.a > 0.85) return p;
      n = n.parentElement;
    }
    return { r: 10, g: 10, b: 14, a: 1 }; // fond global sombre de l'app
  };
  const contrast = (fg, bg) => {
    const l1 = lum(fg.r, fg.g, fg.b), l2 = lum(bg.r, bg.g, bg.b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const items = [];
  const vus = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const t = (node.textContent || '').trim();
    if (!t || t.length < 2) continue;
    const el = node.parentElement;
    if (!el || vus.has(el)) continue;
    vus.add(el);
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.y < 0 || r.y > window.innerHeight || r.x < 0 || r.x > window.innerWidth) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.3) continue;
    const fg = parse(cs.color);
    if (!fg) continue;
    const bg = fondEffectif(el);
    const fs = parseFloat(cs.fontSize);
    const c = contrast(fg, bg);
    items.push({
      texte: t.slice(0, 40),
      px: Math.round(fs * 10) / 10,
      gras: +cs.fontWeight >= 600,
      famille: cs.fontFamily.split(',')[0].replace(/"/g, ''),
      contraste: Math.round(c * 10) / 10,
      zone: (() => {
        const header = document.querySelector('#app-header');
        if (header && header.contains(el)) return 'header';
        const aside = document.querySelector('aside');
        if (aside && aside.contains(el)) return 'sidebar';
        const st = document.querySelector('#sample-table-container');
        if (st && st.contains(el)) return 'liste';
        return 'centre';
      })(),
    });
  }
  return JSON.stringify(items);
})()`);

const items = JSON.parse(audit);
const parTaille = {};
for (const it of items) {
  const clef = it.px + (it.gras ? ' gras' : '');
  parTaille[clef] = (parTaille[clef] ?? 0) + 1;
}
const tropPetits = items.filter((i) => i.px < 11);
const faibleContra = items.filter((i) => (i.px >= 18 ? i.contraste < 3 : i.contraste < 4.5));

console.log('textes mesurés           :', items.length);
console.log('répartition des tailles   :');
const cles = Object.keys(parTaille).sort((a, b) => parseFloat(a) - parseFloat(b));
for (const k of cles) console.log('   ' + k.padEnd(8) + 'px : ' + parTaille[k] + ' textes');
console.log('sous 11px (illisible)    :', tropPetits.length);
const zonesPetites = {};
for (const i of tropPetits) zonesPetites[i.zone] = (zonesPetites[i.zone] ?? 0) + 1;
console.log('   par zone :', JSON.stringify(zonesPetites));
const famillesPetites = {};
for (const i of tropPetits) famillesPetites[i.famille] = (famillesPetites[i.famille] ?? 0) + 1;
console.log('   par police :', JSON.stringify(famillesPetites));
console.log('contraste sous WCAG AA   :', faibleContra.length);
for (const i of faibleContra.slice(0, 12)) {
  console.log('   ' + i.contraste + ':1  ' + i.px + 'px  [' + i.zone + ']  « ' + i.texte.slice(0, 34) + ' »');
}
process.exit(0);
