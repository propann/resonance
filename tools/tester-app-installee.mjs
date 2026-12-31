/**
 * Test bout-en-bout de l'app INSTALLÉE (pas du dépôt) via le protocole CDP.
 *
 * Le packaging casse ce que le développement ne montre jamais : chemins
 * file:///…app.asar, imports dynamiques dans l'archive, geôle fs. Ce script
 * lance donc l'exe installé avec un port de débogage et pilote la vraie
 * interface : boot de l'atelier, ouverture de la page moteurs par clic réel,
 * chargement du bridge wasm depuis l'asar, touche de clavier jouée, statut
 * MIDI. Sort en code 0 si tout est vert.
 *
 *   node tools/tester-app-installee.mjs            # lance l'exe et teste
 *   node tools/tester-app-installee.mjs 9230       # test d'une app déjà lancée
 *
 * Prérequis : app installée (Resonance-1.0.0-x64.exe), Node ≥ 22 (WebSocket
 * natif). L'exe est lancé avec --remote-debugging-port ; s'il tournait déjà,
 * il est arrêté puis relancé par le script.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const EXE_INSTALLE = 'C:\\Users\\azoth\\AppData\\Local\\Programs\\Resonance\\Resonance.exe';
const PORT_DEFAUT = 9232;

const port = process.argv[2] ?? String(PORT_DEFAUT);
const lanceParScript = process.argv[2] === undefined;

const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- CDP ------------------------------------------------------------------
let nextId = 1;
const pending = new Map();
const consoleErrors = [];
const pageErrors = [];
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
    throw new Error('eval a levé : ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  }
  return r.result.value;
}

/** Poll une expression jusqu'à vrai, ou timeout avec un message clair. */
async function waitFor(expression, { timeout = 30000, step = 500, label = expression.slice(0, 60) } = {}) {
  for (const start = Date.now(); Date.now() - start < timeout; ) {
    if (await evalJs(expression)) return;
    await sleep(step);
  }
  throw new Error('timeout : ' + label);
}

/** Clic réel (press + release au même point — un release ailleurs ne produit
 *  pas d'événement click, et un .click() DOM ne prouve pas le hit-testing). */
async function realClick(selector, fx = 0.5, fy = 0.5) {
  const rect = await evalJs(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width * ${fx}, y: r.y + r.height * ${fy}, w: r.width, h: r.height };
  })()`);
  if (!rect || rect.w === 0) throw new Error('élément introuvable pour clic : ' + selector);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  return rect;
}

async function connecter(portCdp) {
  const targets = await (await fetch(`http://localhost:${portCdp}/json`)).json();
  const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
  if (!page) throw new Error('aucune page dans /json — l\'exe a-t-il démarré ?');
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

