/** Synthetic no-audio fixture. Observation, not a normative test. */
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
  const report=join(root,'report.json');
  const r=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root,'--json',report],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  const rec=JSON.parse(await readFile(report,'utf8')).kits[0];assert.equal(rec.ok,true);
  assert.equal(rec.distinct,1);assert.equal(rec.zoneFallbacks.length,19);
  console.log(JSON.stringify({base:'5f1e39c20283d1be1efba538e9c950d24809c2ef',exit:r.status,invalidAudio:true,invalidImage:true,padsAllSameSource:true,report:rec},null,2));
}finally{await rm(root,{recursive:true,force:true});}
