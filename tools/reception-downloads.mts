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
 * - Extraction via 7z (zip + rar + 7z). Un archive verrouillé ou illisible
 *   (téléchargement encore en cours) est signalé et ignoré, retraité au run suivant.
 * - Idempotent : une destination déjà remplie n'est pas ré-extraite.
 * - Ensuite : `machine-tri.mts <lib> --from 00_RECEPTION --apply` range tout.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const AUDIO_RE = /\.(wav|aif|aiff|flac)$/i;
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

async function countAudio(dir: string): Promise<number> {
  let n = 0;
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += await countAudio(p);
    else if (AUDIO_RE.test(e.name)) n++;
  }
  return n;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const libRoot = path.resolve(args[0] ?? '');
  const downloads = path.resolve(args[1] ?? path.join(os.homedir(), 'Downloads'));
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
  const reception = path.join(libRoot, '00_RECEPTION');
  await fsp.mkdir(reception, { recursive: true });
  const markerPath = path.join(reception, MARKER);

  let threshold = Date.now() - 36 * 3600 * 1000; // premier run : dernières 36 h
  try {
    threshold = new Date((await fsp.readFile(markerPath, 'utf8')).trim()).getTime();
  } catch { /* pas de marqueur */ }

  const entries = (await fsp.readdir(downloads, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.'))
    .filter(async () => true); // filtre mtime ci-dessous
  const items: { name: string; full: string; isDir: boolean }[] = [];
  for (const e of entries) {
    const st = await fsp.stat(path.join(downloads, e.name));
    if (st.mtimeMs < threshold) continue;
    if (e.isFile() && ARCHIVE_RE.test(e.name)) items.push({ name: e.name, full: path.join(downloads, e.name), isDir: false });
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
  for (const it of items) {
    const dest = path.join(reception, it.name.replace(ARCHIVE_RE, ''));
    try {
      const already = fs.existsSync(dest) && (await fsp.readdir(dest)).length > 0;
      if (already) {
        console.log(`  déjà reçu (ignoré) : ${it.name}`);
        skipped++;
        continue;
      }
      if (it.isDir) {
        await fsp.cp(it.full, dest, { recursive: true });
      } else {
        console.log(`  extraction : ${it.name} …`);
        const r = spawnSync(sevenZip, ['x', '-y', `-o${dest}`, it.full], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        if (r.status !== 0) {
          console.log(`  ⚠ archive illisible (téléchargement en cours ?) : ${it.name} — ${String(r.stderr || '').split('\n')[0]}`);
          skipped++;
          continue;
        }
      }
      const n = await countAudio(dest);
      console.log(`  reçu : ${it.name} -> 00_RECEPTION/${path.basename(dest)}/ (${n} sons)`);
      extracted++;
    } catch (e) {
      console.log(`  ⚠ échec sur ${it.name} : ${(e as Error).message}`);
      skipped++;
    }
  }
  await fsp.writeFile(markerPath, new Date().toISOString(), 'utf8');
  console.log(`terminé : ${extracted} élément(s) reçu(s), ${skipped} ignoré(s).`);
  console.log(`ensuite : OUTILS → « Trier la bibliothèque » (ou machine-tri.mts <lib> --from 00_RECEPTION --apply).`);
}

await main();
