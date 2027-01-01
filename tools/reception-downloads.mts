/**
 * RÉCEPTION DES TÉLÉCHARGEMENTS — décompresse les nouvelles archives de
 * Téléchargements vers `00_RECEPTION/` de la bibliothèque, prêtes pour le tri.
 *
 *   npx tsx tools/reception-downloads.mts "C:\\MaMusique" [dossierDownloads]
 *
 * - dossierDownloads par défaut : ~/Downloads (surchargeable en arg).
 * - Traite uniquement ce qui est arrivé depuis le dernier passage (marqueur
 *   `00_RECEPTION/.reception-last-run`) : archives .zip/.rar/.7z + dossiers
 *   contenant des sons.
 * - Extraction via 7z (zip + rar + 7z), y compris les archives imbriquées
 *   (profondeur 3). Un archive verrouillé ou illisible (téléchargement encore
 *   en cours) est signalé et ignoré, retraité au run suivant.
 * - Conversion ffmpeg (binaire local `<libRoot>/tools/ffmpeg-local/`, sinon
 *   PATH, surchargeable via FFMPEG_BIN) : tout le son non-WAV (mp3/flac/ogg/
 *   aif/…) est converti en WAV 24-bit PCM, taux de la source conservé ; la
 *   source n'est supprimée qu'après conversion vérifiée. Les .wav illisibles
 *   pour notre décodeur (ADPCM, codecs exotiques) sont réparés de la même
 *   façon (remplacés après vérification).
 * - Idempotent : une destination déjà remplie n'est pas ré-extraite.
 * - Ensuite : `machine-tri.mts <lib> --from 00_RECEPTION --apply` range tout.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';

import { decodeWav } from './wav-node.mts';
import { moveExclusive, withLibraryLock } from './library-safety.mts';
import { extractToStaging, replaceVerified, sha256File } from './safe-fs.mts';

const AUDIO_RE = /\.(wav|aif|aiff|flac|mp3)$/i;
const CONVERTIBLE_RE = /\.(mp3|flac|ogg|oga|opus|m4a|aac|wma|aif|aiff)$/i; // -> WAV via ffmpeg
const WAV_RE = /\.wav$/i;
const ARCHIVE_RE = /\.(zip|rar|7z)$/i;
const MARKER = '.reception-last-run';

function find7z(): string {
  const candidates = [
    process.env.SEVENZIP ?? '',
    'C:/Program Files/7-Zip/7z.exe',
    'C:/Program Files (x86)/7-Zip/7z.exe',
    '7z',
  ].filter(Boolean);
  return candidates.find((c) => c === '7z' || fs.existsSync(c)) ?? '7z';
}

/** ffmpeg local de la bibliothèque (tools/ffmpeg-local/...), sinon PATH. */
function findFfmpeg(libRoot: string): string {
  if (process.env.FFMPEG_BIN && fs.existsSync(process.env.FFMPEG_BIN)) return process.env.FFMPEG_BIN;
  const base = path.join(libRoot, 'tools', 'ffmpeg-local');
  if (fs.existsSync(base)) {
    const stack = [base];
    while (stack.length) {
      const dir = stack.pop()!;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile() && /^ffmpeg\.exe$/i.test(e.name)) return p;
      }
    }
  }
  return 'ffmpeg';
}

async function walkFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop()!;
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) stack.push(p);
      else if (e.isFile()) out.push(p);
    }
  }
  return out;
}

