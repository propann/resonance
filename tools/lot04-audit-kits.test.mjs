/**
 * LOT 04 (contre-recette LOT 02 + N76/N77/DK05) — tests sur fixtures synthétiques.
 * node --import tsx --test tools/lot04-audit-kits.test.mjs
 *
 * N77 : audit-kits-zones refuse pack illisible, faux WAV, fausse pochette,
 * 24 pads sur même PCM. N76 : fabrique --check lit les packs enregistrés
 * sans régénérer (ne plante pas sur bibliothèque sans sources).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { encodeWav24 } from './wav-node.mts';

const repo = process.cwd();

function sine(hz, frames, rate = 44100, amp = 0.5) {
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) out[i] = amp * Math.sin(2 * Math.PI * hz * i / rate);
  return out;
}

async function withLib(fn) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'lot04-'));
  try { return await fn(dir); } finally { await fsp.rm(dir, { recursive: true, force: true }); }
}

function writePack(dir, name, pads) {
  const out = path.join(dir, '03_HARDWARE/OP-1_DRUM_PATCHES');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.pack.json'), JSON.stringify({ format: 'resonance-op1-pack', version: 1, name, target: 'op-1-drum-24', pads }));
  fs.writeFileSync(path.join(out, name + '.convention-pads.json'), JSON.stringify({
    rows: ['kick', 'snare', 'chat', 'ohat', 'clap', 'tom'],
    kits: [{ name, file: name + '.aif', distinct: 24, rows: { kick: 1, snare: 4, chat: 8, ohat: 10, clap: 6, tom: 12 } }],
  }));
}

function wavDir(dir, rel, hz) {
  const abs = path.join(dir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, encodeWav24([sine(hz ?? 440, 4410)], 44100));
  return rel;
}

function runAudit(dir) {
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', 'tools/audit-kits-zones.mts', dir], { cwd: repo, encoding: 'utf8' });
    return { code: 0, out };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') };
  }
}

test('N77: pack valide (24 pads, 24 PCM distincts, vraie pochette) passe', async () => {
  await withLib(async (dir) => {
    const pads = [];
    const folders = ['01_KICKS', '02_SNARES', '03_HATS', '04_CLAPS', '05_CYMBALS', '06_PERCS', '02_BASS_808'];
    for (let i = 1; i <= 24; i++) {
      const folder = folders[i % folders.length];
      const rel = wavDir(dir, `01_ONE_SHOTS/01_DRUMS/${folder}/s${i}.wav`, 100 + i * 50);
      pads.push({ pad: i, source: rel, gainDb: 0 });
    }
    writePack(dir, 'AZ_TEST_KIT', pads);
    const covers = path.join(dir, '03_HARDWARE/OP-1_DRUM_PATCHES/covers');
    fs.mkdirSync(covers, { recursive: true });
    fs.writeFileSync(path.join(covers, 'AZ_TEST_KIT.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46])); // magic JPEG
    const r = runAudit(dir);
    assert.match(r.out, /AZ_TEST_KIT — .*conforme|✓ AZ_TEST_KIT/);
    assert.equal(r.code, 0, r.out);
  });
});

test('N77: 24 pads sur le même PCM, faux WAV, fausse pochette, pack illisible → refusés', async () => {
  await withLib(async (dir) => {
    const out = path.join(dir, '03_HARDWARE/OP-1_DRUM_PATCHES');
    fs.mkdirSync(out, { recursive: true });
    fs.mkdirSync(path.join(dir, '01_ONE_SHOTS/01_DRUMS/01_KICKS'), { recursive: true });
    const same = wavDir(dir, '01_ONE_SHOTS/01_DRUMS/01_KICKS/a.wav', 200);
    // pack 1 : 24 pads sur le même fichier
    writePack(dir, 'AZ_SAME_KIT', Array.from({ length: 24 }, (_, i) => ({ pad: i + 1, source: same })));
    // pack 2 : source texte renommée .wav
    const fake = '01_ONE_SHOTS/01_DRUMS/01_KICKS/fake.wav';
    fs.writeFileSync(path.join(dir, fake), 'ceci n est pas un wav');
    writePack(dir, 'AZ_FAKE_KIT', Array.from({ length: 24 }, (_, i) => ({ pad: i + 1, source: fake })));
    // pack 3 : JSON illisible
    fs.writeFileSync(path.join(out, 'AZ_BROKEN_KIT.pack.json'), '{ pas du json');
    // fausse pochette pour SAME
    const covers = path.join(out, 'covers');
    fs.mkdirSync(covers, { recursive: true });
    fs.writeFileSync(path.join(covers, 'AZ_SAME_KIT.jpg'), Buffer.from('faux jpg'));
    fs.writeFileSync(path.join(covers, 'AZ_FAKE_KIT.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
    fs.writeFileSync(path.join(covers, 'AZ_BROKEN_KIT.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
    const r = runAudit(dir);
    assert.notEqual(r.code, 0, 'audit doit échouer');
    assert.match(r.out, /PCM distincts: 1\/24/);
    assert.match(r.out, /non décodable/);
    assert.match(r.out, /illisible/);
    assert.match(r.out, /pochette invalide/);
  });
});

test('N76: fabrique --check ne régénère pas (lit le pack enregistré, pas buildPack)', async () => {
  await withLib(async (dir) => {
    // bibliothèque vide : aucun dossier de sources → buildPack échouerait.
    // --check seul doit passer à la vérification des packs enregistrés.
    try {
      execFileSync(process.execPath, ['--import', 'tsx', 'tools/fabrique-pack-batterie.mts', dir, '--check', '--kits', 'AZ_808_KIT'], { cwd: repo, encoding: 'utf8' });
      assert.fail('doit sortir non nul (pack absent)');
    } catch (e) {
      const out = String(e.stdout ?? '') + String(e.stderr ?? '');
      assert.notEqual(e.status, 2);
      assert.match(out, /LECTURE IMPOSSIBLE|pack absent|vérification des packs/, 'pas d\'erreur de build (trop peu de sons)');
      assert.doesNotMatch(out, /trop peu de sons/, 'buildPack ne doit pas tourner en --check seul');
    }
  });
});