async function main() {
  if (!fs.existsSync(EXE_INSTALLE)) {
    console.error('exe installé introuvable : ' + EXE_INSTALLE);
    process.exit(2);
  }

  let enfant = null;
  if (lanceParScript) {
    log('lancement    : ' + EXE_INSTALLE + ' --remote-debugging-port=' + port);
    enfant = spawn(EXE_INSTALLE, ['--remote-debugging-port=' + port], { stdio: 'ignore', detached: false });
  }

  // Le port CDP peut mettre quelques secondes à écouter.
  let url = null;
  for (let i = 0; i < 30 && !url; i++) {
    await sleep(1000);
    try {
      url = await connecter(port);
    } catch {
      /* l'app démarre */
    }
  }
  if (!url) throw new Error('port CDP ' + port + ' jamais prêt');
  log('page         : ' + url);

  // 1. Boot : l'atelier est rendu quand le bouton PAGE MOTEURS existe.
  await waitFor(`!!document.querySelector('button[title^="Page moteurs"]')`, {
    timeout: 45000, label: 'boot — bouton PAGE MOTEURS',
  });
  log('boot         : atelier rendu');

  // 2. Ouvrir la page moteurs par clic réel.
  await realClick('button[title^="Page moteurs"]');
  await waitFor(
    `[...document.querySelectorAll('button')].some(b => b.textContent.includes('Plaits'))`,
    { timeout: 15000, label: 'ouverture page moteurs (liste visible)' },
  );
  log('page moteurs : liste des moteurs rendue');

  // 3. Plaits doit être actif (défaut ou après clic sur son entrée).
  const isPlaitsActive = await evalJs(`(() => {
    const btn = document.querySelector('button[title^="Plaits"]');
    return btn?.className.includes('border-[#A855F7]') ?? false;
  })()`);
  if (!isPlaitsActive) {
    await realClick('button[title^="Plaits"]');
    log('page moteurs : sélection Plaits (clic liste)');
  } else {
    log('page moteurs : Plaits actif par défaut');
  }

  // 4. Le bridge wasm charge depuis l'asar : « v{version} · 16 modèles ».
  await waitFor(
    `!!([...document.querySelectorAll('span')].find(s => /v\\d+\\.\\d+.*modèle/.test(s.textContent)))`,
    { timeout: 45000, label: 'chargement bridge Plaits (version + modèles)' },
  );
  const plaitsInfo = await evalJs(`[...document.querySelectorAll('span')]
    .map(s => s.textContent).find(t => t && /v\\d+\\.\\d+.*modèle/.test(t))`);
  log('bridge       : ' + plaitsInfo);
  const erreurVisible = await evalJs(
    `document.body.textContent.includes('impossible de charger') || document.body.textContent.includes('Échec')`,
  );
  log('erreur panel : ' + (erreurVisible ? 'OUI — à investiguer' : 'aucune'));

  // 5. Clavier jouable : press → allumée, release → retour au repos.
  const nbTouches = await evalJs(`document.querySelectorAll('[title^="Note "]').length`);
  log('clavier      : ' + nbTouches + ' touches');
  if (nbTouches === 0) throw new Error('clavier absent de la page moteurs');

  const avant = await evalJs(`document.querySelector('[title="Note 48"]').className`);
  const pos = await evalJs(`(() => {
    const r = document.querySelector('[title="Note 48"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await sleep(250);
  const pendant = await evalJs(`document.querySelector('[title="Note 48"]').className`);
  const allumee = avant !== pendant;
  log('note 48      : ' + (allumee ? 'allumée pendant le press (className change)' : 'PAS de changement visuel'));
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
  await sleep(150);
  const apres = await evalJs(`document.querySelector('[title="Note 48"]').className`);
  log('note 48      : ' + (apres === avant ? 'relâchée (retour état repos)' : 'toujours différente du repos'));

  // 6. Statut MIDI affiché au-dessus du clavier.
  const midiStatus = await evalJs(`[...document.querySelectorAll('span')]
    .map(s => s.textContent).find(t => t && t.includes('MIDI'))`);
  log('midi statut  : ' + (midiStatus ?? 'ABSENT'));

  // 7. Bilan. Les « Curator DSP error … EncodingError » sont des fichiers de
  //    la bibliothèque que WebAudio ne décode pas (données) : comptés à part.
  const erreursApp = consoleErrors.filter((e) => !/Curator DSP error/.test(e));
  const libIndecodable = [...new Set(consoleErrors.filter((e) => /Curator DSP error/.test(e)))];
  log('erreurs console (app) : ' + (erreursApp.length ? erreursApp.join(' / ') : 'zéro'));
  log('erreurs console (lib) : ' + (libIndecodable.length ? libIndecodable.length + ' fichiers indécodables' : 'zéro'));
  log('exceptions page : ' + (pageErrors.length ? pageErrors.join(' / ') : 'zéro'));

  const ok =
    plaitsInfo && plaitsInfo.includes('16 modèle') &&
    allumee && apres === avant &&
    nbTouches > 0 &&
    erreursApp.length === 0 &&
    pageErrors.length === 0 &&
    !erreurVisible &&
    !!midiStatus;

  if (enfant) {
    // Le script a lancé l'exe : il la referme. Un test sur une app lancée à la
    // main la laisse tourner.
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/PID', String(enfant.pid), '/T', '/F']);
      else enfant.kill();
    } catch { /* déjà partie */ }
  }

  log(ok ? '\n=== TEST APP INSTALLÉE : OK ===' : '\n=== TEST APP INSTALLÉE : ÉCHEC ===');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error('ÉCHEC SCRIPT : ' + e.message);
  console.error('erreurs console vues : ' + JSON.stringify(consoleErrors));
  console.error('exceptions vues : ' + JSON.stringify(pageErrors));
  process.exit(2);
});
