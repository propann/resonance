import {it,expect} from 'vitest';
import {createHash} from 'node:crypto';
import {encodeWav24} from '../../tools/wav-node.mts';
import {planOneShots,validatedFrameRegions} from './oneShotPlan';
import {proposeAssistantKit,type AssistantCandidate} from './assistantKitProposal';
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
it('connects actual non-destructive transient regions to a review-only OG kit plan, rejects mono cancellation',()=>{
  const rate=24000,n=rate*1.5;
  const left=new Float32Array(n);
  for(const [k,onset] of [0.13,0.52,0.9].entries()){
    for(let i=0;i<rate*.06;i++)left[Math.round(onset*rate)+i]=.7*Math.sin(i*2*Math.PI*(100+k*400)/rate);
  }
  const right=Float32Array.from(left,x=>x);
  const buffer={sampleRate:rate,length:n,duration:n/rate,numberOfChannels:2,getChannelData:(ch:number)=>ch?right:left};
  const sourceBytes=encodeWav24([left,right],rate);
  const origin=sha(sourceBytes);
  const regions=validatedFrameRegions(buffer,planOneShots(buffer).regions);
  expect(regions).toHaveLength(3);
  // Human labels supplied by the synthetic fixture, not inferred from names.
  const families=['kick','snare','clap'] as const;
  const candidates:AssistantCandidate[]=regions.map((r,i)=>{
    const mono=left.slice(r.start,r.end);
    const mean=mono.reduce((a,b)=>a+b,0)/mono.length;
    return {source:'measurement.wav',sourceSha256:origin,pcmSha256:sha(new Uint8Array(mono.buffer)),
      sourceFrames:n,sampleRate:rate,startFrame:r.start,endFrame:r.end,monoAcPeak:mono.reduce((p,x)=>Math.max(p,Math.abs(x-mean)),0),
      family:families[i],structure:'one-shot',evidence:'human'};
  });
  const anti={...buffer,getChannelData:(ch:number)=>ch?Float32Array.from(left,x=>-x):left};
  const antiRegions=validatedFrameRegions(anti,planOneShots(anti).regions);
  expect(antiRegions).toHaveLength(3); // valid stereo slice, not valid OG mono
  const p=proposeAssistantKit({schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates:[
    ...candidates,{...candidates[0],source:'anti.wav',sourceSha256:sha(encodeWav24([left,anti.getChannelData(1)],rate)),
      pcmSha256:sha(new Uint8Array(4)),monoAcPeak:0},
  ]});
  expect(p.placed).toBe(3);expect(p.pads.filter(p=>p.candidate).map(p=>p.pad)).toEqual([1,4,6]);
  expect(p.rejected).toHaveLength(1);
  expect(p.mode).toBe('review-only');
  expect(sha(encodeWav24([left,right],rate))).toBe(origin);
});