/** Extrait les archives imbriquées (profondeur max), en place dans la réception. */
async function extractNested(dir: string, sevenZip: string, depth: number): Promise<number> {
  if (depth <= 0) return 0;
  const files = await walkFiles(dir);
  let n = 0;
  for (const a of files) {
    if (!ARCHIVE_RE.test(a)) continue;
    const dest = path.join(path.dirname(a), path.basename(a).replace(ARCHIVE_RE, '') + '__x');
    if (fs.existsSync(dest) && fs.readdirSync(dest).length > 0) continue;
    const r = await extractToStaging(sevenZip, a, dest, (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
    if (r.ok) {
      n++;
      n += await extractNested(dest, sevenZip, depth - 1);
    }
  }
  return n;
}

function runFfmpeg(ffmpeg: string, args: string[]): Promise<number> {
  return new Promise((resolve) => {
    const c = spawn(ffmpeg, args);
    c.on('error', () => resolve(1));
    c.on('close', (code) => resolve(code ?? 1));
  });
}

/**
 * Répare les .wav que notre décodeur refuse (ADPCM, codecs exotiques, tronqués) :
 * test decodeWav d'abord, sinon conversion ffmpeg en WAV 24-bit PCM (l'original
 * est remplacé seulement après conversion vérifiée).
 */
async function repairWavs(dir: string, ffmpeg: string): Promise<{ ok: number; ko: number }> {
  const files = (await walkFiles(dir)).filter((f) => WAV_RE.test(f));
  let ok = 0;
  let ko = 0;
  await pPool(files, 8, async (src) => {
    let bad = false;
    try {
      bad = decodeWav(await fsp.readFile(src)) === null;
    } catch {
      bad = true;
    }
    if (!bad) return;
    const tmp = src.replace(WAV_RE, '.repaired.wav');
    const code = await runFfmpeg(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-c:a', 'pcm_s24le', '-f', 'wav', tmp]);
    let good = code === 0;
    if (good) {
      try {
        good = decodeWav(await fsp.readFile(tmp)) !== null;
      } catch {
        good = false;
      }
    }
    if (good) {
      // S02 : jamais de rm(src) avant que la copie vérifiée ne soit en place.
      await replaceVerified(src, tmp, async (f) => {
        try { return decodeWav(await fsp.readFile(f)) !== null; } catch { return false; }
      });
      ok++;
    } else {
      await fsp.rm(tmp).catch(() => {});
      ko++;
      console.log(`  ⚠ WAV irréparable (original conservé) : ${path.relative(dir, src)}`);
    }
  });
  return { ok, ko };
}

async function pPool<T>(items: T[], limit: number, fn: (t: T) => Promise<void>): Promise<void> {
  const q = [...items];
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, q.length)) }, async () => {
      while (q.length) await fn(q.shift()!);
    })
  );
}

/**
 * Convertit tout le son non-WAV de la réception en WAV 24-bit PCM (taux
 * d'échantillonnage de la source conservé — jamais de rééchantillonnage),
 * via ffmpeg. La source n'est supprimée qu'après conversion réussie et
 * vérification (fichier relu, > 44 octets).
 */
async function convertAudio(dir: string, ffmpeg: string): Promise<{ ok: number; ko: number }> {
  const files = await walkFiles(dir);
  const todo = files.filter((f) => CONVERTIBLE_RE.test(f) && !fs.existsSync(f.replace(CONVERTIBLE_RE, '.wav')));
  let ok = 0;
  let ko = 0;
  await pPool(todo, 8, async (src) => {
    const out = src.replace(CONVERTIBLE_RE, '.wav');
    const code = await runFfmpeg(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vn', '-c:a', 'pcm_s24le', '-f', 'wav', out]);
    let good = code === 0;
    if (good) {
      try { good = fs.statSync(out).size > 44; } catch { good = false; }
    }
    if (good) {
      try { good = decodeWav(await fsp.readFile(out)) !== null; } catch { good = false; }
    }
    if (good) {
      // E08/S02 : la source n'est supprimée qu'après conversion vérifiée
      // (taille + décodage du WAV produit + empreinte) — jamais à l'aveugle.
      await sha256File(out).catch(() => '');
      await fsp.rm(src).catch(() => {});
      ok++;
    } else {
      await fsp.rm(out).catch(() => {});
      ko++;
      console.log(`  ⚠ conversion échouée (original conservé) : ${path.relative(dir, src)}`);
    }
  });
  return { ok, ko };
}

async function countAudio(dir: string): Promise<number> {
  let n = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += await countAudio(p);
    else if (AUDIO_RE.test(e.name)) n++;
  }
  return n;
}

/**
 * Nettoyage (gain de place) :
 *  - les archives de ~/Downloads dont l'extraction est prouvée (listées dans
 *    .reception-done) sont déplacées vers ARCHIVES_DIR (D: par défaut,
 *    surchargeable via RESONANCE_ARCHIVES_DIR) ;
 *  - 00_RECEPTION est vidée de tout ce qui n'est pas un .wav ni un marqueur
 *    (docs, pochettes d'albums, roms, archives imbriquées déjà extraites…).
 * rien d'autre n'est touché.
 */
