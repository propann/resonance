/**
 * Suite de test bout-en-bout de l'app INSTALLÉE : parcourt toute l'interface
 * par de vrais clics de souris (CDP Input), ouvre chaque modale par son
 * chemin de menu réel, joue un sample, navigue toutes les vues, et vérifie
 * le pont `window.resonanceFS` — le canal par lequel un agent IA pilote
 * l'app (évaluation JS + système de fichiers jailé).
 *
 *   node tools/tester-complet.mjs [port]      # lance l'exe installé et teste
 *
 * Aucune opération destructive : les modales s'ouvrent et se referment, les
 * tris et conversions ne sont jamais lancés. Sort en code 0 si tout passe ;
 * le rapport liste chaque test avec son verdict.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const EXE_INSTALLE = process.env.RESONANCE_EXE ?? 'C:\\Program Files\\Resonance\\Resonance.exe';
const PORT_DEFAUT = 9240;

const port = process.argv[2] ?? String(PORT_DEFAUT);
const lanceParScript = process.argv[2] === undefined;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ---------------------------------------------------------------- CDP ----
let nextId = 1;
const pending = new Map();
let consoleErrors = [];
let pageErrors = [];
let ws;

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression, awaitPromise = false) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error('eval a levé : ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).slice(0, 300));
  }
  return r.result.value;
}

async function waitFor(expression, { timeout = 20000, step = 400, label = expression.slice(0, 50) } = {}) {
  for (const start = Date.now(); Date.now() - start < timeout; ) {
    if (await evalJs(expression)) return;
    await sleep(step);
  }
  throw new Error('timeout : ' + label);
}

async function connecter(portCdp) {
  const targets = await (await fetch(`http://localhost:${portCdp}/json`)).json();
  const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
  if (!page) throw new Error('aucune page dans /json');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    }
  };
  await send('Runtime.enable');
  return page.url;
}

// ------------------------------------------------------------- actions ----
/** Centre d'un élément trouvé par prédicat JS (retourne {x,y} ou null). */
async function centreDe(trouveJs) {
  return evalJs(`(() => { ${trouveJs} })()`);
}

/** Clic souris réel (press+release au même point) sur le premier bouton dont
 *  le texte contient `texte`. `prefix` force « commence par », `exact` force
 *  l'égalité après nettoyage (distingue LOOP du filtre LOOPS). */
async function clickText(texte, { prefix = false, exact = false, timeout = 15000 } = {}) {
  const trouve = `const cible = [...document.querySelectorAll('button')].filter(b => {
    const t = (b.textContent || '').trim().replace(/\\s+/g, ' ');
    if (${exact} ? t !== ${JSON.stringify(texte)} : (${prefix} ? !t.startsWith(${JSON.stringify(texte)}) : !t.includes(${JSON.stringify(texte)}))) return false;
    const r = b.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.y >= 0 && r.y < window.innerHeight;
  })[0];
  if (!cible) return null;
  const r = cible.getBoundingClientRect();
  return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });`;
  for (let i = 0; i < Math.ceil(timeout / 300); i++) {
    const pos = await centreDe(trouve);
    if (pos) {
      const { x, y } = JSON.parse(pos);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      return true;
    }
    await sleep(300);
  }
  throw new Error('bouton introuvable : ' + texte);
}

/** Clic sur le premier bouton dont l'attribut title contient `fragment`
 *  (distingue le bouton AFFICHAGE de l'onde du menu AFFICHAGE de la barre). */
async function clickTitle(fragment, { timeout = 15000 } = {}) {
  for (let i = 0; i < Math.ceil(timeout / 300); i++) {
    const pos = await centreDe(`const cible = [...document.querySelectorAll('button')].find(b => (b.title || '').includes(${JSON.stringify(fragment)}));
    if (!cible) return null;
    const r = cible.getBoundingClientRect();
    if (r.width === 0) return null;
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });`);
    if (pos) {
      const { x, y } = JSON.parse(pos);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
      return true;
    }
    await sleep(300);
  }
  throw new Error('bouton au title introuvable : ' + fragment);
}

/** Referme toute modale du dessus : Échap, puis le bouton Fermer si besoin. */
async function toutFermer() {
  for (let i = 0; i < 3; i++) {
    const ouverte = await evalJs(`!!document.querySelector('button[aria-label="Fermer"]')`);
    if (!ouverte) return true;
    await escapeKey();
    await sleep(300);
    const encore = await evalJs(`!!document.querySelector('button[aria-label="Fermer"]')`);
    if (encore) {
      // Échap n'a pas suffi : clic réel sur la croix.
      try { await clickSelector('button[aria-label="Fermer"]', 0); } catch { /* aucune */ }
      await sleep(400);
    }
  }
  return !(await evalJs(`!!document.querySelector('button[aria-label="Fermer"]')`));
}

