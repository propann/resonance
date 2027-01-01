/** Read-only benchmark of Resonance's current core classifier, not a new trained model.
 * Supply an explicitly labeled, authorized local copy; no audio or paths are published.
 * The CLI reads only the referenced WAV files within the chosen root and prints aggregate JSON.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {decodeWav,asAudioBuffer,encodeWav24} from './wav-node.mts';
import {calculateAudioMetrics,classifySample,detectBpm,detectLoopVsOneShot} from '../src/services/audioAnalyzer';
const TYPES=['kick','snare','hihat','clap','cymbal','percussion','bass','808','lead','pad','vocal','fx','loop','multi-sound','other','reject'] as const;
type Label=typeof TYPES[number];type Prediction=Label|'abstain';type Split='calibration'|'test';
interface Row{id:string;file:string;sha256:string;group:string;split:Split;type:Label;category?:'one-shot'|'loop'|'multi-sound';}
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
async function confined(root:string,relative:string):Promise<string>{
 if(typeof relative!=='string'||!relative||path.isAbsolute(relative)||relative.includes('\\')||relative.split('/').some(s=>!s||s==='.'||s==='..')||/^[a-z]:/i.test(relative))throw Error('Chemin relatif invalide.');
 let cur=root;for(const part of relative.split('/')){cur=path.join(cur,part);if((await fs.lstat(cur)).isSymbolicLink())throw Error('Lien non autorisé.');}
 const real=await fs.realpath(cur);const rel=path.relative(root,real);if(!rel||rel.startsWith('..'+path.sep)||rel==='..'||path.isAbsolute(rel))throw Error('Chemin hors corpus.');return real;
}
function validate(raw:unknown):Row[]{
 const d=raw as {schemaVersion?:unknown;entries?:unknown};if(!d||d.schemaVersion!==1||!Array.isArray(d.entries)||!d.entries.length||d.entries.length>5000)throw Error('Référentiel invalide (1–5000 entrées).');
 const ids=new Set<string>(),hashes=new Set<string>(),groups=new Map<string,Split>();
 for(const row of d.entries as Row[]){
  if(!row||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(row.id)||typeof row.file!=='string'||typeof row.group!=='string'||!row.group.trim()||!['calibration','test'].includes(row.split)||!TYPES.includes(row.type)||!/^[a-f0-9]{64}$/.test(row.sha256)||row.category!==undefined&&!['one-shot','loop','multi-sound'].includes(row.category))throw Error('Entrée mal formée.');
  if(ids.has(row.id)||hashes.has(row.sha256))throw Error('ID ou SHA dupliqué : fuite/amplification du corpus.');
  const prev=groups.get(row.group);if(prev&&prev!==row.split)throw Error('Groupe commun calibration/test : fuite du corpus.');ids.add(row.id);hashes.add(row.sha256);groups.set(row.group,row.split);
 }
 return d.entries as Row[];
}
function metrics(rows:Array<{truth:Label;prediction:Prediction}>){
 const matrix:Record<string,Record<string,number>>={};const perClass:Record<string,{support:number;predicted:number;tp:number;precision:number|null;recall:number|null;abstained:number}>={};
 for(const x of rows){matrix[x.truth]??={};matrix[x.truth][x.prediction]=(matrix[x.truth][x.prediction]??0)+1;}
 const labels=new Set([...rows.map(r=>r.truth),...rows.map(r=>r.prediction).filter(x=>x!=='abstain')]);
 for(const label of [...labels].sort()){const support=rows.filter(r=>r.truth===label).length,predicted=rows.filter(r=>r.prediction===label).length,tp=rows.filter(r=>r.truth===label&&r.prediction===label).length;perClass[label]={support,predicted,tp,precision:predicted?tp/predicted:null,recall:support?tp/support:null,abstained:rows.filter(r=>r.truth===label&&r.prediction==='abstain').length};}
 const accepted=rows.filter(x=>x.prediction!=='abstain'),correct=accepted.filter(x=>x.prediction===x.truth).length;
 const unsafe=accepted.filter(x=>x.truth==='reject'&&x.prediction!=='reject').length;
 const eligible=rows.filter(x=>x.truth!=='reject').length;const auto=accepted.filter(x=>x.prediction!=='reject');const autoCorrect=auto.filter(x=>x.prediction===x.truth).length;
 return {n:rows.length,accepted:accepted.length,coverage:accepted.length/rows.length,precisionConditional:accepted.length?correct/accepted.length:null,accuracyAll:correct/rows.length,autoFiled:auto.length,autoFilePrecision:auto.length?autoCorrect/auto.length:null,eligibleCoverage:eligible?auto.filter(x=>x.truth!=='reject').length/eligible:null,unsafeAcceptedReject:unsafe,matrix,perClass};
}
function predict(bytes:Buffer,name:string){
 const wav=decodeWav(bytes);if(!wav||!wav.channels.some(ch=>ch.some(v=>Math.abs(v)>=1/32768)))return {named:'reject' as Prediction,blind:'reject' as Prediction,guarded:'reject' as Prediction,categoryNamed:null,categoryBlind:null};
 const power=wav.channels.map(c=>c.reduce((acc,v)=>acc+v*v,0));const strongest=power.indexOf(Math.max(...power));const a=asAudioBuffer({...wav,channels:[wav.channels[strongest]]});const native=asAudioBuffer(wav);const m=calculateAudioMetrics(a);const bpm=detectBpm(native);
 const named=classifySample(a,name,m,0),blind=classifySample(a,'',m,0);const cn=detectLoopVsOneShot(native,name,bpm,m.sustainFactor).category,cb=detectLoopVsOneShot(native,'',bpm,m.sustainFactor).category;
 // Illustrative gate, not calibrated; it never writes or authorizes filing.
 const hasAc=wav.channels.some(ch=>{const mean=ch.reduce((sum,v)=>sum+v,0)/ch.length;return ch.some(v=>Math.abs(v-mean)>=1/32768);});
 const guarded:Prediction=!hasAc?'reject':named.type===blind.type&&cn===cb&&blind.type!=='other'&&blind.acousticConfidence>=.9?blind.type:'abstain';
 return {named:named.type as Prediction,blind:blind.type as Prediction,guarded,categoryNamed:cn,categoryBlind:cb};
}
async function evaluate(rootArg:string,referenceRel:string,split:Split){
 const root=await fs.realpath(rootArg);if(root===path.parse(root).root||!(await fs.stat(root)).isDirectory())throw Error('Racine invalide.');
 const manifest=await confined(root,referenceRel);if((await fs.stat(manifest)).size>5*1024*1024)throw Error('Référentiel trop grand.');const rows=validate(JSON.parse(await fs.readFile(manifest,'utf8')));const selected=rows.filter(r=>r.split===split);if(!selected.length)throw Error('Split vide.');
 const p:Array<{id:string;truth:Label;named:Prediction;blind:Prediction;guarded:Prediction;categoryTruth?:Row['category'];categoryNamed:string|null;categoryBlind:string|null;}> = [];
 for(const row of selected){const f=await confined(root,row.file);const st=await fs.stat(f);if(!st.isFile()||st.size>64*1024*1024)throw Error(`Fichier hors limites: ${row.id}`);const bytes=await fs.readFile(f);if(digest(bytes)!==row.sha256)throw Error(`SHA différent: ${row.id}`);const pred=predict(bytes,path.basename(f));p.push({id:row.id,truth:row.type,categoryTruth:row.category,...pred});}
 return {schemaVersion:1,split,qualification:'indicative-core-classifier-only-no-auto-filing',threshold:'illustrative 0.9 uncalibrated',groups:new Set(selected.map(r=>r.group)).size,rows:selected.length,named:metrics(p.map(r=>({truth:r.truth,prediction:r.named}))),blind:metrics(p.map(r=>({truth:r.truth,prediction:r.blind}))),guarded:metrics(p.map(r=>({truth:r.truth,prediction:r.guarded}))),nameDisagreement:p.filter(r=>r.named!==r.blind).map(r=>r.id),categoryLabeled:p.filter(r=>r.categoryTruth).length,categoryNamedCorrect:p.filter(r=>r.categoryTruth&&r.categoryTruth===r.categoryNamed).length,categoryBlindCorrect:p.filter(r=>r.categoryTruth&&r.categoryTruth===r.categoryBlind).length,disagreements:p.filter(r=>r.truth!==r.blind||r.truth!==r.named||r.guarded==='abstain').map(r=>({id:r.id,truth:r.truth,named:r.named,blind:r.blind,guarded:r.guarded}))};
}
async function selftest(){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'resonance-eval-selftest-'));try{
  const a=metrics([{truth:'kick',prediction:'kick'},{truth:'snare',prediction:'kick'},{truth:'snare',prediction:'abstain'},{truth:'reject',prediction:'kick'}]);assert.equal(a.perClass.kick.precision,1/3);assert.equal(a.coverage,.75);assert.equal(a.unsafeAcceptedReject,1);assert.equal(a.autoFilePrecision,1/3);
  const entries:Row[]=[];for(const [i,name,signal,type,split,group] of [
   [1,'AZ_Kick_silence.wav',new Float32Array(4000),'reject','test','g1'],
   [2,'test_tone.wav',Float32Array.from({length:4000},(_,n)=>.2*Math.sin(2*Math.PI*440*n/24000)),'other','test','g2'],
   [3,'AZ_Vocal_measure.wav',Float32Array.from({length:4100},(_,n)=>.3*Math.sin(2*Math.PI*650*n/24000)),'other','test','g3'],
   [4,'calibration.wav',Float32Array.from({length:4200},(_,n)=>.1*Math.sin(2*Math.PI*120*n/24000)),'other','calibration','g4'],
   [5,'AZ_Kick_DC.wav',new Float32Array(4001).fill(.1),'reject','test','g5'],
  ] as Array<[number,string,Float32Array,Label,Split,string]>){const bytes=encodeWav24([signal],24000);await fs.writeFile(path.join(root,name),bytes);entries.push({id:`S${i}`,file:name,sha256:digest(bytes),group,split,type});}
  const file=path.join(root,'labels.json');await fs.writeFile(file,JSON.stringify({schemaVersion:1,entries}));const r=await evaluate(root,'labels.json','test');assert.equal(r.rows,4);assert(r.nameDisagreement.includes('S3'));assert.equal(r.blind.unsafeAcceptedReject,1);assert.equal(r.guarded.unsafeAcceptedReject,0);
  assert.throws(()=>validate({schemaVersion:1,entries:[entries[0],{...entries[1],group:entries[0].group,split:'calibration'}]}),/Groupe commun/);assert.throws(()=>validate({schemaVersion:1,entries:[entries[0],{...entries[0],id:'dup'}]}),/dupliqué/);
  await assert.rejects(confined(root,'../bad.wav'));await fs.symlink(path.join(root,'test_tone.wav'),path.join(root,'link.wav'));await assert.rejects(confined(root,'link.wav'));
  const before=await fs.readFile(path.join(root,entries[0].file));await fs.writeFile(path.join(root,entries[0].file),Buffer.concat([before,Buffer.from([0])]));await assert.rejects(evaluate(root,'labels.json','test'),/SHA différent/);
  return {selftest:'PASS',note:'synthetic signals only, not instrument recognition scores',matrixUnit:true,groupLeakRefused:true,duplicateRefused:true,escapeRefused:true,symlinkRefused:true,shaMismatchRefused:true,benchmark:r};
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
try{const args=process.argv.slice(2);if(args.length===1&&args[0]==='--selftest')console.log(JSON.stringify(await selftest(),null,2));else{if(args.length!==3||!['calibration','test'].includes(args[2]))throw Error('Usage: eval-tri-reference.mts <copie locale autorisée> <labels.json relatif> <calibration|test>');console.log(JSON.stringify(await evaluate(args[0],args[1],args[2] as Split),null,2));}}catch(err){console.error(err instanceof Error?err.message:String(err));process.exitCode=1;}
