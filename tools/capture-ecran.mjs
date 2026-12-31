/**
 * Capture d'écran de l'app via CDP + audit chromatique rapide.
 *
 *   Resonance.exe --remote-debugging-port=9222   (ou npx electron desktop/main.cjs)
 *   node tools/capture-ecran.mjs [nom-sortie] [secondes-attente]
 *
 * Sauvegarde le PNG et affiche la répartition pixels clairs/sombres.
 */
import { writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const PORT = 9222;
const name = process.argv[2] ?? 'capture';
const waitSec = Number(process.argv[3] ?? 8);

const targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json());
const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
if (!page) {
  console.error('Aucune page. Lancer avec --remote-debugging-port=' + PORT);
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});

ws.addEventListener('open', async () => {
  try {
    await send('Page.enable');
    await send('Runtime.enable');
    // attendre le rendu (boot + scan bibliothèque)
    await new Promise((r) => setTimeout(r, waitSec * 1000));
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = `C:/Users/azoth/AppData/Local/Temp/capture-${name}.png`;
    writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log('PNG: ' + out);

    // inventaire chromatique DOM
    const inv = await send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const counts = new Map();
        for (const el of document.querySelectorAll('*')) {
          const cs = getComputedStyle(el);
          for (const p of ['backgroundColor', 'color']) {
            const v = cs[p];
            if (v && v !== 'rgba(0, 0, 0, 0)') counts.set(p + '|' + v, (counts.get(p + '|' + v) ?? 0) + 1);
          }
        }
        return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24)
          .map(([k, n]) => n + 'x ' + k).join('\\n');
      })()`,
    });
    console.log('--- inventaire DOM ---');
    console.log(inv.result.value);
    process.exit(0);
  } catch (e) {
    console.error('erreur: ' + e.message);
    process.exit(1);
  }
});
