/**
 * Audit indicatif de lisibilité, sur la vraie fenêtre Chromium/Electron via CDP.
 * Les couleurs CSS sont converties par le moteur de rendu, avec composition
 * des fonds/alphas. Les cas non calculables sont signalés, jamais déclarés verts.
 * Cela ne remplace ni les tests d'accessibilité, ni les captures des états.
 *
 *   Resonance.exe --remote-debugging-port=9241
 *   node tools/audit-visuel.mjs 9241 [--strict] [--redact]
 */
import { aaTextThreshold, contrastRatio, effectiveTextColors, luminance, opacity, over, transparent } from './audit-visuel-color.mjs';

const port = process.argv[2] || '9241';
const strict = process.argv.includes('--strict');
const redact = process.argv.includes('--redact');
const display = (row) => redact ? '[texte masqué]' : row.texte;
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('Port CDP invalide.');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let nextId = 1;
const pending = new Map();
let ws;
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('Délai CDP : ' + method)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function connect() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://localhost:${port}/json`, { signal: AbortSignal.timeout(1500) })).json();
      const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
      if (!page) throw new Error('Aucune page');
      ws = new WebSocket(page.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Délai WebSocket')), 2000);
        ws.onopen = () => { clearTimeout(timer); resolve(); };
        ws.onerror = (error) => { clearTimeout(timer); reject(error); };
      });
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        const p = pending.get(m.id);
        if (!p) return;
        clearTimeout(p.timer); pending.delete(m.id);
        if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
      };
      return;
    } catch { ws?.close(); await sleep(500); }
  }
  throw new Error('Fenêtre CDP introuvable ; lancer Resonance avec le port demandé.');
}

