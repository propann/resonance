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
    expect(result.slices[3].sourceStartSec).toBe(.1);
    expect(result.slices[0].audioBuffer).toBe(result.slices[3].audioBuffer);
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
