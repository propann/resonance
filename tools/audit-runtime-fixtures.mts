/** Audit 03 — characterization, synthetic signals, mocked clock/driver only.
 * These assertions describe defects in the pinned candidate, not desired behavior.
 * Never run on a real sound library, microphone or MIDI instrument. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { audioEngine } from '../src/services/audioEngine';
import { audioGraph } from '../src/services/audioGraph';
import { AnalysisPool } from '../src/services/analysisPool';
import { cacheBuffer, cacheBlobUrl, getCachedBuffer, getCachedBlobUrl, clearBufferCache } from '../src/services/audioBufferCache';
import { createSampleAudioResolver } from '../src/services/sampleAudioResolver';
import { readOp1PatchMeta, encodeOp1DrumPatch } from '../src/services/hardware/op1og';
import { buildOp1QuickKit } from '../src/services/op1QuickKit';
import { renderRegionChannels } from '../src/components/waveform/gainEnvelope';
import type { SampleItem } from '../src/types/sample';
const result: Record<string,unknown> = {};
const buf=(c:number,n:number,sr:number):AudioBuffer=>{const a=Array.from({length:c},()=>new Float32Array(n));return {numberOfChannels:c,length:n,sampleRate:sr,duration:n/sr,getChannelData:(i:number)=>a[i]} as unknown as AudioBuffer;};
// N01 must be tested in a separate process with a strict time limit: spawn fails forever.
if(process.argv[2]==='worker-failure-fixture'){
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:class{constructor(){throw Error('fixture: worker constructor refused');}}});
  console.log('READY_FOR_TEST');
  await new AnalysisPool(1).analyse(buf(1,1,44100),'fixture',0);
  process.exitCode=9;
} else {
  const child=spawnSync(process.execPath,['--import','tsx','tools/audit-runtime-fixtures.mts','worker-failure-fixture'],{encoding:'utf8',timeout:3000});
  result.N01={entered:child.stdout.includes('READY_FOR_TEST'),timeout:(child.error as NodeJS.ErrnoException | undefined)?.code==='ETIMEDOUT',workerRefused:child.stderr.includes('fixture: worker constructor refused')};
  assert.deepEqual(result.N01,{entered:true,timeout:true,workerRefused:true});
  // N02: a worker that never answers, then dispose the pool.
  Object.defineProperty(globalThis,'Worker',{configurable:true,value:class{postMessage(){} terminate(){}}});
  const pool=new AnalysisPool(1);const job=pool.analyse(buf(1,8,44100),'fixture',0);pool.dispose();
  const outcome=await Promise.race([job.then(()=> 'resolved',()=> 'rejected'),new Promise(r=>setTimeout(()=>r('pending'),60))]);
  result.N02={afterDispose:outcome};assert.equal(outcome,'pending');
  // N03: synthetic buffers + tiny blobs; no sound or large heap allocation.
  clearBufferCache();const long=()=>({duration:400} as AudioBuffer);
  cacheBuffer('a',long());cacheBlobUrl('a',URL.createObjectURL(new Blob(['a'])),1);
  cacheBuffer('b',long());cacheBlobUrl('b',URL.createObjectURL(new Blob(['b'])),1);
  result.N03={evictedBuffer:!getCachedBuffer('a'),oldBlobStillPresent:!!getCachedBlobUrl('a')};assert.deepEqual(result.N03,{evictedBuffer:true,oldBlobStillPresent:true});clearBufferCache();
  // Mock only Web Audio node boundary; call the production engine/clock logic.
  let t=0;let raf:(()=>void)|undefined;
  Object.defineProperty(globalThis,'requestAnimationFrame',{configurable:true,value:(fn:()=>void)=>{raf=fn;return 1;}});
  Object.defineProperty(globalThis,'cancelAnimationFrame',{configurable:true,value:()=>{raf=undefined;}});
  const param=()=>({value:0,setValueAtTime(v:number){this.value=v;}});
  const gains:Array<{gain:ReturnType<typeof param>}> = [];
  const sources:Array<{buffer:AudioBuffer|null,playbackRate:ReturnType<typeof param>,loop:boolean,loopStart:number,loopEnd:number,onended:null|(()=>void),startArgs:number[],connect:()=>void,disconnect:()=>void,start:(...a:number[])=>void,stop:()=>void}> = [];
  const connectable=()=>({connect(){},disconnect(){}});
  const ctx={get currentTime(){return t;},sampleRate:44100,createGain:()=>{const n={...connectable(),gain:param()};gains.push(n);return n;},createAnalyser:()=>({...connectable(),fftSize:512,smoothingTimeConstant:0,getByteTimeDomainData(){},getByteFrequencyData(){}}),createBiquadFilter:()=>({...connectable(),type:'',frequency:param()}),createStereoPanner:()=>({...connectable(),pan:param()}),createBuffer:buf,createBufferSource:()=>{const n={...connectable(),buffer:null as AudioBuffer|null,playbackRate:param(),loop:false,loopStart:0,loopEnd:0,onended:null as null|(()=>void),startArgs:[] as number[],start(...args:number[]){this.startArgs=args;},stop(){}};sources.push(n);return n;}};
  audioGraph.getContext=()=>ctx as unknown as AudioContext;audioGraph.getMasterInput=()=>connectable() as unknown as AudioNode;
  const signal=buf(1,44100,44100);signal.getChannelData(0)[0]=.5;signal.getChannelData(0)[44099]=-.25;
  let lastState=audioEngine.getState();const unsub=audioEngine.subscribe(s=>{lastState={...s};});
  audioEngine.play(signal,'end');sources.at(-1)!.onended!();
  result.N07={engine:audioEngine.getState().isPlaying,subscriber:lastState.isPlaying};assert.deepEqual(result.N07,{engine:false,subscriber:true});
  t=0;audioEngine.play(signal,'pitch',{pitchSemitones:12});t=.2;raf?.();
  result.N08={sourceRate:sources.at(-1)!.playbackRate.value,position:audioEngine.getState().currentTime,expected:.4};assert.equal(audioEngine.getState().currentTime,.2);
  audioEngine.play(signal,'gain',{pitchSemitones:12,loudnessGainDb:-6});const before={rate:sources.at(-1)!.playbackRate.value,gain:gains[1].gain.value};audioEngine.seek(.1);
  const after={rate:sources.at(-1)!.playbackRate.value,gain:gains[1].gain.value};result.N09={before,after};assert.equal(before.rate,2);assert.equal(after.rate,1);assert.equal(after.gain,1);
  // Reverse should be invertible; toggling off currently reuses reversed currentBuffer.
  audioEngine.play(signal,'reverse');audioEngine.toggleReverse();const reversed=sources.at(-1)!.buffer!.getChannelData(0)[0];audioEngine.toggleReverse();const restored=sources.at(-1)!.buffer!.getChannelData(0)[0];
  result.N10={original:.5,reversed,afterOff:restored};assert.equal(restored,-.25);
  t=0;audioEngine.play(signal,'loop',{startSec:.25,endSec:.5,loop:true});t=.45;raf?.();const beforePause=audioEngine.getState().currentTime;audioEngine.pause();result.N11={beforePause,afterPause:audioEngine.getState().currentTime,loopEnd:.5};assert(audioEngine.getState().currentTime>.5);
  audioEngine.stop();audioEngine.toggleLoop();unsub();
  // E06/N05: actual resolver loaded once; same path content changes in fake bridge.
  let reads=0,byte=1;const mockRead=async()=>{reads++;return new Uint8Array([byte]).buffer;};
  Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{readFile:mockRead,stat:async()=>({exists:true,isFile:true,size:1,mtimeMs:byte})}}});
  const oldDecode=audioEngine.decodeAudioData;audioEngine.decodeAudioData=async(bytes)=>{const a=buf(1,1,44100);a.getChannelData(0)[0]=new Uint8Array(bytes)[0];return a;};
  const resolve=createSampleAudioResolver('/fixture',()=>true),item={name:'fixture.wav',diskPath:'01_ONE_SHOTS/fixture.wav',id:'fixture'} as SampleItem;
  const first=await resolve(item);byte=2;const second=await resolve(item);result.N05={reads,first:first.audioBuffer.getChannelData(0)[0],second:second.audioBuffer.getChannelData(0)[0],diskByte:byte};assert.equal(reads,1);assert.equal(second.audioBuffer.getChannelData(0)[0],1);audioEngine.decodeAudioData=oldDecode;clearBufferCache();
  // N13: raw waveform export encoder silently stamps 44.1k on 48k content.
  const b48=buf(1,4800,48000);b48.getChannelData(0)[10]=.5;const aif=await encodeOp1DrumPatch(b48,[{startSec:0,endSec:.1}],'fixture').arrayBuffer();const meta=readOp1PatchMeta(aif);
  result.N13={sourceRate:48000,sourceDuration:.1,headerRate:meta.sampleRate,headerDuration:meta.durationSec,conforms:meta.conforms};assert(meta.durationSec>.108);
  // N14: reader currently returns conforms even when actual SSND is truncated.
  const cropped=readOp1PatchMeta(aif.slice(0,aif.byteLength-20));result.N14={conforms:cropped.conforms,error:cropped.error};assert.equal(cropped.conforms,true);assert(cropped.error?.includes('SSND'));
  // N15: quick-kit path returns an apparently valid silent patch without readiness gate.
  const silent=buf(1,4410,44100);const kit=await buildOp1QuickKit([{label:'fixture silence',buffer:silent}],'AUDIT');const m=readOp1PatchMeta(await kit.aiff.arrayBuffer());
  result.N15={conforms:m.conforms,seconds:m.durationSec,pads:kit.slices.length,peak:kit.buffer.getChannelData(0).reduce((p,v)=>Math.max(p,Math.abs(v)),0)};assert.equal(m.conforms,true);assert.equal((result.N15 as {peak:number}).peak,0);
  // N16: region with end <= start should be rejected, not a phantom 1-frame sample.
  const invalid=renderRegionChannels([Float32Array.from([.5,.25])],44100,{startSec:1,endSec:0,points:[],fadeInMs:0,fadeOutMs:0});result.N16={frames:invalid[0].length,first:invalid[0][0]};assert.equal(invalid[0].length,1);
  console.log(JSON.stringify(result,null,2));
}
