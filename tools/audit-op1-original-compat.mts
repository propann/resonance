/** Audit 07, exact candidate bbd1e39. Synthetic buffers and mocked bridge only.
 * Assertions record defects on the audited revision. No hardware operations. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { encodeOp1SamplerPatch, readOp1PatchMeta } from '../src/services/hardware/op1og';
import { useOp1Store } from '../src/stores/op1Store';
import { audioBufferToWavBlob } from '../src/services/audioConverter';
import { decodeWav } from './wav-node.mts';
const require=createRequire(import.meta.url);
const {validateOriginalSampler}=require('../desktop/op1OriginalGuard.cjs');
const results:Record<string,unknown>={base:'bbd1e3933e44a3fcc8f6a0dbd34f7f4d6fc21be6'};
const audio=(rate:number,...channels:Float32Array[])=>({
  sampleRate:rate,length:channels[0].length,duration:channels[0].length/rate,numberOfChannels:channels.length,getChannelData:(i:number)=>channels[i]
}) as unknown as AudioBuffer;
// N13 extension: direct OG encoder tags a 48k source 44.1k without converting.
const source=audio(48000, Float32Array.from({length:48000},(_,i)=>.1*Math.sin(2*Math.PI*1000*i/48000)));
const og=await encodeOp1SamplerPatch(source,{name:'Fixture',rootMidiNote:60}).arrayBuffer();
const h=readOp1PatchMeta(og);assert.equal(h.sampleRate,44100);assert.equal(h.frames,48000);assert.ok(h.durationSec>1.08);validateOriginalSampler({target:'op-1-original',aif:og});
results.N13={sourceDuration:source.duration,exportDuration:h.durationSec,frames:h.frames,ipcGuardAccepted:true};
// N78: silent but structurally valid original sampler passes last-line IPC guard.
const silence=await encodeOp1SamplerPatch(audio(44100,new Float32Array(4410)),{name:'SilentFixture',rootMidiNote:60}).arrayBuffer();
assert.ok(validateOriginalSampler({target:'op-1-original',aif:silence}));
results.N78={silentFrames:4410,accepted:true};
// N79: actual store races two refreshes; a late previous device overwrites newer.
let finishA:(x:{root:string;packs:string[]})=>void=()=>{};
const first=new Promise<{root:string;packs:string[]}>(resolve=>{finishA=resolve;});
let calls=0;
Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceOP1:{
  detect:()=>++calls===1?first:Promise.resolve({root:'fixture-B',packs:['B.aif']}),
  storage:async()=>({root:'fixture-B',totalBytes:1000,freeBytes:800,packs:[]})
}}});
const a=useOp1Store.getState().refresh();const b=useOp1Store.getState().refresh();await b;
assert.equal(useOp1Store.getState().root,'fixture-B');
finishA({root:'fixture-A',packs:['A.aif']});await a;
const st=useOp1Store.getState();assert.equal(st.root,'fixture-A');assert.equal(st.storage?.root,'fixture-B');
results.N79={root:st.root,storageRoot:st.storage?.root,packs:st.packs,status:st.status};
// N80: recorder's intended normalized blob differs from actual App save path.
const input=audio(44100,Float32Array.from({length:4410},(_,i)=>.05*Math.sin(2*Math.PI*1000*i/44100)));
const requested=decodeWav(Buffer.from(await audioBufferToWavBlob(input,{bitDepth:24,normalize:true,targetPeakDb:-.2,removeDc:true}).arrayBuffer()))!;
const stored=decodeWav(Buffer.from(await audioBufferToWavBlob(input,{bitDepth:24,normalize:false}).arrayBuffer()))!;
const peak=(arr:Float32Array)=>arr.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
assert.ok(peak(requested.channels[0])>.95);assert.ok(peak(stored.channels[0])<.051);
results.N80={previewBlobPeak:peak(requested.channels[0]),actuallySavedPeak:peak(stored.channels[0]),declaredPeakDb:-.2};
console.log(JSON.stringify(results,null,2));
