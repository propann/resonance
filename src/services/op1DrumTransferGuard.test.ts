import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, stat, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { encodeOp1DrumPatch, encodeOp1SamplerPatch, writeOp1Aiff, readOp1PatchMeta } from './hardware/op1og';
const require = createRequire(import.meta.url);
const {validateOriginalDrum,validateDrumConvention,publishNewDrumPair}=require('../../desktop/op1OriginalGuard.cjs');
const name='AZ_GUARD_KIT.aif';
const jsonName='AZ_GUARD_KIT.convention-pads.json';
const conventionJson=JSON.stringify({kits:[{file:name,rows:{kick:1,snare:4,chat:8,ohat:10,clap:6,tom:0}}]});
async function fixture(silent=false) {
  const pcm=new Float32Array(24*80);
  if(!silent)for(let i=0;i<24;i++) {pcm[i*80+7]=0.3;pcm[i*80+8]=-0.2;}
  const buf={numberOfChannels:1,length:pcm.length,sampleRate:44100,getChannelData:()=>pcm} as unknown as AudioBuffer;
  const slices=Array.from({length:24},(_,i)=>({startSec:i*80/44100,endSec:(i+1)*80/44100}));
  const aif=await encodeOp1DrumPatch(buf,slices,'AZ_GUARD_KIT').arrayBuffer();
  return {aif,target:'op-1-original',fileName:name,conventionName:jsonName,conventionJson};
}
describe('OG drum IPC validation independent of renderer',()=>{
  it('accepts the real encoder, rejects missing target, truncation, non-OG channels and silent PCM',async()=>{
    const p=await fixture();
    expect(validateOriginalDrum(p)).toEqual(Buffer.from(p.aif));
    expect(()=>validateOriginalDrum({...p,target:'field'})).toThrow(/original/);
    expect(()=>validateOriginalDrum({...p,aif:p.aif.slice(0,-2)})).toThrow();
    const wrong=p.aif.slice(0);new DataView(wrong).setUint16(20,2,false);
    expect(()=>validateOriginalDrum({...p,aif:wrong})).toThrow();
    expect(()=>validateOriginalDrum({...p,aif:(()=>{const b=p.aif.slice(0);new Uint8Array(b).set(new TextEncoder().encode('AIFC'),8);return b;})()})).toThrow(/AIFF/);
    const silence=await fixture(true);
    expect(()=>validateOriginalDrum(silence)).toThrow(/signal/);
    const meta=readOp1PatchMeta(p.aif).json!;
    const bad=await writeOp1Aiff(new Float32Array(24*80),{...meta,end:Array(24).fill(2147483647)}).arrayBuffer();
    expect(()=>validateOriginalDrum({...p,aif:bad})).toThrow(/end/);
  });
  it('rejects conventions not bound to the named kit; zero role remains explicitly unknown',()=>{
    expect(validateDrumConvention({conventionJson},name)).toEqual(Buffer.from(conventionJson));
    expect(()=>validateDrumConvention({conventionJson},'wrong.aif')).toThrow();
    expect(()=>validateDrumConvention({conventionJson:'{}'},name)).toThrow();
  });
  it('publishes both byte-exact files, refuses existing data and ambiguous roots',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'resonance-drum-guard-'));
    try{
      const fake=path.join(root,'fake-op1'),other=path.join(root,'other-op1');
      for(const volume of [fake,other]){
        await mkdir(path.join(volume,'drum','user'),{recursive:true});
        await mkdir(path.join(volume,'synth'),{recursive:true});
      }
      type Handler = (event: unknown, payload: unknown) => Promise<{ok:boolean;error?:string}>;
      const handlers=new Map<string,Handler>();
      let response=1, confirmations=0, changeDuringDialog=false, lowSpace=false, midSpace=false;
      const electron={app:{setName(){},getPath(){return root;},whenReady(){return new Promise(()=>{});},on(){}},BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{showMessageBox:async()=>{confirmations++;if(changeDuringDialog) env.module.exports.setFixture(other,[other]);return {response};}},ipcMain:{handle:(k:string,v:Handler)=>handlers.set(k,v)}};
      const file=path.resolve('desktop/main.cjs'),rq=createRequire(file);
      const env={require:(n:string)=>n==='electron'?electron:n==='node:fs/promises'?{...rq(n),statfs:async ()=>({bsize:4096,blocks:131072,bavail:lowSpace?1024:midSpace?25600:65536})}:rq(n),__dirname:path.dirname(file),process,Buffer,console,setTimeout,clearTimeout,module:{exports:{setFixture:(_device:string,_items:string[])=>{}}}};
      vm.runInNewContext(await readFile(file,'utf8')+'\nmodule.exports.setFixture=(device,items)=>{op1Root=device;op1CandidateRoots=()=>items;};',env,{filename:file});
      const p=await fixture();
      const send=()=>handlers.get('op1:sendPack')!(null,{...p,expectedRoot:fake});
      env.module.exports.setFixture(fake,[fake,other]);
      expect((await send()).ok).toBe(false);expect(confirmations).toBe(0);
      env.module.exports.setFixture(fake,[fake]);
      lowSpace=true;const denied=await send();expect(denied.error).toContain('Réserve');expect(confirmations).toBe(0);expect(await readdir(path.join(fake,'drum','user'))).toEqual([]);lowSpace=false;
      const configure=(seconds:number)=>handlers.get('op1:setReserve')!(null,seconds);
      expect((await configure(360)).ok).toBe(true);
      midSpace=true;expect((await send()).error).toContain('122 Mio');expect(confirmations).toBe(0);
      expect((await configure(0)).ok).toBe(false);
      expect((await send()).error).toContain('122 Mio');
      expect((await configure(180)).ok).toBe(true);midSpace=false;
      response=0;expect((await send()).ok).toBe(false);expect(await readdir(path.join(fake,'drum','user'))).toEqual([]);
      response=1;changeDuringDialog=true;expect((await send()).ok).toBe(false);expect(await readdir(path.join(other,'drum','user'))).toEqual([]);
      changeDuringDialog=false;env.module.exports.setFixture(fake,[fake]);
      expect((await send()).ok).toBe(true);
      const aif=path.join(fake,'drum','user',name),json=path.join(fake,'conventions',jsonName);
      expect(await readFile(aif)).toEqual(Buffer.from(p.aif));expect(await readFile(json,'utf8')).toBe(conventionJson);
      await writeFile(aif,'fixture prior aif');
      await writeFile(json,'fixture prior convention');
      expect((await send()).ok).toBe(false);
      expect(await readFile(aif,'utf8')).toBe('fixture prior aif');
      expect(await readFile(json,'utf8')).toBe('fixture prior convention');
      expect(await readdir(path.dirname(aif))).toEqual([name]);
    }finally{await rm(root,{recursive:true,force:true});}
  });
  it('detects only a unique live volume and protects synth IPC like drum IPC',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'resonance-synth-volume-'));
    try {
      const first=path.join(root,'first'), second=path.join(root,'second');
      for(const volume of [first,second]){
        await mkdir(path.join(volume,'drum','user'),{recursive:true});
        await mkdir(path.join(volume,'synth'),{recursive:true});
      }
      type Handler=(event:unknown,payload?:unknown)=>Promise<{ok?:boolean;root?:string|null;error?:string;ambiguous?:boolean}>;
      const handlers=new Map<string,Handler>();
      let response=0, confirmations=0, change=false, low=false, replace=false;
      const spawned:string[][]=[];
      const electron={app:{setName(){},getPath(){return root;},whenReady(){return new Promise(()=>{});},on(){}},BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{showMessageBox:async()=>{confirmations++;if(change) env.module.exports.setFixture([second]);if(replace){await rename(first,first+'-old');await mkdir(path.join(first,'drum','user'),{recursive:true});await mkdir(path.join(first,'synth'),{recursive:true});}return {response};}},ipcMain:{handle:(k:string,v:Handler)=>handlers.set(k,v)}};
      const file=path.resolve('desktop/main.cjs'),rq=createRequire(file);
      const env={require:(n:string)=>n==='electron'?electron:n==='child_process'?{spawn:(_exe:string,args:string[])=>{spawned.push(args);return {stdout:{on(){}},stderr:{on(){}},on(){}};}}:n==='node:fs/promises'?{...rq(n),statfs:async()=>({bsize:4096,blocks:131072,bavail:low?1024:65536})}:rq(n),__dirname:path.dirname(file),process,Buffer,console,setTimeout,clearTimeout,module:{exports:{setFixture:(_items:string[])=>{}}}};
      vm.runInNewContext(await readFile(file,'utf8')+'\nmodule.exports.setFixture=(items)=>{op1CandidateRoots=()=>items;currentRoot='+JSON.stringify(root)+';};',env,{filename:file});
      const scan=()=>handlers.get('op1:detect')!(null);
      const audio=new Float32Array(400);audio[10]=0.3;audio[11]=-0.2;
      const buf={numberOfChannels:1,length:audio.length,sampleRate:44100,getChannelData:()=>audio} as unknown as AudioBuffer;
      const aif=await encodeOp1SamplerPatch(buf,{name:'Fixture',rootMidiNote:60}).arrayBuffer();
      const p={target:'op-1-original',fileName:'AZ_SAFE.aif',aif};
      const send=(extra:object={})=>handlers.get('op1:sendSynthPatch')!(null,{...p,expectedRoot:first,...extra});
      env.module.exports.setFixture([first,second]);
      expect.soft(await scan()).toMatchObject({root:null,ambiguous:true});
      expect.soft((await send()).ok).toBe(false);
      expect.soft(confirmations).toBe(0);
      env.module.exports.setFixture([first]);expect((await scan()).root).toBe(first);
      expect.soft((await send({expectedRoot:undefined})).ok).toBe(false);
      expect.soft((await send({expectedRoot:second})).ok).toBe(false);
      expect.soft((await send({fileName:'../escape.aif'})).ok).toBe(false);
      expect.soft((await send({fileName:'CON.aif'})).ok).toBe(false);
      expect.soft((await send()).ok).toBe(false); // default cancel
      response=1;change=true;
      expect.soft((await send()).ok).toBe(false);
      change=false;env.module.exports.setFixture([first]);await scan();
      replace=true;expect.soft((await send()).ok).toBe(false);replace=false;
      expect.soft(await readdir(path.join(first+'-old','synth'))).toEqual([]);
      await scan();
      low=true;expect.soft((await send()).ok).toBe(false);low=false;
      expect.soft(await readdir(path.join(first,'synth'))).toEqual([]);
      expect.soft(await readdir(path.join(second,'synth'))).toEqual([]);
      await mkdir(path.join(first,'drum','user','fake.aif'));
      expect(await scan()).toMatchObject({root:first,packs:[]});
      const storage=()=>handlers.get('op1:storage')!(null);
      expect(await storage()).toMatchObject({root:first,inventory:{source:'usb-visible',status:'complete',families:{sampler:{count:0}}}});
      expect.soft((await send()).ok).toBe(true);
      expect(await storage()).toMatchObject({root:first,inventory:{families:{sampler:{count:1}}}});
      const dest=path.join(first,'synth','AZ_SAFE.aif');
      expect(await readFile(dest)).toEqual(Buffer.from(aif));
      expect((await send()).ok).toBe(false);
      expect(await readFile(dest)).toEqual(Buffer.from(aif));
      const run=handlers.get('tools:run')!;
      expect.soft(await run(null,'remplacer')).toMatchObject({ok:false});
      expect.soft(spawned).toEqual([]);
      expect.soft(await run(null,'analyse')).toMatchObject({ok:true});
      expect.soft(spawned).toHaveLength(1);
      expect.soft(spawned[0]).not.toContain('--write-conventions');
      expect.soft(spawned[0]).not.toContain('--purge-machine');
      expect.soft(spawned[0]).not.toContain('--out');
      expect.soft(spawned[0]?.at(-1)).toBe(first);
      env.module.exports.setFixture([]);
      expect.soft((await scan()).root).toBeNull(); // a mounted ordinary directory is not a detection
      expect.soft((await handlers.get('op1:storage')!(null)).root).toBeNull();
    } finally {await rm(root,{recursive:true,force:true});}
  });
  it('preflight refuses either existing destination, and preserves it when other destination is absent',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'resonance-drum-pair-'));
    try {
      const a=path.join(dir,'new.aif'), c=path.join(dir,'old.json');
      await writeFile(c,'prior');
      await expect(publishNewDrumPair(a,Buffer.from('test'),c,Buffer.from('new'),async()=>{})).rejects.toMatchObject({code:'EEXIST'});
      expect(await readdir(dir)).toEqual(['old.json']); expect(await readFile(c,'utf8')).toBe('prior');
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it('reports an interrupted pair if another producer creates the AIF after the convention is published',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'resonance-drum-race-'));
    try{
      const a=path.join(dir,'new.aif'), c=path.join(dir,'new.json');
      let raced=false;
      const recheck=async()=>{
        if (!raced && await stat(c).then(()=>true,()=>false)) {
          raced=true;
          await writeFile(a,'concurrent original',{flag:'wx'});
        }
      };
      await expect(publishNewDrumPair(a,Buffer.from('attempt'),c,Buffer.from('new'),recheck)).rejects.toThrow(/Transfert non confirmé/);
      expect(await readFile(a,'utf8')).toBe('concurrent original');
      expect(await readFile(c,'utf8')).toBe('new');
      expect((await readdir(dir)).sort()).toEqual(['new.aif','new.json']);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
});
