/** Observations on 5f1e39c, synthetic fixtures only. Not a green regression suite. */
import assert from 'node:assert/strict';
import { folderMatcher } from '../src/services/libraryFolders';
import { defaultSynthPatchJson, encodeOp1SynthPatch, readOp1SynthPatchInfo, decodeSynthPatchAudio, OP1_SYNTH_FRAMES, fitSynthFrames } from '../src/services/op1SynthPatch';
const results: Record<string, unknown> = {};
const moved={folderId:'f-os-drums-kicks',folderPath:'/01_ONE_SHOTS/01_DRUMS/06_PERCS'};
const folders=['f-os-drums-kicks','f-os-drums-percs'].filter(id=>folderMatcher(id)(moved));
assert.equal(folders.length,2); results.N68={folders,expected:['f-os-drums-percs']};
const l=new Float32Array(OP1_SYNTH_FRAMES),r=new Float32Array(OP1_SYNTH_FRAMES); l[0]=0.5; r[0]=-0.25;
const meta=defaultSynthPatchJson('fixture',440);
const bytes=new Uint8Array(await(await encodeOp1SynthPatch(l,r,meta)).arrayBuffer());
const chunks=new Map<string,number>(); const dv=new DataView(bytes.buffer);
for(let p=12;p+8<=bytes.length;){const k=new TextDecoder().decode(bytes.subarray(p,p+4));chunks.set(k,p);const n=dv.getUint32(p+4,false);p+=8+n+n%2;}
const ssnd=chunks.get('SSND')!,comm=chunks.get('COMM')!;
const short=bytes.slice(0,ssnd+16+4);
const dec=decodeSynthPatchAudio(short)!;
assert.equal(dec.frames,OP1_SYNTH_FRAMES);assert.equal(dec.left[1],0);assert.ok(readOp1SynthPatchInfo(short));
results.N69={actualBytes:short.length,expectedBytes:bytes.length,declaredFrames:dec.frames,availableFrames:1,decodedTail:dec.left[1]};
const unsupported=bytes.slice();unsupported.set(new TextEncoder().encode('fl32'),comm+8+18);
assert.equal(readOp1SynthPatchInfo(unsupported)?.compression,'fl32');assert.ok(decodeSynthPatchAudio(unsupported));
results.N70={compression:'fl32',decoderAccepted:true};
const invalidMeta={...meta,base_freq:-440,adsr:[],knobs:[-1],synth_version:99,type:'sampler' as const};
const invalid=new Uint8Array(await(await encodeOp1SynthPatch(l,r,invalidMeta)).arrayBuffer());
const info=readOp1SynthPatchInfo(invalid)!;assert.equal(info.meta.base_freq,-440);
results.N71={accepted:info.meta};
const offsetSample=bytes.slice();new DataView(offsetSample.buffer).setUint32(ssnd+8,4,false);
const offsetDecoded=decodeSynthPatchAudio(offsetSample)!;assert.ok(Math.abs(offsetDecoded.left[0]-0.5)<.001);
results.N72={declaredOffset:4,decodedFirst:offsetDecoded.left[0],expectedFirst:0};
// Non-music high-frequency test signal; no third-party content.
const rate=96000,a=Float32Array.from({length:rate},(_,n)=>Math.sin(2*Math.PI*30000*n/rate));
const fit=fitSynthFrames({sampleRate:rate,length:a.length,numberOfChannels:1,getChannelData:()=>a});
let energy=0;for(let i=0;i<44100;i++)energy+=fit.left[i]**2;
const rms=Math.sqrt(energy/44100);assert.ok(rms>.1);
results.N73={sourceHz:30000,sourceRate:rate,targetRate:44100,firstSecondRms:rms};
console.log(JSON.stringify({base:'5f1e39c20283d1be1efba538e9c950d24809c2ef',results},null,2));