// Fonction exécutée dans le navigateur, helpers purs injectés explicitement.
function auditDom() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  const color = (css) => {
    if (colorCache.has(css)) return colorCache.get(css);
    // Canvas sRGB prend en charge les couleurs modernes résolues par Chromium,
    // dont color(srgb ...), rgba à valeurs décimales et color-mix.
    if (!ctx || !CSS.supports('color', css)) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#010203';
    ctx.fillStyle = css;
    if (ctx.fillStyle === '#010203' && css !== '#010203' && css !== 'rgb(1, 2, 3)') {
      // Vérification avec une deuxième sentinelle évitant un faux échec si
      // la couleur réelle est précisément la première sentinelle.
      ctx.fillStyle = '#fafbfc'; ctx.fillStyle = css;
      if (ctx.fillStyle === '#fafbfc') return null;
    }
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const value = { r, g, b, a: a / 255 };
    colorCache.set(css, value); return value;
  };
  // Use exact sRGB parsing for normal computed rgba to avoid unpremultiplying
  // low-alpha colors after the canvas' integer pixel rounding.
  const rgba = (css) => {
    const m = css.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/i);
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : color(css);
  };
  const styleCache = new WeakMap();
  const styleOf = (el) => {
    if (!styleCache.has(el)) styleCache.set(el, getComputedStyle(el));
    return styleCache.get(el);
  };
  const intersect = (r, other) => ({ left: Math.max(r.left, other.left), top: Math.max(r.top, other.top), right: Math.min(r.right, other.right), bottom: Math.min(r.bottom, other.bottom) });
  const nonEmpty = (r) => r.right > r.left && r.bottom > r.top;
  const visible = (el, initialRect) => {
    let r = intersect(initialRect, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    if (!nonEmpty(r)) return false;
    for (let n = el; n; n = n.parentElement) {
      const cs = styleOf(n);
      if (cs.display === 'none' || cs.visibility !== 'visible' || +cs.opacity === 0 || n.inert) return false;
      if (n !== el && /hidden|clip|auto|scroll/.test(`${cs.overflowX} ${cs.overflowY}`)) {
        r = intersect(r, n.getBoundingClientRect());
        if (!nonEmpty(r)) return false;
      }
    }
    // On ne compte pas les éléments derrière une fenêtre modale. Cela ne
    // prétend pas résoudre toute occlusion ou tous les masques CSS complexes.
    const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    const top = document.elementFromPoint(x, y);
    const topDialog = top?.closest('[role="dialog"]');
    return !topDialog || topDialog.contains(el);
  };
  const zone = (el) => el.closest('[role="dialog"]') ? 'dialogue' : el.closest('#app-header') ? 'header' : el.closest('#app-sidebar') ? 'sidebar' : el.closest('#sample-table-container') ? 'liste' : 'centre';
  const disabled = (el) => !!el.closest(':disabled,[aria-disabled="true"]');
  const layersFor = (el) => {
    const layers = [];
    let coverage = transparent();
    for (let n = el; n; n = n.parentElement) {
      const cs = styleOf(n);
      if (cs.mixBlendMode !== 'normal' || cs.filter !== 'none' || (cs.maskImage && cs.maskImage !== 'none')) return { unknown: 'filtre / composition / masque' };
      const background = rgba(cs.backgroundColor);
      if (!background) return { unknown: 'couleur de fond non résolue' };
      if (coverage.a < 1 && cs.backgroundImage !== 'none') return { unknown: 'image / dégradé de fond' };
      const combined = over(coverage, background);
      if (combined.a < 1 && cs.backdropFilter && cs.backdropFilter !== 'none') return { unknown: 'arrière-plan filtré' };
      layers.push({ background, opacity: +cs.opacity });
      coverage = opacity(combined, +cs.opacity);
    }
    return { layers };
  };
  const items = [];
  const collect = (el, text, rect) => {
    if (!text || !visible(el, rect)) return;
    const cs = styleOf(el);
    const px = parseFloat(cs.fontSize), weight = parseFloat(cs.fontWeight);
    const threshold = aaTextThreshold(px, weight);
    const row = { texte: text.slice(0, 40), px, gras: weight >= 700, famille: cs.fontFamily.split(',')[0].replace(/"/g, ''), seuil: threshold, zone: zone(el), disabled: disabled(el) };
    const ink = rgba(cs.color), layers = layersFor(el);
    if (!ink || layers.unknown) { items.push({ ...row, contraste: null, raison: layers.unknown ?? 'couleur texte non résolue' }); return; }
    const visibleColors = effectiveTextColors(ink, layers.layers);
    const ratio = contrastRatio(visibleColors.foreground, visibleColors.background);
    items.push({ ...row, contraste: ratio, faible: !row.disabled && ratio < threshold });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    const t = (node.textContent || '').trim(), el = node.parentElement;
    if (!t || !el || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
    const range = document.createRange(); range.selectNodeContents(node);
    collect(el, t, range.getBoundingClientRect());
  }
  // Les inputs natifs ne portent pas leur valeur comme TextNode. Un
  // placeholder a son propre style pseudo-élément : absent de cette mesure.
  for (const el of document.querySelectorAll('input:not([type="password"]),textarea,select')) {
    if (!/^(checkbox|radio|range|file|hidden|color|button|submit|reset)$/.test(el.type)) {
      const value = el.tagName === 'SELECT' ? el.selectedOptions?.[0]?.textContent : el.value;
      if (value) collect(el, '[valeur de champ]', el.getBoundingClientRect());
    }
  }
  const controls = [];
  for (const el of document.querySelectorAll('button,input,select,textarea,a[href],[role="button"],[role="slider"],[role="separator"][tabindex]')) {
    const rect = el.getBoundingClientRect();
    if (!visible(el, rect) || disabled(el)) continue;
    const name = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title || el.textContent?.trim() || el.labels?.[0]?.textContent || (el.tagName === 'INPUT' && el.type === 'submit' ? el.value || 'submit' : '');
    controls.push({ tag: el.tagName, nom: name ? '[nom présent]' : null, largeur: Math.round(rect.width), hauteur: Math.round(rect.height), zone: zone(el) });
  }
  return { items, controls };
}

try {
  await connect();
  await sleep(500);
  const helpers = [transparent, over, opacity, luminance, contrastRatio, aaTextThreshold, effectiveTextColors].map((fn) => fn.toString()).join('\n');
  const expression = `(() => { ${helpers}\n return (${auditDom.toString()})(); })()`;
  const result = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  const { items, controls } = result.result.value;
  const measured = items.filter((i) => i.contraste !== null && !i.disabled);
  const unknown = items.filter((i) => i.contraste === null && !i.disabled);
  const inactive = items.filter((i) => i.disabled);
  const small = items.filter((i) => i.px < 11 && !i.disabled);
  const weak = measured.filter((i) => i.faible);
  const noName = controls.filter((c) => !c.nom);
  const smallTargets = controls.filter((c) => c.largeur < 24 || c.hauteur < 24);
  const sizes = {};
  for (const it of items) { const key = it.px + (it.gras ? ' gras' : ''); sizes[key] = (sizes[key] ?? 0) + 1; }
  console.log('textes mesurés (actifs)   :', measured.length);
  console.log('textes non mesurés        :', unknown.length, '(fonds/compositions complexes : à contrôler)');
  console.log('textes désactivés         :', inactive.length, '(hors verdict contraste)');
  console.log('distribution taille px   :', JSON.stringify(sizes));
  console.log('sous 11px (cible interne) :', small.length);
  console.log('contraste texte sous AA   :', weak.length);
  for (const i of weak.slice(0, 20)) console.log(`  ${i.contraste.toFixed(2)}:1 / ${i.seuil}:1 — ${i.px}px [${i.zone}] « ${display(i)} »`);
  for (const i of unknown.slice(0, 10)) console.log(`  non mesuré [${i.zone}] « ${display(i)} » : ${i.raison}`);
  console.log('contrôles visibles        :', controls.length);
  console.log('sans nom détecté          :', noName.length, '(heuristique : vérifier arbre accessible)');
  console.log('cibles <24×24 px          :', smallTargets.length, '(présélection ; exceptions/espacement à examiner)');
  if (!measured.length) console.log('Aucun texte actif mesuré : résultat non qualifié.');
  console.log('Audit DOM partiel : pas de certification WCAG, canvas, gradients, états clavier/hover, images et noms accessibles à tester séparément.');
  if (strict && (!measured.length || weak.length || unknown.length)) process.exitCode = 1;
} catch (error) {
  console.error('Audit non réalisé :', String(error)); process.exitCode = 1;
} finally { ws?.close(); }
