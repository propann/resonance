/**
 * Contrôle du paquet Electron : ce que `main.cjs` demande doit être dedans.
 *
 * L'app installée du 29/12 ne démarrait pas : `desktop/main.cjs` fait
 * `require('./fsJail.cjs')`, mais `package.json` ne listait que `main.cjs` et
 * `preload.cjs`. Le module était donc absent de `app.asar`, et l'erreur
 * n'apparaît qu'au lancement de l'app installée — jamais en développement.
 *
 *   node tools/verifier-paquet.mjs [chemin/app.asar]
 *
 * Sort en code 1 dès qu'un fichier requis manque, pour être utilisable dans une
 * chaîne de build.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const charger = createRequire(import.meta.url);

/** Le paquet peut être à trois endroits selon la façon dont le build a été lancé. */
function trouverPaquet() {
  if (process.argv[2]) return process.argv[2];
  const candidats = [
    path.resolve(process.cwd(), '..', '..', 'resonance-release', 'win-unpacked', 'resources', 'app.asar'),
    path.resolve(process.cwd(), '..', 'resonance-release', 'win-unpacked', 'resources', 'app.asar'),
    path.resolve(process.cwd(), 'release', 'win-unpacked', 'resources', 'app.asar'),
  ];
  return candidats.find((c) => fs.existsSync(c)) ?? candidats[0];
}

const asarPath = trouverPaquet();

if (!fs.existsSync(asarPath)) {
  console.error(`paquet introuvable : ${asarPath}`);
  process.exit(2);
}

const asar = charger('@electron/asar');
const contenu = asar.listPackage(asarPath).map((p) => p.replace(/\\/g, '/').replace(/^\//, ''));
const dedans = new Set(contenu);

const lire = (nom) => asar.extractFile(asarPath, nom).toString('utf8');

const problemes = [];

// 1. Le point d'entrée et le preload.
for (const obligatoire of ['package.json', 'desktop/main.cjs', 'desktop/preload.cjs', 'dist/index.html']) {
  if (!dedans.has(obligatoire)) problemes.push(`manquant : ${obligatoire}`);
}

// 2. Tout ce que le processus principal charge en chemin relatif.
if (dedans.has('desktop/main.cjs')) {
  const main = lire('desktop/main.cjs');
  const requis = [...main.matchAll(/require\((['"])(\.\/[^'"]+)\1\)/g)].map((m) => m[2]);
  for (const relatif of requis) {
    const cible = path.posix.normalize(path.posix.join('desktop', relatif));
    if (!dedans.has(cible)) problemes.push(`main.cjs require ${relatif} -> ${cible} absent du paquet`);
  }
  if (!/fsJail/.test(main)) problemes.push('main.cjs ne charge pas la geôle fs (régression ?)');
}

// 3. La geôle doit être identique au fichier du dépôt, pas une vieille copie.
const jailSource = path.join(process.cwd(), 'desktop', 'fsJail.cjs');
if (fs.existsSync(jailSource) && dedans.has('desktop/fsJail.cjs')) {
  const dedansJail = asar.extractFile(asarPath, 'desktop/fsJail.cjs');
  if (Buffer.compare(dedansJail, fs.readFileSync(jailSource)) !== 0) {
    problemes.push('desktop/fsJail.cjs du paquet diffère de celui du dépôt');
  }
}

const tailleMo = (fs.statSync(asarPath).size / 1048576).toFixed(1);
console.log(`paquet        : ${asarPath} (${tailleMo} Mo, ${dedans.size} entrées)`);
console.log(`fichiers testés: ${[...dedans].filter((f) => /^(desktop\/|dist\/index\.html$)/.test(f)).length}`);

if (problemes.length > 0) {
  console.error('\nPAQUET INCOMPLET :');
  for (const p of problemes) console.error('   ' + p);
  process.exit(1);
}

console.log('\npaquet complet : main, preload, geôle fs et interface présents et à jour.');