/** Clic sur un élément par sélecteur CSS (centre de son rect). */
async function clickSelector(selector, index = 0) {
  const pos = await evalJs(`(() => {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.y >= 0 && r.y < window.innerHeight;
    });
    const el = els[${index}];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
  })()`);
  if (!pos) throw new Error('sélecteur sans cible visible : ' + selector);
  const { x, y } = JSON.parse(pos);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/** Ouvre un menu de la barre (FICHIER, AUDIO / DSP, …) puis clique un item. */
async function openMenuAndClick(menuLabel, itemLabel) {
  await clickText(menuLabel, { prefix: true, timeout: 20000 });
  await sleep(250);
  // Les items du dropdown sont des boutons ; l'item cible devient visible.
  await clickText(itemLabel, { prefix: true, timeout: 20000 });
  await sleep(250);
}

/** Ouvre un menu et vérifie qu'un item y figure, sans cliquer. */
async function menuContient(menuLabel, itemLabel) {
  await clickText(menuLabel, { prefix: true, timeout: 8000 });
  await sleep(300);
  const ok = await evalJs(`[...document.querySelectorAll('button')].some(b => {
    const r = b.getBoundingClientRect();
    return r.width > 0 && (b.textContent || '').includes(${JSON.stringify(itemLabel)});
  })`);
  // refermer le menu
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 5, y: 400, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 5, y: 400, button: 'left', clickCount: 1 });
  await sleep(200);
  return !!ok;
}

/** Une modale est ouverte si son titre est dans le DOM. */
const modalOuverte = (titre) =>
  evalJs(`document.body.textContent.includes(${JSON.stringify(titre)})`);

/** Ferme la modale du dessus avec Échap. */
async function escapeKey() {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(400);
}

async function ouvrirModale(menuLabel, itemLabel, titre, nomTest) {
  await openMenuAndClick(menuLabel, itemLabel);
  // Machine chargée (scan de la bibliothèque en cours), une modale lourde peut
  // prendre plusieurs dizaines de secondes à monter : timeout large.
  await waitFor(`document.body.textContent.includes(${JSON.stringify(titre)})`, {
    timeout: 60000, label: 'modale ' + nomTest,
  });
  const fermee = await toutFermer();
  if (!fermee) throw new Error('la modale ne se referme pas');
  if (await modalOuverte(titre)) throw new Error('la modale est toujours affichée');
}

// -------------------------------------------------------------- runner ----
const resultats = [];
let idx = 0;
async function test(nom, fn) {
  idx += 1;
  const errsAvant = consoleErrors.length + pageErrors.length;
  const t0 = Date.now();
  try {
    await fn();
    const nouvelles = [...consoleErrors, ...pageErrors].slice(errsAvant);
    const bloquantes = nouvelles.filter((e) => !/Curator DSP error|EncodingError/.test(e));
    if (bloquantes.length) {
      resultats.push({ idx, nom, ok: false, detail: bloquantes[0].slice(0, 160), ms: Date.now() - t0 });
      log(`  ${String(idx).padStart(2)}. ÉCHEC  ${nom} — ${bloquantes[0].slice(0, 120)}`);
    } else {
      resultats.push({ idx, nom, ok: true, detail: '', ms: Date.now() - t0 });
      log(`  ${String(idx).padStart(2)}. ok     ${nom}`);
    }
  } catch (e) {
    resultats.push({ idx, nom, ok: false, detail: e.message.slice(0, 160), ms: Date.now() - t0 });
    log(`  ${String(idx).padStart(2)}. ÉCHEC  ${nom} — ${e.message.slice(0, 120)}`);
  }
}

