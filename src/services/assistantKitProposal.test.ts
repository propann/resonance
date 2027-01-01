import {describe,it,expect} from 'vitest';
import {proposeAssistantKit,type AssistantCandidate,type AssistantKitRequest} from './assistantKitProposal';
import {OP1_DEFAULT_CATEGORIES} from './op1Composite';
import {createHash} from 'node:crypto';
import {OP1_SAMPLE_RATE} from './hardware/op1og';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const hash=(x:string)=>createHash('sha256').update(x).digest('hex');
const c=(n:number,overrides:Partial<AssistantCandidate>={}):AssistantCandidate=>{
  const cat=OP1_DEFAULT_CATEGORIES[n];
  return {source:'samples/'+n+'.wav',sourceSha256:hash('source'+n),pcmSha256:hash('pcm'+n),
    sourceFrames:44100,sampleRate:44100,startFrame:100,endFrame:4510,monoAcPeak:0.3,family:cat.suggestedType,
    structure:cat.suggestedType==='loop'?'loop':'one-shot',evidence:'human',
    ...(cat.suggestedType==='hihat'?{hat:cat.label.includes('Open')?'open':'closed'} as const:{}),...overrides};
};
const scope={model:'clap2-small',revision:'fixture-r1',weightsSha256:hash('fixture-model'),taxonomy:'fixture-taxonomy-v1'};
const req=(candidates:AssistantCandidate[],queryId?:string):AssistantKitRequest=>({schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates,queryId,modelScope:scope});
describe('assistant audio, proposition non destructive de kit OG',()=>{
  it('uses the single 24 pad layout, distinct PCM, no edit or certification',()=>{
    const input=req(Array.from({length:24},(_,i)=>c(i)));
    const copy=JSON.stringify(input);
    const p=proposeAssistantKit(input);
    expect(p.status).toBe('awaiting-review');expect(p.placed).toBe(24);expect(p.distinctPcm).toBe(24);
    expect(p.estimatedFrames).toBe(24*4410);
    expect(p.pads.map(p=>p.expected)).toEqual(OP1_DEFAULT_CATEGORIES.map(p=>p.suggestedType));
    expect(p.pads[9].candidate?.hat).toBe('open');expect(p.pads[7].candidate?.hat).toBe('closed');
    expect(JSON.stringify(input)).toBe(copy);
    expect(p.mode).toBe('review-only');
  });
  it('never promotes repeated or conflicting PCM, invalid samples, unsliced multi-sounds or guessed hats',()=>{
    const good=c(0);
    const duplicate=c(1,{pcmSha256:good.pcmSha256});
    const p=proposeAssistantKit(req([good,duplicate,c(2,{source:'../bad.wav'}),c(3,{monoAcPeak:0}),
      c(4,{structure:'multi-sound'}),c(7,{hat:undefined}),c(5,{source:'alias.wav'}),c(6,{source:'ALIAS.wav'}),
      c(8,{source:'same.wav'}),c(9,{source:'same.wav'}),c(10,{similarity:.9,queryId:'wrong'})],'current'));
    expect(p.placed).toBe(1);
    expect(p.status).toBe('partial');
    expect(p.pads[0].candidate?.pcmSha256).toBe(good.pcmSha256);
    expect(p.pads[7].candidate).toBeNull();
    expect(p.rejected.length).toBeGreaterThanOrEqual(7);
  });
  it('places anchors first, refuses long segments and never squeezes 12s budget',()=>{
    const rows=Array.from({length:24},(_,i)=>c(i,{sourceFrames:OP1_SAMPLE_RATE*3,startFrame:0,endFrame:OP1_SAMPLE_RATE*2}));
    rows.push(c(15,{source:'long.wav',sourceFrames:OP1_SAMPLE_RATE*3,startFrame:0,endFrame:OP1_SAMPLE_RATE*3}));
    const p=proposeAssistantKit(req(rows));
    expect(p.estimatedFrames).toBe(12*OP1_SAMPLE_RATE);
    expect(p.placed).toBe(6);
    expect(p.pads.filter(x=>x.candidate).map(x=>x.pad)).toEqual([1,4,6,8,10,12]);
    expect(p.rejected.some(x=>x.source==='long.wav')).toBe(true);
    expect(p.pads.some(x=>x.reason==='duration-budget')).toBe(true);
  });
  it('ranks actual query scores only against same query; human evidence wins, not a probability',()=>{
    const r=req([c(0,{source:'human.wav',similarity:.05,queryId:'q'}),
      c(1,{source:'model-a.wav',evidence:'model-proposal',modelScope:scope,similarity:.95,queryId:'q'}),
      c(2,{source:'model-b.wav',evidence:'model-proposal',modelScope:scope,similarity:.75,queryId:'q'})],'q');
    const p=proposeAssistantKit(r);
    expect(p.pads.slice(0,3).map(p=>p.candidate?.source)).toEqual(['human.wav','model-a.wav','model-b.wav']);
  });
  it('rejects PCM with conflicting labels and model proposals from a different revision',()=>{
    const same=hash('same');
    const p=proposeAssistantKit(req([c(0,{pcmSha256:same}),c(3,{pcmSha256:same}),
      c(1,{evidence:'model-proposal',modelScope:{...scope,revision:'other'}}),
      c(2,{evidence:'model-proposal'})]));
    expect(p.placed).toBe(0);
    expect(p.rejected).toHaveLength(4);
  });
  it('suggests at most three same-family, nonduplicate replacements within budget',()=>{
    const chosen=Array.from({length:24},(_,i)=>c(i));
    const more=Array.from({length:5},(_,i)=>c(0,{source:'more/'+i+'.wav',sourceSha256:hash('extra-source'+i),pcmSha256:hash('extra-pcm'+i),evidence:'model-proposal',modelScope:scope}));
    const p=proposeAssistantKit(req([...chosen,...more]));
    expect(p.placed).toBe(24);
    const alternatives=p.pads[0].alternatives;
    expect(alternatives).toHaveLength(3);
    const used=new Set(p.pads.flatMap(x=>x.candidate?[x.candidate.pcmSha256]:[]));
    expect(alternatives.every(x=>x.family==='kick' && !used.has(x.pcmSha256))).toBe(true);
    expect(new Set(alternatives.map(x=>x.pcmSha256)).size).toBe(3);
  });
  it('real CLI reads only input manifest, rejects unknown style, emits proposal on stdout',async()=>{
    const dir=await mkdtemp(path.join(tmpdir(),'resonance-assistant-kit-'));
    try {
      const file=path.join(dir,'index.json');
      const contents=JSON.stringify(req([c(0)]));await writeFile(file,contents);
      const run=spawnSync(process.execPath,['--import','tsx','tools/propose-assistant-kit.mts','--input',file],{encoding:'utf8'});
      expect(run.status,run.stderr).toBe(0);
      expect(JSON.parse(run.stdout)).toMatchObject({mode:'review-only',placed:1,status:'partial'});
      expect(await readFile(file,'utf8')).toBe(contents);expect(await readdir(dir)).toEqual(['index.json']);
      const invalid=JSON.stringify({...req([]),factoryStyle:'__proto__'});await writeFile(file,invalid);
      const stopped=spawnSync(process.execPath,['--import','tsx','tools/propose-assistant-kit.mts','--input',file],{encoding:'utf8'});
      expect(stopped.status).toBe(2);expect(await readFile(file,'utf8')).toBe(invalid);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
});
