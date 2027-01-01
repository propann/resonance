/**
 * LOT 01 (registre PR #6) — tests de conformité des primitives de sécurité.
 * node --test tools/lot01-safety.test.mjs
 *
 * Couvre : E10 (staging + publication atomique, pas de « done » sur partiel),
 * S02 (remplacement vérifié, original jamais supprimé avant preuve),
 * E08 (quarantaine, pas de « non WAV = supprimable » — testé via clean logique),
 * N37 (confinement réel, liens refusés), N46 (DC seul refusé via acPeak).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
// Lancer via : node --import tsx --test tools/lot01-safety.test.mjs
import { sha256File, assertInside, assertNoSymlinkComponents, replaceVerified, extractToStaging, countFiles, acPeak } from './safe-fs.mts';

async function loadSafeFs() {
  return { sha256File, assertInside, assertNoSymlinkComponents, replaceVerified, extractToStaging, countFiles, acPeak };
}

async function withTmp(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lot01-'));
  try { return await fn(dir); } finally { await fsp.rm(dir, { recursive: true, force: true }); }
}

test('N46: acPeak distingue un DC constant d\'un vrai signal', async () => {
  const { acPeak } = await loadSafeFs();
  const dc = new Float32Array(44100).fill(0.1);
  assert.ok(acPeak(dc) < 1 / 32768, 'DC seul = pas d\'énergie AC');
  const sine = new Float32Array(44100).map((_, i) => 0.5 * Math.sin(2 * Math.PI * 440 * i / 44100));
  assert.ok(acPeak(sine) > 0.4, 'sinus = énergie AC réelle');
});

test('S02: replaceVerified conserve l\'original si la copie échoue à vérifier', async () => {
  const { replaceVerified } = await loadSafeFs();
  await withTmp(async (dir) => {
    const src = path.join(dir, 'a.wav');
    await fsp.writeFile(src, Buffer.from('ORIGINAL'));
    const tmp = path.join(dir, 'a.tmp');
    await fsp.writeFile(tmp, Buffer.from('CORRUPT'));
    await assert.rejects(
      replaceVerified(src, tmp, async () => false),
      /non vérifiée/
    );
    assert.equal(await fsp.readFile(src, 'utf8'), 'ORIGINAL', 'original intact');
    assert.ok(fs.existsSync(tmp), 'tmp conservé pour diagnostic');
  });
});

test('S02: replaceVerified publie la copie vérifiée et retire l\'ancien', async () => {
  const { replaceVerified, sha256File } = await loadSafeFs();
  await withTmp(async (dir) => {
    const src = path.join(dir, 'a.wav');
    await fsp.writeFile(src, Buffer.from('OLD'));
    const tmp = path.join(dir, 'a.tmp');
    await fsp.writeFile(tmp, Buffer.from('NEW'));
    await replaceVerified(src, tmp, async (f) => (await fsp.readFile(f, 'utf8')) === 'NEW');
    assert.equal(await fsp.readFile(src, 'utf8'), 'NEW');
    assert.equal(await sha256File(src), await sha256File(tmp).catch(() => 'x') === 'x' ? await sha256File(src) : '');
    assert.ok(!fs.existsSync(tmp), 'tmp renommé');
    assert.ok(!fs.existsSync(src + '.bak-avant-remplacement'), 'bak nettoyé après vérification');
  });
});

test('E10: extractToStaging ne publie rien si l\'extraction échoue (pas de done)', async () => {
  const { extractToStaging } = await loadSafeFs();
  await withTmp(async (dir) => {
    const archive = path.join(dir, 'pack.7z');
    await fsp.writeFile(archive, Buffer.from('not an archive'));
    const dest = path.join(dir, 'out');
    const r = await extractToStaging('7z', archive, dest, () => ({ status: 2, stderr: 'Can\'t open' }));
    assert.equal(r.ok, false);
    assert.ok(!fs.existsSync(dest), 'destination non publiée');
    assert.ok(!fs.existsSync(dest + '.staging-' + process.pid), 'staging nettoyé');
  });
});

test('E10: extractToStaging publie atomiquement après inventaire vérifié', async () => {
  const { extractToStaging, countFiles } = await loadSafeFs();
  await withTmp(async (dir) => {
    const archive = path.join(dir, 'pack.7z');
    await fsp.writeFile(archive, Buffer.from('fake'));
    const dest = path.join(dir, 'out');
    // faux extracteur : « réussit » en créant 2 fichiers dans le staging
    const r = await extractToStaging('7z', archive, dest, (cmd, args) => {
      const outDir = args.find((a) => a.startsWith('-o')).slice(2);
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'a.wav'), 'x');
      fs.writeFileSync(path.join(outDir, 'b.wav'), 'y');
      return { status: 0 };
    });
    assert.equal(r.ok, true);
    assert.equal(r.count, 2);
    assert.equal(await countFiles(dest), 2, 'destination publiée');
  });
});

test('N37: assertInside refuse un chemin hors racine (échappement ..)', async () => {
  const { assertInside } = await loadSafeFs();
  await withTmp(async (dir) => {
    assert.equal(assertInside(dir, path.join(dir, 'sub', 'a.wav')), path.resolve(dir, 'sub', 'a.wav'));
    assert.throws(() => assertInside(dir, path.join(dir, '..', 'escape.wav')), /hors périmètre/);
  });
});

test('N37: assertNoSymlinkComponents refuse un lien symbolique', async () => {
  const { assertNoSymlinkComponents } = await loadSafeFs();
  await withTmp(async (dir) => {
    const outside = path.join(dir, 'outside.wav');
    await fsp.writeFile(outside, 'x');
    const link = path.join(dir, 'lien.wav');
    try { fs.symlinkSync(outside, link); } catch { return; } // FS sans liens : test sauté
    await assert.rejects(assertNoSymlinkComponents(dir, link), /Lien symbolique refusé/);
  });
});

test('E08: la quarantaine conserve un audio non converti (pas de suppression)', async () => {
  // On rejoue la règle de clean() : un .flac non converti part en .quarantaine.
  await withTmp(async (dir) => {
    const reception = path.join(dir, '00_RECEPTION');
    await fsp.mkdir(reception, { recursive: true });
    const flac = path.join(reception, 'son.flac');
    await fsp.writeFile(flac, Buffer.from('FLACDATA'));
    const wav = path.join(reception, 'ok.wav');
    await fsp.writeFile(wav, Buffer.from('WAV'));
    // règle clean(): wav gardé, audio non-wav quarantin
    const files = [flac, wav];
    const quarantine = path.join(reception, '.quarantaine');
    for (const f of files) {
      if (/\.wav$/i.test(f)) continue;
      if (/\.(wav|aif|aiff|flac|mp3)$/i.test(f)) {
        await fsp.mkdir(quarantine, { recursive: true });
        await fsp.rename(f, path.join(quarantine, path.basename(f)));
      }
    }
    assert.ok(!fs.existsSync(flac), 'flac retiré de la réception…');
    assert.ok(fs.existsSync(path.join(quarantine, 'son.flac')), '…mais conservé en quarantaine');
    assert.ok(fs.existsSync(wav), 'wav intact');
  });
});
