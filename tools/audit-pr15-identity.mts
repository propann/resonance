// @ts-nocheck -- observations independently reproduced on bf9dbb8
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { hydrateManifestEntries, reconcileManifestSamples, validateManifestSnapshot } from '../src/services/libraryManifest';
import { materializePack } from '../src/services/op1Pack';
import { removeDuplicateGroups } from '../src/services/libraryDedupe';
const results={};
const hash='a'.repeat(64);
const old=hydrateManifestEntries([{path:'/01_ONE_SHOTS/A',fileName:'x.wav',contentHash:hash}]);old[0].rating=5;
const two=reconcileManifestSamples(old,hydrateManifestEntries([{path:'/01_ONE_SHOTS/B',fileName:'x.wav',contentHash:hash},{path:'/01_ONE_SHOTS/C',fileName:'x.wav',contentHash:hash}]),false);
results.N30={oldCount:1,newCount:two.length,ratings:two.map(x=>x.rating)};assert.deepEqual(results.N30.ratings,[5,5]);
const win=validateManifestSnapshot({samples:[{path:'/01_ONE_SHOTS/A',fileName:'..\\escape.wav'},{path:'/01_ONE_SHOTS/A',fileName:'CON.wav'}]});
const aliases=validateManifestSnapshot({samples:[{path:'/01_ONE_SHOTS/A',fileName:'x.wav'},{path:'/01_ONE_SHOTS/A/',fileName:'x.wav'}]});
results.N31={windowsErrors:win,aliasErrors:aliases};assert.equal(win.length,0);assert.equal(aliases.length,0);
function buf(ch,n,sr){const pcm=Array.from({length:ch},()=>new Float32Array(n));return {numberOfChannels:ch,length:n,sampleRate:sr,duration:n/sr,getChannelData:c=>pcm[c]};}
const wrong=buf(1,4410,44100);wrong.getChannelData(0)[15]=.3;
const pack={format:'resonance-op1-pack',version:1,name:'AZ_AUDIT_KIT',target:'op-1-drum-24',createdAt:'2027-01-01T00:00:00Z',loudnessTargetLufs:-18,pads:[{pad:1,source:'drums/source.wav',sourceSha256:hash}],convention:{rows:{kick:1,snare:4,chat:8,ohat:10,clap:6,tom:12},evidence:{},notes:[]}};
const sequence=[];
const materialized=await materializePack(pack,async()=>{sequence.push('decode replaced bytes');return wrong;},buf,undefined,async()=>{sequence.push('hash different read: original bytes');return hash;});
results.E06={sequence,missing:materialized.missing.length,acceptedWrongBuffer:materialized.slices[0].audioBuffer?.getChannelData(0)[15]!==undefined};
assert.equal(results.E06.missing,0);
const k='01_ONE_SHOTS/keep.wav',d='01_ONE_SHOTS/copy.wav',ref='03_HARDWARE/OP-1_DRUM_PATCHES/legacy.pack.json';
const files=new Map([[k,new Uint8Array([5])],[d,new Uint8Array([5])],[ref,new TextEncoder().encode(JSON.stringify({pads:[{source:d}]}))]]);
const removed=[];
Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{
 stat:async rel=>({exists:files.has(rel),size:files.get(rel)?.length??0,mtimeMs:0,isFile:files.has(rel),isDir:false}),
 readDir:async rel=>{if(rel==='03_HARDWARE/OP-1_DRUM_PATCHES')throw Object.assign(Error('permission denied'),{code:'EACCES'});return [];},
 readFile:async rel=>{const f=files.get(rel);if(!f)throw Error('missing');return f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength);},
 removeFileIfSha256:async(rel,hash)=>{const f=files.get(rel);if(!f||createHash('sha256').update(f).digest('hex')!==hash)return false;removed.push(rel);return files.delete(rel);}
}}});
const file=relPath=>({relPath,name:relPath.split('/').pop(),size:1,mtimeMs:0});
const dedupe=await removeDuplicateGroups('/synthetic-root',[{hash:createHash('sha256').update(new Uint8Array([5])).digest('hex'),keep:file(k),duplicates:[file(d)]}]);
results.E09={aborted:dedupe.aborted,removed:dedupe.removedFiles,referencedFileRetained:files.has(d),attempted:removed};assert.equal(files.has(d),false);
console.log(JSON.stringify(results,null,2));
