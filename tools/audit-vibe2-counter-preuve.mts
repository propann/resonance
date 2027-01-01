/* eslint-disable @typescript-eslint/ban-ts-comment -- variante du harnais historique : mêmes contrats, preuve exhaustive. */
// @ts-nocheck -- variante du harnais historique audit-vibe2-counter.mts (45a085d) :
// tolere EPERM sur symlink (Windows sans mode developpeur) en sautant LE cas lien,
// et n'arrete pas a la premiere assertion cassee : enregistre si CHAQUE
// assertion de defaut casse. Apres correctifs, toutes doivent casser.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {encodeWav24} from './wav-node.mts';
import {greenSounds,FIXTURE_RATE} from './kit-quali-fixtures.mts';
import {ROLE_PADS} from '../src/services/op1KitPlacement';
const parent=await mkdtemp(path.join(tmpdir(),'resonance-vibe2-preuve-'));
const results={}; const broke={};
const probe=(id,fn)=>{try{fn();broke[id]=false;}catch{broke[id]=true;}};
const sha=(b)=>createHash('sha256').update(b).digest('hex');
const name='AZ_COUNTER_KIT',dir='03_HARDWARE/OP-1_DRUM_PATCHES';
const cover=dir+'/covers/'+name+'.jpg';
const fakeJpeg=Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,0,1,0,0,0,0,0,0]);
const packRel=dir+'/'+name+'.pack.json',convRel=dir+'/'+name+'.convention-pads.json';
async function build(tag){
 const root=path.join(parent,tag);
 await mkdir(path.join(root,dir,'covers'),{recursive:true});await mkdir(path.join(root,'01_ONE_SHOTS'),{recursive:true});
 const sounds=greenSounds();
 const pads=[];
 for(let i=0;i<24;i++){
   const source='01_ONE_SHOTS/pad-'+(i+1)+'.wav';
   const raw=encodeWav24([sounds[i]],FIXTURE_RATE);
   await writeFile(path.join(root,source),raw);
   pads.push({pad:i+1,source,gainDb:0});
 }
 const pack={format:'resonance-op1-pack',version:2,name,target:'op-1-drum-24',createdAt:'2027-01-01T00:00:00Z',loudnessTargetLufs:-18,cover,convention:{rows:ROLE_PADS,evidence:{},notes:[]},pads};
 await writeFile(path.join(root,packRel),JSON.stringify(pack));
 await writeFile(path.join(root,convRel),JSON.stringify({kits:[{name,distinct:24,rows:ROLE_PADS}]}));
 await writeFile(path.join(root,cover),fakeJpeg);
 return {root,pack};
}
async function run(root,extra=[]){
 const report=path.join(parent,'report-'+path.basename(root)+'.json');
 const r=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root,'--json',report,...extra],{encoding:'utf8',timeout:30000});
 let json=null; try{json=JSON.parse(await readFile(report,'utf8'));}catch{ /* rapport absent : cas du defaut */ }
 const k=json?.kits?.[0];
 return {exit:r.status,verdict:k?.verdict??null,profile:k?.profile??null,coverValid:k?.cover?.validImage??null,distinct:k?.distinctPcm??null,problems:k?.problems??[],conventionLie:k?.conventionLie??[],error:r.stderr.replaceAll(parent,'<tmp>').split('\n').slice(0,5).join('\n')};
}
try{
 // 1. pochette factice + AIF absent : le defaut acceptait coverValid=true, exit 0.
 const green=await build('header-only');
 const x=await run(green.root);
 results.fakeCoverAndAbsentAif={...x,coverBytes:fakeJpeg.length,hasEoi:false};
 probe('N77-pochette-factice-acceptee',()=>{assert.equal(x.exit,0);assert.equal(x.coverValid,true);});
 // 2. lien symbolique hors racine : le defaut sortait 0 (confinement lexical).
 try{
   const link=await build('symbolic-link');
   const rel=link.pack.pads[0].source;const outside=path.join(parent,'outside-fixture.wav');
   await writeFile(outside,await readFile(path.join(link.root,rel)));
   await rm(path.join(link.root,rel)); await symlink(outside,path.join(link.root,rel));
   results.symlink=await run(link.root);
   probe('N37-lien-hors-racine-accepte',()=>{assert.equal(results.symlink.exit,0);});
 }catch(e){ if(e?.code!=='EPERM') throw e; results.symlink={skipped:'EPERM — symlinks de fichier interdits sans mode developpeur ; cas couvert par les tests normatifs via jonction de dossier'}; }
 // 3. identite divergente : le defaut ne detectait rien.
 const wrong=await build('wrong-convention');
 await writeFile(path.join(wrong.root,convRel),JSON.stringify({kits:[{name:'AZ_OTHER_KIT',distinct:24,rows:ROLE_PADS}]}));
 wrong.pack.name='AZ_OTHER_KIT';
 await writeFile(path.join(wrong.root,packRel),JSON.stringify(wrong.pack));
 results.wrongIdentity=await run(wrong.root);
 probe('N77-identite-divergente-invisible',()=>{assert.equal(results.wrongIdentity.exit,0);});
 // 4. pads=null : le defaut crashait SANS rapport (exit 1, verdict null).
 const malformed=await build('malformed');
 malformed.pack.pads[0]=null;
 await writeFile(path.join(malformed.root,packRel),JSON.stringify(malformed.pack));
 results.nullPad=await run(malformed.root);
 probe('N77-pad-null-sans-rapport',()=>{assert.equal(results.nullPad.exit,1);assert.equal(results.nullPad.verdict,null);});
 // 5. ecrasement du pack par le rapport : le defaut ecrasait (SHA change).
 const destructive=await build('report-overwrite');
 const before=await readFile(path.join(destructive.root,packRel));
 const runWrite=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',destructive.root,'--json',path.join(destructive.root,packRel)],{encoding:'utf8',timeout:30000});
 const after=await readFile(path.join(destructive.root,packRel));
 results.overwriteReport={exit:runWrite.status,before:sha(before),after:sha(after)};
 probe('N86-rapport-ecrase-le-pack',()=>{assert.notEqual(sha(before),sha(after));});
}finally{await rm(parent,{recursive:true,force:true});}
console.log(JSON.stringify({results,broke,symlinkCaseRan:results.symlink?.skipped!==undefined?false:true},null,2));
const ALL=Object.entries(broke).filter(([id])=>results.symlink?.skipped!==undefined?id!=='N37-lien-hors-racine-accepte':true);
const allBroken=ALL.every(([,b])=>b);
console.log('ALL_DEFECT_ASSERTIONS_BROKEN='+allBroken);
if(!allBroken)process.exit(1);
