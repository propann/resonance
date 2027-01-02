import {describe,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,truncate} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {encodeWav24} from '../../tools/wav-node.mts';
import {decodeNativeWav} from './nativeWav';
import {fingerprintAssistantSegment,SEGMENT_FINGERPRINT_VERSION,verifyAssistantReview} from './assistantKitReview';
import type {AssistantCandidate} from './assistantKitProposal';
const require=createRequire(import.meta.url);
const {readBoundedAudio}=require('../../desktop/readAudioBounded.cjs');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const create=(c:number,l:number,r:number)=>{
  const channels=Array.from({length:c},()=>new Float32Array(l));
  return {numberOfChannels:c,length:l,sampleRate:r,duration:l/r,getChannelData:(ch:number)=>channels[ch]} as unknown as AudioBuffer;
};
async function fixture(){
  const pcm=new Float32Array(4800);
  pcm[10]=.3;pcm[11]=-.2;pcm[2500]=.4;pcm[2501]=-.1;
  const bytes=Uint8Array.from(encodeWav24([pcm],24000));
  const wav=decodeNativeWav(bytes,true)!;
  const candidates:AssistantCandidate[]=[];
  for(const [i,[start,end]] of [[0,2400],[2400,4800]].entries()){
    const segment=await fingerprintAssistantSegment(wav,start,end);
    candidates.push({source:'drum.wav',sourceSha256:sha(bytes),...segment,sourceFrames:4800,sampleRate:24000,startFrame:start,endFrame:end,family:i===0?'kick':'snare',structure:'one-shot',evidence:'human'});
  }
  return {bytes,candidates,manifest:{fingerprintVersion:SEGMENT_FINGERPRINT_VERSION,schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates}};
}
describe('assistant kit verified native review',()=>{
  it('only reads one source, preserves native frames and exact segment bounds, never loads stale hashes',async()=>{
    const {bytes,manifest}=await fixture();
    const read=vi.fn(async()=>bytes.buffer as ArrayBuffer);
    const result=await verifyAssistantReview(manifest,read,create);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.proposal.placed).toBe(2);
    expect(result.slices[0].audioBuffer?.sampleRate).toBe(24000);
    expect(result.slices[0].sourceEndSec).toBe(.1);
    expect(result.slices[2].sourceStartSec).toBe(.1);
    expect(result.slices[0].audioBuffer).toBe(result.slices[2].audioBuffer);
    const tampered=Uint8Array.from(bytes);tampered[50]^=1;
    await expect(verifyAssistantReview(manifest,async()=>tampered.buffer,create)).rejects.toThrow(/SHA/);
    const wrong={...manifest,candidates:manifest.candidates.slice(0,1).map(c=>({...c,pcmSha256:'f'.repeat(64)}))};
    await expect(verifyAssistantReview(wrong,read,create)).rejects.toThrow(/Tranche PCM/);
    await expect(verifyAssistantReview({...manifest,fingerprintVersion:'unknown'},read,create)).rejects.toThrow(/Version/);
  });
  it('strict native decoder and versioned fingerprints reject malformed or antiphase sound',async()=>{
    const {bytes}=await fixture();
    const invalid=Uint8Array.from(bytes);new DataView(invalid.buffer).setUint32(28,999,true);
    expect(decodeNativeWav(invalid,true)).toBeNull();
    const pcm=Float32Array.from([0,.5,-.5,0]);
    const anti=decodeNativeWav(encodeWav24([pcm,Float32Array.from(pcm,x=>-x)],24000),true)!;
    const a=await fingerprintAssistantSegment(anti,0,4);
    expect(a.monoAcPeak).toBeLessThan(1/32768);
    const same=decodeNativeWav(encodeWav24([pcm],24000),true)!;
    const otherRate=decodeNativeWav(encodeWav24([pcm],44100),true)!;
    expect((await fingerprintAssistantSegment(same,0,4)).pcmSha256).not.toEqual((await fingerprintAssistantSegment(otherRate,0,4)).pcmSha256);
  });
  it('bounded desktop reader refuses path escape, link, oversized and changed-root conditions',async()=>{
    const temp=await mkdtemp(path.join(tmpdir(),'resonance-review-bound-'));
    const root=path.join(temp,'root');await mkdir(root);
    try {
      const {bytes}=await fixture();await writeFile(path.join(root,'drum.wav'),bytes);
      await writeFile(path.join(temp,'outside.wav'),bytes);
      expect(Buffer.from(await readBoundedAudio(root,'drum.wav'))).toEqual(Buffer.from(bytes));
      await expect(readBoundedAudio(root,'../outside.wav')).rejects.toThrow();
      if(process.platform!=='win32'){
        await symlink(path.join(temp,'outside.wav'),path.join(root,'linked.wav'));
        await expect(readBoundedAudio(root,'linked.wav')).rejects.toThrow(/Lien/);
      }
      const large=path.join(root,'large.wav');await writeFile(large,bytes);await truncate(large,16*1024*1024+1);
      await expect(readBoundedAudio(root,'large.wav')).rejects.toThrow(/16 Mio/);
      let checks=0;
      await expect(readBoundedAudio(root,'drum.wav',()=>{if(++checks>=3)throw new Error('Dossier changé');})).rejects.toThrow(/changé/);
      type Handler=(event:unknown,...args:unknown[])=>Promise<unknown>;
      const handlers=new Map<string,Handler>();
      const electron={app:{setName(){},getPath(){return temp;},whenReady(){return new Promise(()=>{});},on(){}},
        BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{},ipcMain:{handle:(k:string,v:Handler)=>handlers.set(k,v)}};
      const script=path.resolve('desktop/main.cjs'),rq=createRequire(script);
      vm.runInNewContext(await readFile(script,'utf8')+'\ncurrentRoot='+JSON.stringify(root)+';',
        {require:(name:string)=>name==='electron'?electron:rq(name),__dirname:path.dirname(script),process,Buffer,console,setTimeout,clearTimeout},{filename:script});
      const read=handlers.get('fs:readAudioBounded')!;
      await expect(read(null,'drum.wav',undefined)).rejects.toThrow(/attendue/);
      await expect(read(null,'drum.wav',temp)).rejects.toThrow(/changé/);
      expect(Buffer.from(await read(null,'drum.wav',root) as ArrayBuffer)).toEqual(Buffer.from(bytes));
      expect(await readFile(path.join(root,'drum.wav'))).toEqual(Buffer.from(bytes));
    }finally{await rm(temp,{recursive:true,force:true});}
  });
});