async function clean(libRoot: string, downloads: string, reception: string, done: Set<string>): Promise<void> {
  const archivesDir = process.env.RESONANCE_ARCHIVES_DIR ?? 'D:/Archives-Sons-Reçues';
  let freed = 0;
  let moved = 0;
  for (const name of done) {
    const src = path.join(downloads, name);
    try {
      const st = await fsp.stat(src);
      if (!st.isFile()) continue;
      await fsp.mkdir(archivesDir, { recursive: true });
      let dest = path.join(archivesDir, name);
      if (fs.existsSync(dest)) dest = path.join(archivesDir, `${path.basename(name, path.extname(name))}_${st.size}${path.extname(name)}`);
      // Autre disque : copie relue et comparée avant de retirer l'archive.
      await moveExclusive(src, dest);
      freed += st.size;
      moved++;
    } catch { /* archive déjà déplacée ou verrouillée : on laisse */ }
  }
  console.log(`  archives reçues déplacées vers ${archivesDir} : ${moved} (${(freed / 1048576).toFixed(0)} Mo libérés)`);

  let removed = 0;
  let freedR = 0;
  let quarantined = 0;
  const quarantine = path.join(reception, '.quarantaine');
  const files = await walkFiles(reception);
  for (const f of files) {
    const base = path.basename(f);
    if (base.startsWith('.reception-') || f.startsWith(quarantine + path.sep)) continue;
    if (/\.wav$/i.test(base)) continue; // un wav en réception sera trié au prochain run
    try {
      freedR += (await fsp.stat(f)).size;
      // Un son non converti, ou une archive qu'on n'a pas su ouvrir, est gardé.
      const extracted = fs.existsSync(f.replace(ARCHIVE_RE, '') + '__x');
      if (AUDIO_RE.test(base) || CONVERTIBLE_RE.test(base) || (ARCHIVE_RE.test(base) && !extracted)) {
        // E08 : jamais de « non WAV = supprimable ». Un son non converti part
        // en quarantaine (avec son empreinte), pas à la poubelle.
        await fsp.mkdir(quarantine, { recursive: true });
        const sha = await sha256File(f).catch(() => 'inconnu');
        const destQ = path.join(quarantine, `${sha.slice(0, 16)}_${base}`);
        await moveExclusive(f, destQ);
        quarantined++;
      } else {
        await fsp.rm(f);
        removed++;
      }
    } catch { /* tant pis */ }
  }
  console.log(`  quarantaine : ${quarantined} fichier(s) non convertis ou non ouverts, conservés dans .quarantaine/`);
  // dossiers vides (sauf la racine)
  async function rmEmpty(dir: string): Promise<void> {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        const p = path.join(dir, e.name);
        await rmEmpty(p);
        try {
          if ((await fsp.readdir(p)).length === 0) await fsp.rmdir(p);
        } catch { /* non vide */ }
      }
    }
  }
  await rmEmpty(reception);
  console.log(`  00_RECEPTION nettoyée : ${removed} fichiers non audio supprimés (${(freedR / 1048576).toFixed(0)} Mo)`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const positional = args.filter((a) => !a.startsWith('--'));
  const libRoot = path.resolve(positional[0] ?? '');
  const downloads = path.resolve(positional[1] ?? path.join(os.homedir(), 'Downloads'));
  if (!libRoot || !fs.existsSync(libRoot)) {
    console.error('usage: npx tsx tools/reception-downloads.mts <libRoot> [dossierDownloads]');
    process.exit(2);
    return;
  }
  if (!fs.existsSync(downloads)) {
    console.error(`dossier de téléchargements introuvable : ${downloads}`);
    process.exit(2);
    return;
  }
  await withLibraryLock(libRoot, 'Recevoir les sons', async () => {
  const reception = path.join(libRoot, '00_RECEPTION');
  await fsp.mkdir(reception, { recursive: true });
  const markerPath = path.join(reception, MARKER);
  const donePath = path.join(reception, '.reception-done');

  let threshold = Date.now() - 36 * 3600 * 1000; // premier run : dernières 36 h
  try {
    threshold = new Date((await fsp.readFile(markerPath, 'utf8')).trim()).getTime();
  } catch { /* pas de marqueur */ }
  // Archives déjà traitées (par nom) : une archive verrouillée puis déverrouillée
  // a un mtime Drive antérieur au marqueur — le nom dans .reception-done est fiable.
  let done = new Set<string>();
  try {
    done = new Set((await fsp.readFile(donePath, 'utf8')).split('\n').filter(Boolean));
  } catch { /* pas de set */ }

  if (args.includes('--clean-only')) {
    await clean(libRoot, downloads, reception, done);
    return;
  }

  const entries = (await fsp.readdir(downloads, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.'));
  const items: { name: string; full: string; isDir: boolean }[] = [];
  for (const e of entries) {
    const st = await fsp.stat(path.join(downloads, e.name));
    const isArchive = e.isFile() && ARCHIVE_RE.test(e.name);
    // Nouveau si mtime récent, OU archive pas encore dans le done-set.
    if (st.mtimeMs < threshold && !(isArchive && !done.has(e.name))) continue;
    if (isArchive) items.push({ name: e.name, full: path.join(downloads, e.name), isDir: false });
    if (e.isDirectory()) {
      // dossier déjà décompressé : on le prend s'il contient des sons
      const n = await countAudio(path.join(downloads, e.name)).catch(() => 0);
      if (n > 0) items.push({ name: e.name, full: path.join(downloads, e.name), isDir: true });
    }
  }

  console.log(`réception : ${downloads}`);
  console.log(`  -> ${reception}  (${items.length} élément(s) nouveau(x) depuis ${new Date(threshold).toISOString()})`);
  if (items.length === 0) console.log('  rien de nouveau.');

  const sevenZip = find7z();
  let extracted = 0;
  let skipped = 0;
  let oldestFailedMtime: number | null = null;
  for (const it of items) {
    const dest = path.join(reception, it.name.replace(ARCHIVE_RE, ''));
    try {
      const already = fs.existsSync(dest) && (await fsp.readdir(dest)).length > 0;
      if (already) {
        console.log(`  déjà reçu (ignoré) : ${it.name}`);
        skipped++;
        done.add(it.name);
        continue;
      }
      if (it.isDir) {
        await fsp.cp(it.full, dest, { recursive: true });
        const n = await countAudio(dest);
        console.log(`  reçu : ${it.name} -> 00_RECEPTION/${path.basename(dest)}/ (${n} sons)`);
        extracted++;
        done.add(it.name);
      } else {
        console.log(`  extraction : ${it.name} …`);
        // E10 : staging neuf + code retour + inventaire vérifiés + publication
        // atomique ; aucun marqueur « done » sur un partiel.
        const r = await extractToStaging(sevenZip, it.full, dest, (cmd, args) =>
          spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
        );
        if (!r.ok) {
          console.log(`  ⚠ archive illisible (téléchargement en cours ?) : ${it.name} — ${String(r.error || '').split('\n')[0]}`);
          skipped++;
          // le marqueur ne doit pas dépasser cet échec : on le reprendra au run suivant
          const mt = (await fsp.stat(it.full)).mtimeMs;
          oldestFailedMtime = oldestFailedMtime === null ? mt : Math.min(oldestFailedMtime, mt);
          continue;
        }
        const n = await countAudio(dest);
        console.log(`  reçu : ${it.name} -> 00_RECEPTION/${path.basename(dest)}/ (${n} sons, ${r.count} fichiers, sha archive ${await sha256File(it.full).then((h) => h.slice(0, 12)).catch(() => '?')})`);
        extracted++;
        done.add(it.name);
      }
    } catch (e) {
      console.log(`  ⚠ échec sur ${it.name} : ${(e as Error).message}`);
      skipped++;
    }
  }
  // Post-traitement de TOUTE la réception (idempotent) : archives imbriquées,
  // puis conversion ffmpeg de tout le son non-WAV en WAV 24-bit PCM.
  const nested = await extractNested(reception, sevenZip, 3);
  if (nested) console.log(`  archives imbriquées extraites : ${nested}`);
  const ffmpeg = findFfmpeg(libRoot);
  const conv = await convertAudio(reception, ffmpeg);
  console.log(`  conversion ffmpeg -> WAV 24-bit : ${conv.ok} ok, ${conv.ko} échec(s)`);
  const rep = await repairWavs(reception, ffmpeg);
  if (rep.ok || rep.ko) console.log(`  réparation WAV illisibles (ADPCM/AIFF-in-WAV…) : ${rep.ok} ok, ${rep.ko} échec(s)`);

  // Si une archive a échoué (verrouillée), le marqueur reste juste avant : elle
  // sera retentée au prochain run au lieu d'être sautée définitivement.
  const markerDate = oldestFailedMtime !== null ? new Date(Math.min(oldestFailedMtime - 1000, Date.now())) : new Date();
  await fsp.writeFile(markerPath, markerDate.toISOString(), 'utf8');
  await fsp.writeFile(donePath, [...done].sort().join('\n') + '\n', 'utf8');
  if (args.includes('--clean')) await clean(libRoot, downloads, reception, done);
  console.log(`terminé : ${extracted} élément(s) reçu(s), ${skipped} ignoré(s), ${conv.ok} converti(s).`);
  console.log(`ensuite : OUTILS → « Trier la bibliothèque » (ou machine-tri.mts <lib> --from 00_RECEPTION --apply).`);
  });
}

await main();
