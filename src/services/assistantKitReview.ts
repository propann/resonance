/** Bridge from proposal index to an in-memory OG review. Native WAV only.
 * All source hashes and segment fingerprints are recomputed from one bounded
 * byte read. A proposal may be partial and is never a certified kit. */
import {proposeAssistantKit,type AssistantKitProposal} from './assistantKitProposal';
import {decodeNativeWav,type DecodedWav} from './nativeWav';
import {assertSourceSha} from './embeddingNeighbors';
import {OP1_DEFAULT_CATEGORIES,OP1_KEY_COLORS,type Op1DrumSlice,type CreateBuffer} from './op1Composite';
import {OP1_VOLUME_UNITY} from './hardware/op1og';
import type {SampleItem} from '../types/sample';

export const SEGMENT_FINGERPRINT_VERSION='mono-native-f32le-rate-v1';
export const MAX_ASSISTANT_MANIFEST=4*1024*1024;
const MAX_SOURCE_BYTES=16*1024*1024;
const MAX_AGGREGATE_BYTES=64*1024*1024;
const MAX_DECODED_BYTES=96*1024*1024;
const hash=async(bytes:ArrayBuffer)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');

/** Versioned fingerprint: 2 uint32 LE (native rate, frames), then mono
 * float32 LE samples (mean over channels; negative zero normalized to +0).
 * Native rate is part of the identity. No gain, stretch or trim. Not a
 * near-duplicate detector. The OG mono AC value is measured on same samples. */
export async function fingerprintAssistantSegment(wav:DecodedWav,start:number,end:number){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end<=start||!wav.channels.length||end>wav.channels[0].length||
    wav.channels.some(c=>c.length!==wav.channels[0].length)||!Number.isInteger(wav.sampleRate)||wav.sampleRate<8000||wav.sampleRate>192000||
    end-start>Math.ceil(2.5*wav.sampleRate))throw new Error('Bornes PCM natives invalides.');
  const frames=end-start,raw=new ArrayBuffer(8+frames*4),view=new DataView(raw);
  view.setUint32(0,wav.sampleRate,true);view.setUint32(4,frames,true);
  let sum=0,min=Infinity,max=-Infinity;
  for(let i=0;i<frames;i++){
    let sample=0;
    for(const c of wav.channels){const v=c[start+i];if(!Number.isFinite(v))throw new Error('PCM non fini.');sample+=v;}
    const mono=Math.fround(sample/wav.channels.length)||0;
    if(!Number.isFinite(mono))throw new Error('PCM mono non fini.');
    view.setFloat32(8+i*4,mono,true);sum+=mono;min=Math.min(min,mono);max=Math.max(max,mono);
  }
  const mean=sum/frames;
  return {pcmSha256:await hash(raw),monoAcPeak:Math.max(Math.abs(min-mean),Math.abs(max-mean))};
}
export function parseAssistantReviewRequest(input:unknown):AssistantKitProposal {
  if(!input || typeof input!=='object' || !('fingerprintVersion' in input) || input.fingerprintVersion!==SEGMENT_FINGERPRINT_VERSION)
    throw new Error('Version de l’empreinte PCM non reconnue. Réindexer pour l’aperçu natif.');
  return proposeAssistantKit(input);
}
export function emptyReviewPad(i:number):Op1DrumSlice{
  const c=OP1_DEFAULT_CATEGORIES[i];
  return {id:'pad-'+(i+1),name:c.label,type:c.suggestedType,startSec:0,endSec:0,pitch:0,volume:OP1_VOLUME_UNITY,reverse:false,playmode:0,color:OP1_KEY_COLORS[i]};
}
export async function verifyAssistantReview(input:unknown,read:(source:string)=>Promise<ArrayBuffer>,create:CreateBuffer,assertCurrent:()=>void=()=>{}){
  const proposal=parseAssistantReviewRequest(input);
  if(!proposal.placed)throw new Error('Aucun candidat exploitable dans cette proposition.');
  const cache=new Map<string,{wav:DecodedWav;buffer:AudioBuffer}>();
  let total=0,decoded=0;
  const slices=OP1_DEFAULT_CATEGORIES.map((_,i)=>emptyReviewPad(i));
  for(const p of proposal.pads){
    const c=p.candidate;if(!c)continue;
    assertCurrent();
    let entry=cache.get(c.source);
    if(!entry){
      const bytes=await read(c.source);
      assertCurrent();
      total+=bytes.byteLength;
      if(bytes.byteLength>MAX_SOURCE_BYTES||total>MAX_AGGREGATE_BYTES)throw new Error('Budget lecture aperçu dépassé.');
      await assertSourceSha(bytes,c.sourceSha256);
      const wav=decodeNativeWav(new Uint8Array(bytes),true);
      if(!wav||wav.sampleRate!==c.sampleRate||wav.channels[0].length!==c.sourceFrames)throw new Error('WAV natif, fréquence ou trames divergentes : '+c.source);
      decoded+=wav.channels.length*wav.channels[0].length*4;
      if(decoded>MAX_DECODED_BYTES)throw new Error('Budget mémoire aperçu dépassé.');
      const buffer=create(wav.channels.length,wav.channels[0].length,wav.sampleRate);
      for(let i=0;i<wav.channels.length;i++)buffer.getChannelData(i).set(wav.channels[i]);
      entry={wav,buffer};cache.set(c.source,entry);
    }
    const {pcmSha256,monoAcPeak}=await fingerprintAssistantSegment(entry.wav,c.startFrame,c.endFrame);
    if(pcmSha256!==c.pcmSha256 || monoAcPeak<1/32768 || Math.abs(monoAcPeak-c.monoAcPeak)>1e-6)throw new Error('Tranche PCM différente ou silencieuse : '+c.source);
    const sampleItem={id:c.source,name:c.source.split('/').pop()!,originalFileName:c.source.split('/').pop()!,diskPath:c.source,sourceSha256:c.sourceSha256,
      audioBuffer:entry.buffer,duration:entry.buffer.duration,sampleRate:entry.buffer.sampleRate,channels:entry.buffer.numberOfChannels,
      type:c.family,category:c.structure,loudnessGainDb:0} as SampleItem;
    slices[p.pad-1]={...slices[p.pad-1],name:sampleItem.name,type:c.family,sampleItem,audioBuffer:entry.buffer,
      sourceStartSec:c.startFrame/c.sampleRate,sourceEndSec:c.endFrame/c.sampleRate};
  }
  assertCurrent();
  return {proposal,slices};
}