describe('explicit assistant replacements',()=>{
  it('re-reads chosen alternative and preserves settings, rejects tampering, duplicate PCM and changed edit',async()=>{
    const {replaceAssistantPad,assistantPadOptions}=await import('./assistantKitReview');
    const {bytes,candidates,manifest}=await fixture();
    const sources=new Map<string,Uint8Array>([['drum.wav',bytes]]);
    const kicks:AssistantCandidate[]=[];
    for(let i=0;i<5;i++){
      const data=new Float32Array(2400);data[20]=.4+i*.04;data[21]=-.1-i*.02;
      const b=Uint8Array.from(encodeWav24([data],24000)),source='kick-'+i+'.wav';
      sources.set(source,b);
      kicks.push({source,sourceSha256:sha(b),...await fingerprintAssistantSegment(decodeNativeWav(b,true)!,0,2400),
        sourceFrames:2400,sampleRate:24000,startFrame:0,endFrame:2400,family:'kick',structure:'one-shot',evidence:'human'});
    }
    const read=vi.fn(async(p:string)=>sources.get(p)!.buffer as ArrayBuffer);
    const {proposal,slices}=await verifyAssistantReview({...manifest,candidates:[...kicks,candidates[1]]},read,create);
    expect(proposal.placed).toBe(3); // deux kicks et une caisse claire
    const alternative=assistantPadOptions(proposal,0)[1];
    const current=slices.map((s,i)=>i===0?{...s,pitch:7,volume:1234,reverse:true,playmode:1 as const}:s);
    read.mockClear();
    const next=await replaceAssistantPad(proposal,current,0,1,read,create);
    expect(read).toHaveBeenCalledTimes(1);expect(read).toHaveBeenCalledWith(alternative.source);
    expect(next[0]).toMatchObject({pitch:7,volume:1234,reverse:true,playmode:1,sampleItem:{diskPath:alternative.source,sourceSha256:alternative.sourceSha256}});
    expect(next[1]).toBe(current[1]);expect(current[0].sampleItem?.diskPath).not.toBe(alternative.source);
    // The same alternative is also on the second kick's original option list.
    await expect(replaceAssistantPad(proposal,next,1,1,read,create)).rejects.toThrow(/dupliquerait/);
    const wrong=Uint8Array.from(sources.get(alternative.source)!);wrong[50]^=1;
    await expect(replaceAssistantPad(proposal,current,0,1,async()=>wrong.buffer,create)).rejects.toThrow(/SHA/);
    let count=0;
    await expect(replaceAssistantPad(proposal,current,0,1,read,create,()=>{if(++count>1)throw new Error('Dossier changé');})).rejects.toThrow(/changé/);
    // The original is offered again after the deliberate replacement.
    const back=await replaceAssistantPad(proposal,next,0,0,read,create);
    expect(back[0].sampleItem?.diskPath).toBe(current[0].sampleItem?.diskPath);
    expect(back[0].pitch).toBe(7);
  });
  it('validates actual edited budget instead of the original plan',async()=>{
    const {replaceAssistantPad}=await import('./assistantKitReview');
    const {bytes,candidates,manifest}=await fixture();
    const pcm=new Float32Array(48000);pcm[100]=.8;pcm[101]=-.6;
    const b=Uint8Array.from(encodeWav24([pcm],24000));
    const alt={...candidates[0],source:'long.wav',sourceSha256:sha(b),...await fingerprintAssistantSegment(decodeNativeWav(b,true)!,0,pcm.length),
      sourceFrames:pcm.length,endFrame:pcm.length};
    // Supply two short kicks, then one unused long kick.
    const short=await Promise.all([0,1].map(async i=>{
      const x=new Float32Array(2400);x[20]=.2+i*.02;x[21]=-.3;
      const a=Uint8Array.from(encodeWav24([x],24000));
      return {...candidates[0],source:'short'+i+'.wav',sourceSha256:sha(a),...await fingerprintAssistantSegment(decodeNativeWav(a,true)!,0,2400),sourceFrames:2400,endFrame:2400};
    }));
    const {parseAssistantReviewRequest,emptyReviewPad}=await import('./assistantKitReview');
    const plan=parseAssistantReviewRequest({...manifest,candidates:[...short,alt]});
    const slices=Array.from({length:24},(_,i)=>emptyReviewPad(i));
    // User-edited in-memory layout: distinct 2 s slices on 6 other pads.
    for(let i=4;i<10;i++){
      const buffer=create(1,48000,24000);buffer.getChannelData(0)[i]=.2;buffer.getChannelData(0)[i+1]=-.2-i*.01;
      slices[i]={...slices[i],audioBuffer:buffer,sourceStartSec:0,sourceEndSec:2,
        sampleItem:{diskPath:'edited'+i+'.wav',sourceSha256:'a'.repeat(64),audioBuffer:buffer} as typeof slices[number]['sampleItem']};
    }
    expect(plan.pads[0].alternatives[0].source).toBe('long.wav');
    await expect(replaceAssistantPad(plan,slices,0,1,async()=>b.buffer,create)).rejects.toThrow(/Budget 12 s/);
    expect(slices[0].audioBuffer).toBeUndefined();
    void bytes;
  });
});
