/** Reproductions de l'audit du 01/01/2027. Ne prend aucun chemin utilisateur.
 * Tous les fichiers sont des sentinelles ou des signaux de mesure artificiels.
 * Les assertions caractérisent les défauts observés, PAS des critères de succès produit.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import JSZip from 'jszip';
import { audioBufferToWavBlob, exportEp133ProjectPack } from '../src/services/audioConverter';
import { saveRackPatch, listRackPatches } from '../src/services/rackPatches';
import { validatePack, materializePack, type Op1PackFile } from '../src/services/op1Pack';
import type { SampleItem } from '../src/types/sample';
import { calculateAudioMetrics } from '../src/services/audioAnalyzer';
import { removeDuplicateGroups } from '../src/services/libraryDedupe';
import type { RackState } from '../src/rack/types';

const result: Record<string, unknown> = {};
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'resonance-audit-'));
const makeBuffer = (channels: number, length: number, sampleRate: number): AudioBuffer => {
  const data = Array.from({length: channels}, () => new Float32Array(length));
  return {numberOfChannels: channels, length, sampleRate, duration: length / sampleRate, getChannelData: (c: number) => data[c]} as unknown as AudioBuffer;
};
const pack: Op1PackFile = {format:'resonance-op1-pack', version:2, target:'op-1-drum-24', name:'AUDIT', createdAt:'2027-01-01', loudnessTargetLufs:-18, pads:[], convention:{rows:{kick:1,snare:4,chat:8,ohat:10,clap:6,tom:12},evidence:{},notes:[]} as never};
try {
  // E01: stereo right-only impulse; trim must use all channels.
  const stereo = makeBuffer(2, 400, 44100);
  stereo.getChannelData(1)[100] = .5;
  const wav = await audioBufferToWavBlob(stereo, {monoSum:true, trimSilence:true, removeDc:false}).arrayBuffer();
  const v = new DataView(wav);
  result.E01 = {inputFrames:400, inputRightPeak:.5, outputFrames:v.getUint32(40,true)/2, outputFirstSample:v.getInt16(44,true)};
  assert.equal(v.getUint32(40,true), 2);
  assert.equal(v.getInt16(44,true),0);
  // E02: RIFF odd chunk length requires a pad byte (encoder must not add it to data size).
  const one = makeBuffer(1,1,44100); one.getChannelData(0)[0]=.5;
  const odd = await audioBufferToWavBlob(one,{bitDepth:24,removeDc:false}).arrayBuffer();
  result.E02 = {fileBytes:odd.byteLength, dataBytes:new DataView(odd).getUint32(40,true)};
  assert.equal(odd.byteLength,47);
  // E03: EP-133 category slots and requested starting slot.
  const impulse=makeBuffer(1,441,44100);impulse.getChannelData(0)[100]=.5;
  const sample=(name:string,type:string)=>({id:name,name,type,category:'one-shot',audioBuffer:impulse,sampleRate:44100} as unknown as SampleItem);
  // Adapter uniquement l'API FileReader de Chromium au Blob natif Node.
  Object.defineProperty(globalThis,'FileReader',{configurable:true,value:class {
    onload?: (e:unknown)=>void; onerror?: (e:unknown)=>void;
    readAsArrayBuffer(blob:Blob){void blob.arrayBuffer().then(result=>this.onload?.({target:{result}}),error=>this.onerror?.({target:{error}}));}
  }});
  const ep=await exportEp133ProjectPack([sample('AUDIT_SNARE','snare'),sample('AUDIT_HAT','hihat')],{startingSlot:500,loudnessMatch:false});
  const zip=await JSZip.loadAsync(await ep.arrayBuffer());
  const names=Object.keys(zip.files).filter(n=>n.endsWith('.wav'));
  result.E03={requestedSlot:500,files:names};
  assert(names.some(n=>n.includes('100-199)/001_')));
  assert(names.some(n=>n.includes('200-299)/002_')));
  // E04: concurrent rack patch saves, independent names must both survive.
  const kv=new Map<string,string>();
  Object.defineProperty(globalThis,'window',{value:{},configurable:true});
  Object.defineProperty(globalThis,'localStorage',{value:{getItem:(k:string)=>kv.get(k)??null,setItem:(k:string,v:string)=>kv.set(k,v)},configurable:true});
  const state={version:1,modules:[]} as RackState;
  await Promise.all([saveRackPatch('AUDIT_A',state),saveRackPatch('AUDIT_B',state)]);
  const patches=await listRackPatches(); result.E04={requested:2,saved:patches.map(p=>p.name)};assert.equal(patches.length,1);
  // E05: missing convention accepted by schema; no physical materialization needed.
  const invalid={...pack,convention:undefined};
  result.E05={validationErrors:validatePack(invalid)}; assert.equal(validatePack(invalid).length,0);
  // E06: a pack follows path, not immutable source identity.
  const source='01_ONE_SHOTS/01_DRUMS/01_KICKS/AUDIT.wav';
  const fixturePack={...pack,pads:[{pad:1,source}]};
  const stock=new Map([[source,impulse]]);
  const load=async (rel:string)=>{const a=stock.get(rel);if(!a)throw Error('missing');return a;};
  const before=await materializePack(fixturePack,load,makeBuffer);
  stock.delete(source);stock.set('01_ONE_SHOTS/01_DRUMS/02_SNARES/AUDIT.wav',impulse);
  const after=await materializePack(fixturePack,load,makeBuffer);
  result.E06={missingBefore:before.missing.length,missingAfter:after.missing.length};assert.equal(before.missing.length,0);assert.equal(after.missing.length,1);
  // E07: CLI purge is exercised ONLY on a new temporary fake disk, never a device.
  const fakeDevice=path.join(root,'fake-device'), emptyLib=path.join(root,'empty-lib');
  await fs.mkdir(path.join(fakeDevice,'drum','user'),{recursive:true});await fs.mkdir(emptyLib);
  const old=path.join(fakeDevice,'drum','user','user-original.aif');await fs.writeFile(old,'SENTINEL - NO AUDIO');
  const child=spawnSync(process.execPath,['--import','tsx','tools/fabrique-pack-batterie.mts',emptyLib,'--kits','AZ_HIPHOP_KIT','--machine',fakeDevice,'--purge-machine'],{encoding:'utf8',timeout:20000});
  const alive=await fs.stat(old).then(()=>true,()=>false);
  result.E07={exit:child.status,oldRetained:alive,log:(child.stdout+child.stderr).replaceAll(root,'<tmp>').split('\n').filter(l=>/purge|ÉCHEC|problème|conforme/.test(l)).slice(0,8)};
  assert.equal(alive,false);assert.notEqual(child.status,0);
  // E08: cleanup cannot distinguish a failed conversion from a disposable file.
  const reception=path.join(root,'reception-lib','00_RECEPTION');const downloads=path.join(root,'downloads');
  await fs.mkdir(reception,{recursive:true});await fs.mkdir(downloads);
  const nonWav=path.join(reception,'FAILED.flac');await fs.writeFile(nonWav,'SENTINEL - NOT A VALID CODEC');
  const clean=spawnSync(process.execPath,['--import','tsx','tools/reception-downloads.mts',path.dirname(reception),downloads,'--clean-only'],{encoding:'utf8',env:{...process.env,RESONANCE_ARCHIVES_DIR:path.join(root,'archives')},timeout:20000});
  result.E08={exit:clean.status,unconvertedRetained:await fs.stat(nonWav).then(()=>true,()=>false)};assert.equal(clean.status,0);assert.equal((result.E08 as {unconvertedRetained:boolean}).unconvertedRetained,false);
  // E09: le doublon a changé après la comparaison, et le fichier gardé existe.
  const keepRel='01_ONE_SHOTS/keep.wav', copyRel='01_ONE_SHOTS/copy.wav';
  const content=new Map<string,Uint8Array>([[keepRel,new Uint8Array([5])],[copyRel,new Uint8Array([9])]]);
  const attempted:string[]=[];
  Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{
    stat:async(rel:string)=>({exists:content.has(rel),size:content.get(rel)?.length??0,mtimeMs:0,isFile:content.has(rel),isDir:false}),
    remove:async(rel:string)=>{attempted.push(rel);content.delete(rel);return true;},
  }}});
  const file=(relPath:string)=>({relPath,name:relPath.split('/').pop()!,size:1,mtimeMs:0});
  const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new Uint8Array([5]))).toString('hex');
  const dedupe=await removeDuplicateGroups('/audit-fake-root',[{hash,keep:file(keepRel),duplicates:[file(copyRel)]}]);
  result.E09={removed:dedupe.removedFiles,changedCopyRetained:content.has(copyRel),attempted};assert.equal(content.has(copyRel),false);
  // E10: partial extraction gets falsely acknowledged on retry.
  const lib2=path.join(root,'partial-lib'), downloads2=path.join(root,'partial-downloads');
  await fs.mkdir(lib2);await fs.mkdir(downloads2);
  await fs.writeFile(path.join(downloads2,'partial.zip'),'SENTINEL - NO ARCHIVE');
  const fake7z=path.join(root,'fake7z.sh');
  await fs.writeFile(fake7z, '#!/bin/sh\nfor a in "$@"; do case "$a" in -o*) d="${a#-o}";; esac; done\nmkdir -p "$d"\nprintf partial > "$d/partial.txt"\nexit 2\n',{mode:0o700});
  const rargs=['--import','tsx','tools/reception-downloads.mts',lib2,downloads2];const renv={...process.env,SEVENZIP:fake7z};
  const first=spawnSync(process.execPath,rargs,{encoding:'utf8',env:renv,timeout:20000});
  const marker=path.join(lib2,'00_RECEPTION','.reception-done');
  const done1=await fs.readFile(marker,'utf8');
  const second=spawnSync(process.execPath,rargs,{encoding:'utf8',env:renv,timeout:20000});
  const done2=await fs.readFile(marker,'utf8');
  result.E10={firstExit:first.status,secondExit:second.status,firstMarked:done1.includes('partial.zip'),secondMarked:done2.includes('partial.zip'),secondLog:second.stdout.includes('déjà reçu')};
  assert(!done1.includes('partial.zip'));assert(done2.includes('partial.zip'));
  // E11: les mesures de niveau ne voient pas un canal droit actif.
  const metrics = calculateAudioMetrics(stereo);
  result.E11={rightPeak:.5,expectedPeakDb:-6.02,reportedPeakDb:metrics.peakDb,reportedLufs:metrics.lufs};assert.equal(metrics.peakDb,-96);
  // E12: sous-échantillonnage sans filtrage anti-repliement.
  Object.defineProperty(globalThis,'AudioBuffer',{configurable:true,value:class {
    constructor(o:{numberOfChannels:number,length:number,sampleRate:number}){return makeBuffer(o.numberOfChannels,o.length,o.sampleRate);}
  }});
  const high=makeBuffer(1,9600,96000);
  for(let i=0;i<high.length;i++)high.getChannelData(0)[i]=.5*Math.sin(2*Math.PI*30000*i/96000);
  const down=await audioBufferToWavBlob(high,{sampleRate:44100,removeDc:false,bitDepth:32}).arrayBuffer();
  const dv=new DataView(down),frames=dv.getUint32(40,true)/4;let sq=0;
  for(let i=0;i<frames;i++)sq+=dv.getFloat32(44+4*i,true)**2;
  result.E12={inputHz:30000,inputRate:96000,outputRate:44100,outputRms:Math.sqrt(sq/frames)};
  assert(Math.sqrt(sq/frames)>.1);
  console.log(JSON.stringify(result,null,2));
} finally { await fs.rm(root,{recursive:true,force:true}); }
