import {describe,it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {encodeWav24} from '../../tools/wav-node.mts';
import {createVerifiedPackReader,saveVerifiedReviewPack} from './verifiedPackReview';
import {verifyAssistantReview,SEGMENT_FINGERPRINT_VERSION,fingerprintAssistantSegment} from './assistantKitReview';
import {decodeNativeWav} from './nativeWav';
import {OP1_DEFAULT_CATEGORIES,buildOp1Composite,encodeOp1AiffPatch} from './op1Composite';
import {packFromSlices,materializePack,requireReadyPack,validatePack} from './op1Pack';
import type {DesktopFS} from './desktopBridge';
import type {AssistantCandidate} from './assistantKitProposal';
const create=(c:number,l:number,r:number)=>{
  const channels=Array.from({length:c},()=>new Float32Array(l));
  return {numberOfChannels:c,length:l,sampleRate:r,duration:l/r,getChannelData:(ch:number)=>channels[ch]} as unknown as AudioBuffer;
};
async function fixture(){
  const pcm=new Float32Array(24*2400);
  for(let i=0;i<24;i++){pcm[i*2400+100]=.2+i*.01;pcm[i*2400+101]=-.15-i*.006;}
  const bytes=Uint8Array.from(encodeWav24([pcm],24000));
  const wav=decodeNativeWav(bytes,true)!;
  const sha=createHash('sha256').update(bytes).digest('hex');
  const candidates:AssistantCandidate[]=[];
  for(const [i,d] of OP1_DEFAULT_CATEGORIES.entries()){
    const segment=await fingerprintAssistantSegment(wav,i*2400,(i+1)*2400);
    candidates.push({source:'fixture.wav',sourceSha256:sha,...segment,sourceFrames:pcm.length,sampleRate:24000,startFrame:i*2400,endFrame:(i+1)*2400,
      family:d.suggestedType,structure:d.suggestedType==='loop'?'loop':'one-shot',evidence:'human',
      ...(d.suggestedType==='hihat'?{hat:d.label.includes('Open')?'open':'closed'} as const:{})});
  }
  const input={fingerprintVersion:SEGMENT_FINGERPRINT_VERSION,schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates};
  const result=await verifyAssistantReview(input,async()=>bytes.buffer as ArrayBuffer,create);
  const convention={rows:{kick:1,snare:4,chat:8,ohat:10,clap:6,tom:12},evidence:{},notes:[]};
  const pack=packFromSlices('AZ_REVIEW_FIXTURE',result.slices,convention,null);
  const store=new Map<string,Uint8Array>();let source=Uint8Array.from(bytes);
  const fs={
    readAudioBounded:vi.fn(async(_path:string,root:string)=>{expect(root).toBe('fixture');return source.buffer;}),
    mkdirp:vi.fn(async()=>true),
    stat:vi.fn(async(p:string)=>({exists:store.has(p)})),
    writeFileExclusive:vi.fn(async(p:string,b:Uint8Array)=>{if(store.has(p))return false;store.set(p,Uint8Array.from(b));return true;}),
    readFile:vi.fn(async(p:string)=>{const x=store.get(p);if(!x)throw Error('missing');return Uint8Array.from(x).buffer;}),
  } as unknown as DesktopFS;
  return {bytes,sha,result,pack,fs,store,replaceSource:(b:Uint8Array)=>{source=b;}};
}
describe('review pack preservation',()=>{
  it('saves exact 24 SHA references exclusively, reopens from same verified bytes, refuses repeat and changed source',async()=>{
    const f=await fixture();
    const saved=await saveVerifiedReviewPack(f.pack,f.result.slices,'fixture',f.fs,create);
    expect(saved.pack.reviewOnly).toBe(true);
    expect(saved.pack.pads).toHaveLength(24);
    expect(saved.pack.pads.every(p=>p.sourceSha256===f.sha)).toBe(true);
    expect(f.fs.readAudioBounded).toHaveBeenCalledTimes(1); // shared source, verify + render
    const originalPack=Uint8Array.from(f.store.get(saved.rel)!);
    const originalTable=Uint8Array.from(f.store.get(saved.convention)!);
    const parsed=JSON.parse(new TextDecoder().decode(originalPack));
    expect(parsed.reviewOnly).toBe(true);
    const forbidden=vi.fn(async()=>{throw Error('ordinary load forbidden');});
    const mat=await materializePack(parsed,forbidden,create,createVerifiedPackReader('fixture',f.fs,create));
    requireReadyPack(mat);expect(forbidden).not.toHaveBeenCalled();
    const heard=buildOp1Composite(f.result.slices,{useMono:true,loudnessMatch:true,createBuffer:create});
    const expected=encodeOp1AiffPatch(heard.exportBuffer,heard.calculatedSlices,saved.pack.name);
    expect(Buffer.from(await mat.aif.arrayBuffer()).equals(Buffer.from(await expected.arrayBuffer()))).toBe(true);
    await expect(saveVerifiedReviewPack(f.pack,f.result.slices,'fixture',f.fs,create)).rejects.toThrow(/déjà présent/);
    expect(f.store.get(saved.rel)).toEqual(originalPack);
    expect(f.store.get(saved.convention)).toEqual(originalTable);
    const altered=Uint8Array.from(f.bytes);altered[55]^=1;f.replaceSource(altered);
    const failed=await materializePack(parsed,forbidden,create,createVerifiedPackReader('fixture',f.fs,create));
    expect(failed.missing).toHaveLength(24);expect(()=>requireReadyPack(failed)).toThrow();
    expect(f.store.get(saved.rel)).toEqual(originalPack);
    const noVerifier=await materializePack(parsed,forbidden,create);
    expect(noVerifier.missing).toHaveLength(24);
    expect(forbidden).not.toHaveBeenCalled();
  },15000);
  it('hash mismatch, missing pad, PCM mismatch and partial file publication fail closed',async()=>{
    const f=await fixture();
    const altered=Uint8Array.from(f.bytes);altered[55]^=1;f.replaceSource(altered);
    await expect(saveVerifiedReviewPack(f.pack,f.result.slices,'fixture',f.fs,create)).rejects.toThrow(/SHA/);
    expect(f.store.size).toBe(0);
    f.replaceSource(f.bytes);
    const noSha={...f.pack,pads:f.pack.pads.map((p,i)=>i===0?{...p,sourceSha256:undefined}:p)};
    expect(validatePack({...noSha,reviewOnly:true})).toContain('SHA source requis au pad 1');
    await expect(saveVerifiedReviewPack(noSha,f.result.slices,'fixture',f.fs,create)).rejects.toThrow(/SHA/);
    expect(f.store.size).toBe(0);
    const one=f.result.slices[0].audioBuffer!;const channel=one.getChannelData(0);const old=channel[100];channel[100]=.9;
    await expect(saveVerifiedReviewPack(f.pack,f.result.slices,'fixture',f.fs,create)).rejects.toThrow(/PCM du pad différent/);
    channel[100]=old;
    vi.mocked(f.fs.writeFileExclusive!).mockImplementation(async(p,b)=>{if(p.endsWith('.pack.json'))return false;f.store.set(p,b instanceof Uint8Array?Uint8Array.from(b):new Uint8Array(b.slice(0)));return true;});
    await expect(saveVerifiedReviewPack(f.pack,f.result.slices,'fixture',f.fs,create)).rejects.toThrow(/Publication incomplète/);
    expect([...f.store.keys()]).toEqual(['03_HARDWARE/OP-1_DRUM_PATCHES/AZ_REVIEW_FIXTURE.convention-pads.json']);
  });
  it('real desktop IPC handlers save the review pair in a temporary library and refuse overwrite',async()=>{
    const f=await fixture(),root=await mkdtemp(path.join(tmpdir(),'resonance-review-save-'));
    try{
      await writeFile(path.join(root,'fixture.wav'),f.bytes);
      const handlers=new Map<string,(...items:unknown[])=>Promise<unknown>>();
      const electron={app:{setName(){},getPath(){return root;},whenReady(){return new Promise(()=>{});},on(){}},
        BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{},ipcMain:{handle:(k:string,v:(...items:unknown[])=>Promise<unknown>)=>handlers.set(k,v)}};
      const script=path.resolve('desktop/main.cjs'),rq=createRequire(script);
      vm.runInNewContext(await readFile(script,'utf8')+'\ncurrentRoot='+JSON.stringify(root)+';',
        {require:(name:string)=>name==='electron'?electron:rq(name),__dirname:path.dirname(script),process,Buffer,console,setTimeout,clearTimeout},{filename:script});
      const call=(name:string,...args:unknown[])=>handlers.get('fs:'+name)!(null,...args);
      const fs={readAudioBounded:(p:string,r:string)=>call('readAudioBounded',p,r),
        readFile:(p:string,r:string)=>call('readFile',p,r),stat:(p:string,r:string)=>call('stat',p,r),
        mkdirp:(p:string,r:string)=>call('mkdirp',p,r),writeFileExclusive:(p:string,b:Uint8Array,r:string)=>call('writeFileExclusive',p,b,r)} as unknown as DesktopFS;
      const saved=await saveVerifiedReviewPack(f.pack,f.result.slices,root,fs,create);
      const before=await readFile(path.join(root,saved.rel)),table=await readFile(path.join(root,saved.convention));
      expect(JSON.parse(before.toString()).reviewOnly).toBe(true);
      await expect(saveVerifiedReviewPack(f.pack,f.result.slices,root,fs,create)).rejects.toThrow(/déjà présent/);
      expect(await readFile(path.join(root,saved.rel))).toEqual(before);
      expect(await readFile(path.join(root,saved.convention))).toEqual(table);
      expect(await readFile(path.join(root,'fixture.wav'))).toEqual(Buffer.from(f.bytes));
    }finally{await rm(root,{recursive:true,force:true});}
  },15000);
});