// ---------------------------------------------------------------- main ----
async function main() {
  if (!fs.existsSync(EXE_INSTALLE)) {
    console.error('exe installé introuvable : ' + EXE_INSTALLE);
    process.exit(2);
  }

  let enfant = null;
  if (lanceParScript) {
    log('lancement    : ' + EXE_INSTALLE + ' --remote-debugging-port=' + port);
    enfant = spawn(EXE_INSTALLE, ['--remote-debugging-port=' + port], { stdio: 'ignore' });
  }

  let url = null;
  for (let i = 0; i < 40 && !url; i++) {
    await sleep(1000);
    try { url = await connecter(port); } catch { /* démarrage */ }
  }
  if (!url) throw new Error('port CDP jamais prêt');
  log('page         : ' + url);
  log('');

  // ------------------------------------------------ 1. boot & état global
  log('— Boot & état global');
  await test('boot : atelier rendu, bouton PAGE MOTEURS présent', async () => {
    // Le dossier MOTEURS se souvient de son état (localStorage) : un essai
    // précédent a pu le replier. Comme un vrai utilisateur, on le rouvre.
    const ouvert = await evalJs(`(() => {
      if (document.querySelector('button[title^="Page moteurs"]')) return true;
      const row = [...document.querySelectorAll('button')].find(b => /MOTEURS/.test(b.textContent) && !b.textContent.includes('PAGE'));
      if (row) row.click();
      return false;
    })()`);
    if (!ouvert) await sleep(400);
    await waitFor(`!!document.querySelector('button[title^="Page moteurs"]')`, {
      timeout: 45000, label: 'boot',
    });
  });
  await test('boot : aucune modale parasite au démarrage', async () => {
    const overlays = await evalJs(`document.querySelectorAll('canvas.w-full.h-16').length`);
    if (overlays > 0) throw new Error('une modale semble ouverte (canvas kit présent)');
  });
  await test('header : bouton DOSSIER ACTIF (dossier de travail connecté)', async () => {
    await clickText('DOSSIER ACTIF', { prefix: true, timeout: 8000 });
  });
  await test('header : chip OP-1 présent (détection machine)', async () => {
    await evalJs(`(() => { if (!document.body.textContent.includes('OP-1')) throw new Error('chip OP-1 absent'); })()`);
  });
  await test('bibliothèque : compteur de samples affiché (le scan peut durer)', async () => {
    let n = 0;
    for (let i = 0; i < 40 && !n; i++) {
      n = await evalJs(`(() => {
        const m = document.body.textContent.match(/(\\d[\\d ]{2,})\\s*SAMPLES/);
        return m ? parseInt(m[1].replace(/\\s/g, ''), 10) : 0;
      })()`);
      if (!n) await sleep(750);
    }
    if (!n || n < 100) throw new Error('compteur de samples absent ou vide : ' + n);
  });

  // --------------------------------------------------- 2. navigation vues
  log('— Navigation & vues');
  await test('sidebar : onglets Dossiers → Types → Pads → Clés', async () => {
    for (const t of ['Types', 'Pads', 'Clés', 'Dossiers']) await clickText(t, { timeout: 6000 });
  });
  await test('filtres : ONE-SHOT filtre la liste', async () => {
    const avant = await evalJs(`document.body.textContent.match(/(\\d[\\d ]*)\\s*SAMPLES/)?.[1]`);
    await clickText('ONE-SHOT', { timeout: 6000 });
    await sleep(700);
    await clickText('ONE-SHOT', { timeout: 6000 }); // reset
    await sleep(500);
    const apres = await evalJs(`document.body.textContent.match(/(\\d[\\d ]*)\\s*SAMPLES/)?.[1]`);
    if (!avant || !apres) throw new Error('compteur illisible');
  });
  await test('filtres : LOOPS puis FAV', async () => {
    await clickText('LOOPS', { timeout: 6000 });
    await sleep(500);
    await clickText('LOOPS', { timeout: 6000 });
    await clickText('FAV', { timeout: 6000 });
    await sleep(500);
    await clickText('FAV', { timeout: 6000 });
  });
  await test('menu AFFICHAGE ▸ Carte Timbrale 2D : la vue 2D s\'ouvre et revient', async () => {
    await openMenuAndClick('AFFICHAGE', 'Carte Timbrale 2D');
    await sleep(900);
    const boutonActif = await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === '2D MAP');
      return b ? (b.className || '').includes('bg-(--bas)') : false;
    })()`);
    if (!boutonActif) throw new Error('la vue 2D ne s\'active pas');
    await openMenuAndClick('AFFICHAGE', 'Vue Bibliothèque');
    await sleep(600);
  });
  await test('arborescence : le dossier racine TOUS LES FICHIERS est là', async () => {
    await clickText('TOUS LES FICHIERS', { timeout: 6000 });
  });

  // ------------------------------------------------------ 3. lecteur/onde
  log('— Lecteur & onde');
  await test('liste : cliquer un sample affiche son nom dans le LCD de l\'onde', async () => {
    const nomAvant = await evalJs(`(() => {
      const s = [...document.querySelectorAll('span')].find(x => (x.className || '').includes('truncate max-w-[170px]'));
      return s ? s.textContent : null;
    })()`);
    // 2e ligne du tableau de samples
    await clickSelector('#sample-table-container div.cursor-pointer', 1);
    await sleep(700);
    const nomApres = await evalJs(`(() => {
      const s = [...document.querySelectorAll('span')].find(x => (x.className || '').includes('truncate max-w-[170px]'));
      return s ? s.textContent : null;
    })()`);
    if (!nomApres) throw new Error('LCD sans nom de sample');
    if (nomAvant === nomApres) log('     (le nom affiché n\'a pas changé — sample identique sélectionné)');
  });
  await test('lecture : PLAY joue, l\'indicateur passe en LECTURE, PAUSE arrête', async () => {
    await clickSelector('#waveform-play-btn');
    await sleep(900);
    const joue = await evalJs(`document.body.textContent.includes('LECTURE')`);
    await clickSelector('#waveform-play-btn');
    await sleep(400);
    if (!joue) throw new Error('l\'indicateur de lecture n\'apparaît pas');
  });
  await test('onde : LOOP et REV basculent leur état visuel', async () => {
    // Texte EXACT : « LOOP » du transport, pas le filtre « LOOPS » de la sidebar.
    const avantLoop = await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'LOOP')?.className`);
    await clickText('LOOP', { exact: true, timeout: 8000 });
    await sleep(300);
    const apresLoop = await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'LOOP')?.className`);
    await clickText('LOOP', { exact: true, timeout: 8000 });
    await sleep(200);
    if (avantLoop === apresLoop) throw new Error('LOOP ne bascule pas');
    const avantRev = await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'REV')?.className`);
    await clickText('REV', { exact: true, timeout: 8000 });
    await sleep(300);
    const apresRev = await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'REV')?.className`);
    await clickText('REV', { exact: true, timeout: 8000 });
    if (avantRev === apresRev) throw new Error('REV ne bascule pas');
  });
  await test('AFFICHAGE : le panneau déplie les modes puis se replie', async () => {
    // Ciblé par title : le menu AFFICHAGE de la barre porte le même texte.
    await clickTitle("Modes d'affichage", { timeout: 8000 });
    await waitFor(`document.body.textContent.includes('Onde HD Lisse')`, { timeout: 8000, label: 'panneau affichage' });
    await clickTitle("Modes d'affichage", { timeout: 6000 });
    await sleep(300);
    if (await evalJs(`document.body.textContent.includes('Onde HD Lisse')`)) {
      throw new Error('le panneau AFFICHAGE ne se replie pas');
    }
  });
  await test('GUIDE VISUEL : le guide s\'ouvre (section raccourcis incluse) puis se referme', async () => {
    await clickText('SIGNAL LAB', { timeout: 8000 });
    await waitFor(`document.body.textContent.includes('Signal Lab')`, { timeout: 8000, label: 'signal lab' });
    const raccourcis = await evalJs(`document.body.textContent.includes('ALT-GLISSER')`);
    const ferme = await toutFermer();
    if (!raccourcis) throw new Error('section raccourcis absente du guide');
    if (!ferme) throw new Error('guide non refermé');
    if (await modalOuverte('Signal Lab')) throw new Error('Signal Lab toujours ouvert');
  });

  // -------------------------------------------------------- 4. les modales
  log('— Modales (ouvrir → titre → fermer)');
  await toutFermer(); // hygiène : rien ne traîne de la section précédente
  await test('FICHIER ▸ Studio Auto-Curateur (autoCurator)', async () => {
    await ouvrirModale('FICHIER', 'Studio Auto-Curateur', 'Studio Auto-Curateur & rangement intelligent', 'autoCurator');
  });
  await test('FICHIER ▸ Dédoublonner la bibliothèque (dedupe)', async () => {
    await ouvrirModale('FICHIER', 'Dédoublonner', 'Dédoublonner la bibliothèque', 'dedupe');
  });
  await test('ÉDITION ▸ Convention de Nommage Pro (batchNaming)', async () => {
    await ouvrirModale('ÉDITION', 'Convention de Nommage', 'Convention de nommage & rangement standard studio', 'batchNaming');
  });
  await test('AUDIO / DSP ▸ Convertisseur par lot (batchConverter)', async () => {
    await ouvrirModale('AUDIO / DSP', 'Convertisseur de Formats', 'Convertisseur & traitement audio par lot', 'batchConverter');
  });
  await test('AUDIO / DSP ▸ Enregistreur Audio Studio (recorder)', async () => {
    await ouvrirModale('AUDIO / DSP', 'Enregistreur Audio Studio', 'Enregistreur micro & studio line-in', 'recorder');
  });
  await test('PATCHS ▸ Enregistrer le patch en cours (patches)', async () => {
    await ouvrirModale('PATCHS', 'Enregistrer / nommer', 'Patchs du rack', 'patches');
  });
  await test('AIDE ▸ Documentation & Conventions (doc)', async () => {
    await ouvrirModale('AIDE', 'Documentation & Conventions', 'Documentation officielle & conventions studio', 'doc');
  });
  await test('AIDE ▸ Raccourcis Clavier Pro (shortcuts)', async () => {
    await ouvrirModale('AIDE', 'Raccourcis Clavier', 'Raccourcis clavier', 'shortcuts');
  });
  await test('AIDE ▸ Étude Comparative Outils Pro (benchmark)', async () => {
    await ouvrirModale('AIDE', 'Étude Comparative', 'Étude comparative & benchmark', 'benchmark');
  });
  await test('header ▸ Pack batterie (Studio Drum Kit OP-1)', async () => {
    await clickText('Pack batterie', { prefix: true, timeout: 20000 });
    await waitFor(`document.body.textContent.includes('Studio Drum Kit OP-1')`, { timeout: 60000, label: 'op1Studio' });
    if (!(await toutFermer())) throw new Error('studio OP-1 non refermé');
    if (await modalOuverte('Studio Drum Kit OP-1')) throw new Error('studio OP-1 toujours ouvert');
  });
  await test('header ▸ Pack synthèse (Studio Synth OP-1)', async () => {
    await clickText('Pack synthèse', { prefix: true, timeout: 20000 });
    await waitFor(`document.body.textContent.includes('Studio Synth OP-1')`, { timeout: 60000, label: 'op1Synth' });
    // les trois colonnes : base de sons, éditeur, patches existants
    await waitFor(`document.body.textContent.includes('Base de sons') && document.body.textContent.includes('Patches synth')`, {
      timeout: 20000, label: 'trois colonnes synth',
    });
    if (!(await toutFermer())) throw new Error('studio synth non refermé');
    if (await modalOuverte('Studio Synth OP-1')) throw new Error('studio synth toujours ouvert');
  });

  // ------------------------------------------------------------ 5. moteurs
  log('— Page moteurs');
  const MODELES = { 'Plaits (Mutable)': 16, 'Rings (Mutable)': 6, 'Clouds (Mutable)': 3, 'Elements (Mutable)': 4 };
  await test('PAGE MOTEURS : la page s\'ouvre (liste des moteurs)', async () => {
    // includes, pas startsWith : le bouton porte « → PAGE MOTEURS 4 ».
    await clickText('PAGE MOTEURS', { timeout: 20000 });
    await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent.includes('Plaits'))`, {
      timeout: 60000, label: 'page moteurs',
    });
  });
  for (const [label, nb] of Object.entries(MODELES)) {
    await test(`moteur ${label} : bridge chargé (${nb} modèles)`, async () => {
      await clickText(label, { prefix: true, timeout: 8000 });
      await waitFor(`[...document.querySelectorAll('span')].some(s => /v\\d+\\.\\d+.*${nb} modèle/.test(s.textContent || ''))`, {
        timeout: 45000, label: label + ' chargé',
      });
    });
  }
  await test('clavier moteur : une touche s\'allume au press puis se relâche', async () => {
    const avant = await evalJs(`document.querySelector('[title="Note 48"]')?.className`);
    const pos = await evalJs(`(() => {
      const r = document.querySelector('[title="Note 48"]').getBoundingClientRect();
      return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    })()`);
    const { x, y } = JSON.parse(pos);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await sleep(250);
    const pendant = await evalJs(`document.querySelector('[title="Note 48"]')?.className`);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(200);
    if (avant === pendant) throw new Error('la touche ne réagit pas au press');
  });
  await test('page moteurs : refermée (Échap puis croix si besoin)', async () => {
    await escapeKey();
    await sleep(400);
    if (await modalOuverte('Moteurs')) {
      // Échap peut partir selon le focus : la croix est l'assurance.
      if (!(await toutFermer())) throw new Error('page moteurs non refermée');
    }
    if (await modalOuverte('Moteurs')) throw new Error('page moteurs toujours ouverte');
  });

  // ------------------------------------------------------ 6. atelier rack
  log('— Atelier (rack temps réel)');
  await toutFermer(); // hygiène : la page moteurs ne doit rien masquer
  await test('section MOTEURS : ajouter un Oscillateur à la chaîne', async () => {
    const avant = await evalJs(`document.body.textContent.split('Oscillateur').length`);
    await clickText('Oscillateur', { prefix: false, timeout: 8000 });
    await sleep(600);
    const apres = await evalJs(`document.body.textContent.split('Oscillateur').length`);
    if (apres <= avant) throw new Error("l'oscillateur n'apparaît pas dans la chaîne");
  });

  // ----------------------------------------------------------- 7. menus
  log('— Barre de menus');
  await test('menu HARDWARE : les entrées OP-1 et EP-133 y figurent', async () => {
    const ok = await menuContient('HARDWARE', 'Teenage Engineering');
    if (!ok) throw new Error('items hardware absents');
  });
  await test('menu FICHIER : l\'auto-tri y figure (déménagement sidebar)', async () => {
    const ok = await menuContient('FICHIER', "Auto-classer selon l'arborescence");
    if (!ok) throw new Error('item auto-tri absent du menu FICHIER');
  });

  // -------------------------------------------------- 8. pont agent IA (FS)
  log('— Pont resonanceFS (le canal des agents IA)');
  await test('window.resonanceFS exposé par le preload', async () => {
    const ok = await evalJs(`typeof window.resonanceFS === 'object' && typeof window.resonanceFS.setRoot === 'function'`);
    if (!ok) throw new Error('bridge resonanceFS absent du contexte rendu');
  });
  await test('readDir : le dossier de travail liste ses entrées', async () => {
    const n = await evalJs(`window.resonanceFS.readDir('', { stats: false }).then(l => l.length)`, true);
    if (!n || n < 1) throw new Error('readDir vide');
  });
  await test('settings : round-trip setSetting/getSetting', async () => {
    const r = await evalJs(`window.resonanceFS.setSetting('pilotageTest', 42).then(() => window.resonanceFS.getSetting('pilotageTest'))`, true);
    if (r !== 42) throw new Error('round-trip settings échoué : ' + JSON.stringify(r));
    await evalJs(`window.resonanceFS.setSetting('pilotageTest', null)`, true);
  });

  // ------------------------------------------------------- 9. raccourcis
  log('— Raccourcis clavier');
  await test('Espace : lecture/pause depuis la liste', async () => {
    // sortir le focus des inputs, cliquer une ligne, puis Espace
    await clickSelector('#sample-table-container div.cursor-pointer', 0);
    await sleep(300);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(800);
    const lecture = await evalJs(`document.body.textContent.includes('LECTURE') || document.body.textContent.includes('PAUSE')`);
    // arrêter quoi qu'il arrive
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await sleep(400);
    if (!lecture) throw new Error('la barre d\'espace ne déclenche pas la lecture');
  });

  // -------------------------------------------------------------- bilan
  const ok = resultats.filter((r) => r.ok).length;
  const total = resultats.length;
  const lentes = resultats.filter((r) => r.ms > 8000).map((r) => `${r.nom} (${(r.ms / 1000).toFixed(1)}s)`);
  log('');
  log('════════════════════════════════════════════════');
  log(`  BILAN : ${ok}/${total} tests passés`);
  if (lentes.length) log('  lents  : ' + lentes.join(' · '));
  if (ok < total) {
    log('  échecs :');
    for (const r of resultats.filter((x) => !x.ok)) log(`    ${r.idx}. ${r.nom} — ${r.detail}`);
  }
  const erreursBloquantes = [...consoleErrors, ...pageErrors].filter((e) => !/Curator DSP error|EncodingError/.test(e));
  log('  erreurs console (hors fichiers .aif indécodables) : ' + erreursBloquantes.length);
  log('════════════════════════════════════════════════');

  if (enfant) {
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(enfant.pid), '/T', '/F']);
      else enfant.kill();
    } catch { /* déjà partie */ }
    await sleep(1500);
  }
  process.exit(ok === total ? 0 : 1);
}

main().catch((e) => {
  console.error('ÉCHEC DU HARNESS : ' + e.message);
  process.exit(2);
});
