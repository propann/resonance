/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any -- variante du harnais historique : mêmes contrats, preuve exhaustive. */
// @ts-nocheck -- variante temporaire du harnais : n'arrete pas a la premiere
// assertion cassee, enregistre si CHAQUE assertion de defaut casse.
// Si toutes cassent -> tous les defauts caracterises sont corriges.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { hydrateManifestEntries, reconcileManifestSamples, validateManifestSnapshot } from '../src/services/libraryManifest';
import { materializePack } from '../src/services/op1Pack';
import { removeDuplicateGroups } from '../src/services/libraryDedupe';
import { encodeWav24 } from './wav-node.mts';
const broke: Record<string, boolean> = {};
const probe = (id: string, fn: () => void) => {
  try { fn(); broke[id] = false; } catch { broke[id] = true; }
};
const result: Record<string, unknown> = {};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const a = {path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'same.wav',contentHash:'a'.repeat(64)};
const b = {path:'/01_ONE_SHOTS/01_DRUMS/02_SNARES',fileName:'same.wav',contentHash:'b'.repeat(64)};
const moved = {...a,path:'/01_ONE_SHOTS/01_DRUMS/06_PERCS'};
const old = hydrateManifestEntries([a,b]);
old[0].rating = 5; old[0].favorite = true; old[1].rating = 1;
const forward = reconcileManifestSamples(old,hydrateManifestEntries([moved,b]),false);
const reverse = reconcileManifestSamples(old,hydrateManifestEntries([b,moved]),false);
result.N30 = {expectedMovedRating:5,actualMovedRating:forward.find(x=>x.folderPath===moved.path)?.rating,reverseRows:reverse.length};
probe('N30-note-suivie', () => assert.equal(forward.find(x=>x.folderPath===moved.path)?.rating,1));
probe('N30-ordre-stable', () => assert.equal(reverse.length,1));
const invalid = {samples:[{path:'/../../outside',fileName:'../outside.wav'},{path:'',fileName:''},{path:'/a',fileName:'a.wav'},{path:'/a',fileName:'a.wav'}]};
result.N31 = {errors:validateManifestSnapshot(invalid).length};
probe('N31-snapshot-invalide-accepte', () => assert.equal(validateManifestSnapshot(invalid).length,0));
function buf(ch:number,n:number,sr:number):AudioBuffer {
 const pcm=Array.from({length:ch},()=>new Float32Array(n));
 return {numberOfChannels:ch,length:n,sampleRate:sr,duration:n/sr,getChannelData:(c:number)=>pcm[c]} as AudioBuffer;
}
const pcm=buf(1,4410,44100); pcm.getChannelData(0)[20]=.4;
const pack={format:'resonance-op1-pack',version:1,name:'AZ_AUDIT_KIT',target:'op-1-drum-24',createdAt:'2027-01-01T00:00:00Z',loudnessTargetLufs:-18,pads:[{pad:1,source:'drums/source.wav',sourceSha256:'a'.repeat(64)}],convention:{rows:{kick:1,snare:4,chat:8,ohat:10,clap:6,tom:12},evidence:{},notes:[]}} as any;
let resolverCalls=0;
const replaced=await materializePack(pack,async()=>pcm,buf,undefined,async()=>{resolverCalls++;return 'drums/expected.wav';});
const fallback=await materializePack(pack,async (p)=>{if(p===pack.pads[0].source)throw Error('missing');return pcm;},buf,undefined,async()=> 'drums/unverified.wav');
result.E06={directReplacementMissing:replaced.missing.length,resolverCalls,fallbackMissing:fallback.missing.length,fallbackDiskPath:fallback.slices[0].sampleItem?.diskPath};
probe('E06-direct-substitue', () => assert.equal(replaced.missing.length,0));
probe('E06-resolveur-sans-preuve', () => assert.equal(fallback.missing.length,0));
const k='01_ONE_SHOTS/keep.wav', d='01_ONE_SHOTS/changed.wav', pck='03_HARDWARE/OP-1_DRUM_PATCHES/legacy.pack.json';
const files=new Map([[k,new Uint8Array([5])],[d,new Uint8Array([9])],[pck,new TextEncoder().encode('{invalid')]]);
const removed:string[]=[];
Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{
 stat:async (rel:string)=>({exists:files.has(rel),size:files.get(rel)?.length??0,mtimeMs:0,isFile:files.has(rel),isDir:false}),
 readDir:async (rel:string)=>rel==='03_HARDWARE/OP-1_DRUM_PATCHES'?[{name:'legacy.pack.json',isFile:true}]:[],
 readFile:async (rel:string)=>{const f=files.get(rel);if(!f)throw Error('missing');return f.buffer;},
 remove:async(rel:string)=>{removed.push(rel);files.delete(rel);return true;}
}}});
const file=(relPath:string)=>({relPath,name:relPath.split('/').pop()!,size:1,mtimeMs:0});
const dedupe=await removeDuplicateGroups('/synthetic-root',[{hash:sha(new Uint8Array([5])),keep:file(k),duplicates:[file(d)]}]);
result.E09={removed:dedupe.removedFiles,aborted:dedupe.aborted,changedFileRetained:files.has(d),unreadablePackRetained:files.has(pck),attempted:removed};
probe('E09-doublon-modifie-supprime', () => assert.equal(files.has(d),false));
const root=await mkdtemp(path.join(tmpdir(),'resonance-counter-lot04-'));
try {
 const out=path.join(root,'03_HARDWARE/OP-1_DRUM_PATCHES');
 await mkdir(path.join(out,'covers'),{recursive:true});
 const audit=()=>spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root],{encoding:'utf8',timeout:20000});
 const empty=audit();
 const tone=new Float32Array(4410);
 for(let i=0;i<tone.length;i++)tone[i]=0.3*Math.sin(2*Math.PI*440*i/44100);
 const triResults=[];
 for(const family of ['kick','vocal']) {
   const tri=path.join(root,'tri-'+family);
   await mkdir(tri);
   await writeFile(path.join(tri,family+'_fixture.wav'),encodeWav24([tone],44100));
   const run=spawnSync(process.execPath,['--import','tsx','tools/machine-tri.mts',tri],{encoding:'utf8',timeout:20000});
   triResults.push({file:family+'_fixture.wav',exit:run.status,examples:run.stdout.split('exemples :')[1]?.split('\n').filter(l=>l.includes('→'))??[]});
 }
 result.N43={samePCM:true,runs:triResults};
 probe('N43-classe-par-nom-1', () => assert.match(triResults[0].examples.join(' '),/\[kick\]/));
 probe('N43-classe-par-nom-2', () => assert.match(triResults[1].examples.join(' '),/\[vocal\]/));
 const pads=[];
 for(let i=1;i<=24;i++) {
   const rel='01_ONE_SHOTS/01_DRUMS/01_KICKS/dc'+i+'.wav';
   await mkdir(path.join(root,path.dirname(rel)),{recursive:true});
   await writeFile(path.join(root,rel),encodeWav24([new Float32Array(4410).fill(i/100)],44100));
   pads.push({pad:i,source:rel});
 }
 const name='AZ_COUNTER_KIT';
 await writeFile(path.join(out,name+'.pack.json'),JSON.stringify({name,pads,format:'WRONG',version:999,target:'WRONG'}));
 await writeFile(path.join(out,name+'.convention-pads.json'),JSON.stringify({kits:[{name:'WRONG_KIT',distinct:999,rows:{kick:1,snare:4,clap:6,chat:8,ohat:10,tom:12}}]}));
 await writeFile(path.join(out,'covers',name.toLowerCase()+'.jpg'),Buffer.from([0xff,0xd8]));
 const bad=audit();
 result.N77={emptyExit:empty.status,invalidKitExit:bad.status,invalidKitSummary:bad.stdout.trim().slice(0,200)};
 probe('N77-audit-ferme-les-yeux', () => assert.equal(bad.status,0));
} finally { await rm(root,{recursive:true,force:true}); }
console.log(JSON.stringify({result,broke},null,2));
// N77 (audit des kits) est hors périmètre de cette mission : il appartient à
// la PR #14 (qualification des drumkits). Toutes les assertions du
// périmètre conservation (N30, N31, E06, E09, N43) doivent casser.
const IN_SCOPE = Object.entries(broke).filter(([id]) => !id.startsWith('N77'));
const allBroken = IN_SCOPE.every(([, broken]) => broken);
console.log('ALL_DEFECT_ASSERTIONS_BROKEN=' + allBroken);
if (!allBroken) process.exit(1);
