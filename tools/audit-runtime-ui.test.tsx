/** Defect observations, explicitly excluded from the nominal application suite. */
import React, {act} from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rack, ensureWorklet } from '../src/rack/Rack';
import { registerModule } from '../src/rack/registry';
import type { RackNode, RackState } from '../src/rack/types';
import { ToolsMenu } from '../src/components/ToolsMenu';
import { buildCarrier } from '../src/rack/useLiveRack';
import { usePlayableEngine, type PlayableEngine } from '../src/hooks/usePlayableEngine';
import { useMidiInput } from '../src/hooks/useMidiInput';
import { AudioRecorderModal } from '../src/components/AudioRecorderModal';
const mock = vi.hoisted(()=>({stop:vi.fn(),sourceConnect:vi.fn(),failRecorder:false}));
vi.mock('../src/services/synthRackEngine',()=>({synthRackEngine:{noteOn:vi.fn(),noteOff:vi.fn(),allNotesOff:vi.fn()}}));
vi.mock('../src/services/audioEngine',()=>({audioEngine:{getAudioContext:()=>({createMediaStreamSource:()=>({connect:mock.sourceConnect}),createAnalyser:()=>({fftSize:0})}),stop:vi.fn()}}));
const mounted:Array<ReturnType<typeof createRoot>>=[];
beforeEach(()=>{(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true;});
afterEach(async()=>{for(const root of mounted.splice(0))await act(async()=>root.unmount());document.body.innerHTML='';vi.restoreAllMocks();});
function mount(){const el=document.createElement('div');document.body.appendChild(el);const root=createRoot(el);mounted.push(root);return root;}
const buffer=(ch:number,frames:number,rate:number)=>{const a=Array.from({length:ch},()=>new Float32Array(frames));return {numberOfChannels:ch,length:frames,sampleRate:rate,duration:frames/rate,getChannelData:(i:number)=>a[i]} as unknown as AudioBuffer;};
describe('audit runtime, traces fictives',()=>{
 it('N04: StrictMode remount accumulates tool listeners without unsubscribe',async()=>{
   const output=vi.fn(),done=vi.fn();Object.defineProperty(window,'resonanceTools',{configurable:true,value:{list:async()=>[],status:async()=>[],onOutput:output,onDone:done}});
   const root=mount();await act(async()=>root.render(<React.StrictMode><ToolsMenu/></React.StrictMode>));
   expect(output).toHaveBeenCalledTimes(2);expect(done).toHaveBeenCalledTimes(2);
   delete window.resonanceTools;
 });
 it('N12: carrier with mixed sample rates can throw or exceed intended time',()=>{
   const ctx={sampleRate:44100,createBuffer:buffer} as unknown as BaseAudioContext;
   expect(()=>buildCarrier(ctx,buffer(1,3*96000,96000),true)).toThrow(/offset is out of bounds/);
   expect(buildCarrier(ctx,buffer(1,24000,24000),true)?.duration).toBe(7.35);
 });
 it('N17: connected MIDI after initial bind is not registered',async()=>{
   type Port={name:string,onmidimessage:null|((e:{data:Uint8Array})=>void)};
   const ports=new Map<string,Port>();const a:Port={name:'fixture A',onmidimessage:null};ports.set('a',a);
   const press=vi.fn(),release=vi.fn();const access={inputs:ports,onstatechange:null as null|(()=>void)};
   Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>access});
   function Hook(){const status=useMidiInput(true,press,release);return <div>{status}</div>;}
   const root=mount();await act(async()=>root.render(<Hook/>));
   a.onmidimessage?.({data:new Uint8Array([0x90,60,100])});expect(press).toHaveBeenCalledWith(60,100);
   const b:Port={name:'fixture B',onmidimessage:null};ports.set('b',b);access.onstatechange?.();
   expect(b.onmidimessage).toBeNull();expect(document.body.textContent).not.toContain('fixture B');
 });
 it('N18: a held MIDI note has no release callback when binding becomes inactive',async()=>{
   const port={name:'fixture',onmidimessage:null as null|((e:{data:Uint8Array})=>void)};const press=vi.fn(),release=vi.fn();
   Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>({inputs:new Map([['a',port]])})});
   function Hook({active}:{active:boolean}){useMidiInput(active,press,release);return null;}
   const root=mount();await act(async()=>root.render(<Hook active/>));port.onmidimessage?.({data:new Uint8Array([0x90,60,100])});
   await act(async()=>root.render(<Hook active={false}/>));expect(press).toHaveBeenCalledWith(60,100);expect(release).not.toHaveBeenCalled();expect(port.onmidimessage).toBeNull();
 });
 it('N18b: switching away from MIDI clears held state without releasing the live rack',async()=>{
   const port={name:'fixture',onmidimessage:null as null|((e:{data:Uint8Array})=>void)};
   Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>({inputs:new Map([['a',port]])})});
   const rack={noteOn:vi.fn(),noteOff:vi.fn()};let engine:PlayableEngine|undefined;
   function Hook(){engine=usePlayableEngine(true,rack);return null;}
   const root=mount();await act(async()=>root.render(<Hook/>));await act(async()=>engine!.setInput('midi'));
   await act(async()=>port.onmidimessage?.({data:new Uint8Array([0x90,60,100])}));
   expect(rack.noteOn).toHaveBeenCalledWith(60,100);await act(async()=>engine!.setInput('pc'));
   expect(engine!.heldNotes.size).toBe(0);expect(rack.noteOff).not.toHaveBeenCalled();
 });
 it('N19: successful microphone acquisition then constructor failure leaves the fake track running',async()=>{
   mock.stop.mockClear();const stream={getTracks:()=>[{stop:mock.stop}]};
   Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>stream}});
   Object.defineProperty(globalThis,'MediaRecorder',{configurable:true,value:class{constructor(){throw Error('fixture constructor failed');}}});
   const root=mount();await act(async()=>root.render(<AudioRecorderModal isOpen onClose={()=>{}} onSaveRecordedSample={()=>{}}/>));
   const button=document.querySelector<HTMLButtonElement>('#start-recording-btn')!;
   await act(async()=>button.click());expect(mock.sourceConnect).toHaveBeenCalled();expect(mock.stop).not.toHaveBeenCalled();
 });
 it('N20: pending microphone permission resolved after close starts a fake recording',async()=>{
   vi.useFakeTimers();
   try {
     const stop=vi.fn(),start=vi.fn();let accept:(s:unknown)=>void=()=>{};
     const permission=new Promise(resolve=>{accept=resolve;});
     Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>permission}});
     Object.defineProperty(globalThis,'MediaRecorder',{configurable:true,value:class{start(){start();}stop(){stop();}}});
     const root=mount();const props={onClose:()=>{},onSaveRecordedSample:()=>{}};
     await act(async()=>root.render(<AudioRecorderModal isOpen {...props}/>));
     await act(async()=>document.querySelector<HTMLButtonElement>('#start-recording-btn')!.click());
     await act(async()=>root.render(<AudioRecorderModal isOpen={false} {...props}/>));
     await act(async()=>accept({getTracks:()=>[{stop}]}));
     expect(start).toHaveBeenCalledTimes(1);expect(stop).not.toHaveBeenCalled();
   } finally {vi.clearAllTimers();vi.useRealTimers();}
 });
 it('N21: rack rebuild completes successfully while an enabled module is silently skipped',async()=>{
   const fake=()=>({connect:vi.fn(),disconnect:vi.fn()});const ctx={createGain:fake} as unknown as BaseAudioContext;
   registerModule({type:'audit.failed',kind:'insert',label:'fixture',family:'fixture',params:[],createNode:()=>{throw Error('fixture worklet unavailable');}});
   const rack=new Rack(ctx);const state:RackState={version:1,modules:[{id:'x',type:'audit.failed',enabled:true,params:{}}]};
   await expect(rack.setState(state)).resolves.toBeUndefined();expect(rack.moduleCount).toBe(0);rack.dispose();
 });
 it('N22: disposal before async rebuild completion resurrects a node',async()=>{
   const fake=()=>({connect:vi.fn(),disconnect:vi.fn()});const ctx={createGain:fake} as unknown as BaseAudioContext;
   let release:(n:RackNode)=>void=()=>{};const delayed=new Promise<RackNode>(resolve=>{release=resolve;});const disposed=vi.fn();
   registerModule({type:'audit.delayed',kind:'source',label:'fixture',family:'fixture',params:[],createNode:()=>delayed});
   const rack=new Rack(ctx);const state:RackState={version:1,modules:[{id:'x',type:'audit.delayed',enabled:true,params:{}}]};
   const rebuild=rack.setState(state);rack.dispose();release({input:null,output:fake() as unknown as AudioNode,update(){},dispose:disposed});await rebuild;
   expect(rack.moduleCount).toBe(1);expect(disposed).not.toHaveBeenCalled();rack.dispose();
 });
 it('N23: failed worklet load is cached forever for the context and URL',async()=>{
   const load=vi.fn().mockRejectedValueOnce(Error('fixture transient failure')).mockResolvedValueOnce(undefined);const ctx={audioWorklet:{addModule:load}} as unknown as BaseAudioContext;
   await expect(ensureWorklet(ctx,'fixture')).rejects.toThrow('transient');await expect(ensureWorklet(ctx,'fixture')).rejects.toThrow('transient');expect(load).toHaveBeenCalledTimes(1);
 });
});
