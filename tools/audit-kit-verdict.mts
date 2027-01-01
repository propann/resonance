/** Synthetic no-audio fixture — the N77 regression proof.
 *
 * AVANT (audit-kits-zones historique, base 5f1e39c) : ce pack factice était
 * accepté — exit 0, ok=true — avec 24 pads sur le même WAV texte, une fausse
 * pochette et 19 zones de repli. Reproduction : voir l'audit 06.
 *
 * APRÈS (qualification Vibe 2) : le même pack est REFUSÉ — exit 2,
 * verdict invalide — car le contrôle décode réellement le PCM, vérifie les
 * octets de la pochette et sépare les trois verdicts. Ce harnais reste une
 * OBSERVATION (pas un test de conformité normatif) : il verrouille le
 * comportement de l'outil sur le cas N77, rien de plus.
 */
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root=await mkdtemp(join(tmpdir(),'resonance-kit-audit-'));
try {
  const packDir='03_HARDWARE/OP-1_DRUM_PATCHES';
  const sound='01_ONE_SHOTS/01_DRUMS/01_KICKS/not-a-wave.wav';
  await mkdir(join(root,packDir,'covers'),{recursive:true});
  await mkdir(join(root,'01_ONE_SHOTS/01_DRUMS/01_KICKS'),{recursive:true});
  await writeFile(join(root,sound),'not a wave');
  await writeFile(join(root,packDir,'covers/AZ_FIXTURE_KIT.jpg'),'not an image');
  const name='AZ_FIXTURE_KIT';
  await writeFile(join(root,packDir,name+'.pack.json'),JSON.stringify({name,pads:Array.from({length:24},(_,i)=>({pad:i+1,source:sound}))}));
  await writeFile(join(root,packDir,name+'.convention-pads.json'),JSON.stringify({kits:[{name,distinct:1,rows:{kick:1,snare:4,clap:6,chat:8,ohat:10,tom:12}}]}));
  const report=join(await mkdtemp(join(tmpdir(),'resonance-kit-audit-report-')),'report.json'); // N86 : le rapport vit HORS du stock audité
  const r=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root,'--json',report],{encoding:'utf8'});
  // N77 fermé : l'outil refuse (exit 2), verdict invalide, causes nommées.
  assert.notEqual(r.status,0,`N77 régressé : exit ${r.status} — le pack factice est accepté`);
  assert.equal(r.status,2,`code retour invalide attendu : 2 (reçu ${r.status})`);
  const rec=JSON.parse(await readFile(report,'utf8')).kits[0];
  assert.equal(rec.verdict,'invalide');
  assert.ok(rec.problems.some((p: string)=>p.includes('indécodable')),`PCM non décodé attendu: ${JSON.stringify(rec.problems)}`);
  assert.ok(rec.problems.some((p: string)=>p.includes('pochette')),`pochette factice attendue: ${JSON.stringify(rec.problems)}`);
  assert.equal(rec.decodable,0);
  assert.equal(rec.profile,'invalide');
  console.log(JSON.stringify({
    base:'bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6',
    n77:'FERMÉ', exit:r.status, verdict:rec.verdict,
    invalidAudio:true, invalidImage:true, padsAllSameSource:true,
    causes:rec.problems
  },null,2));
}finally{await rm(root,{recursive:true,force:true});}
