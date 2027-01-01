// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Blob as NodeBlob } from 'node:buffer';
import { writeOp1Aiff } from '../services/hardware/op1og';
import { Op1KitBuilderModal } from './Op1KitBuilderModal';
import { useUiStore } from '../stores/uiStore';
import { SynthKitBuilderModal } from './SynthKitBuilderModal';
import { audioEngine } from '../services/audioEngine';
import { usePlayInputStore } from '../stores/playInputStore';
import type { DesktopFS } from '../services/desktopBridge';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('../services/audioEngine', () => {
  const buffer = (c: number, l: number, r: number) => {
    const channels = Array.from({ length: c }, () => new Float32Array(l));
    return {
      numberOfChannels: c,
      length: l,
      sampleRate: r,
      duration: l / r,
      getChannelData: (ch: number) => channels[ch],
      copyToChannel: (data: Float32Array, ch: number) => channels[ch].set(data),
    };
  };
  let sampleId: string|null=null;
  return {
    audioEngine: {
      stop: vi.fn(()=>{sampleId=null;}),
      play: vi.fn((_buffer: AudioBuffer,id:string)=>{sampleId=id;}),
      getState: ()=>({sampleId}),
      getAudioContext: () => ({ createBuffer: buffer }),
      decodeAudioData: async () => {
        const b = buffer(1, 4410, 44100);
        b.getChannelData(0)[2205] = 0.5;
        return b;
      },
    },
  };
});
vi.mock('./MiniWaveform', () => ({ MiniWaveform: () => null }));
let renderer: ReturnType<typeof createRoot>;
beforeEach(() => {
  const root = document.createElement('div');
  document.body.append(root);
  renderer = createRoot(root);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  act(() => renderer.unmount());
  delete window.resonanceFS;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});
it('real synth studio loads OG into center and refusal keeps editor untouched', async () => {
  vi.stubGlobal('Blob', NodeBlob);
  const oldMidi=Object.getOwnPropertyDescriptor(navigator,'requestMIDIAccess');
  const port={id:'fixture-og',name:'OP-1 OG simulé',state:'connected',onmidimessage:null as null|((e:{data:Uint8Array})=>void)};
  Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:async()=>({inputs:new Map([[port.id,port]]),onstatechange:null})});
  const og = await writeOp1Aiff(new Float32Array([0, 0.2, -0.2, 0]), {
    type: 'sampler',
    synth_version: 1,
    base_freq: 442,
    name: 'Original loaded',
    knobs: [1, 2, 3],
    adsr: [4, 5],
  }).arrayBuffer();
  const bad = new ArrayBuffer(16);
  const read = vi.fn(async (rel: string) => (rel.includes('original') ? og : bad));
  window.resonanceFS = {
    readDir: async () =>
      ['original.aif', 'field.aif'].map((name) => ({
        name,
        isFile: true,
        isDir: false,
        size: 0,
        mtimeMs: 0,
      })),
    readFile: read,
  } as unknown as DesktopFS;
  await act(async () =>
    renderer.render(
      <SynthKitBuilderModal
        isOpen
        onClose={() => undefined}
        availableSamples={[]}
        resolveAudio={async () => {
          throw new Error('not used');
        }}
        libraryRoot="fixture"
      />
    )
  );
  const find = (text: string) =>
    [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === text)!;
  await act(async () => find('original').click());
  expect((document.querySelector('input[placeholder="mon patch"]') as HTMLInputElement).value).toBe(
    'Original loaded'
  );
  expect(
    (document.querySelector('[aria-label="Fréquence de référence (Hz)"]') as HTMLInputElement).value
  ).toBe('442');
  expect(read).toHaveBeenCalledWith('03_HARDWARE/OP-1_SYNTH_PATCHES/original.aif', 'fixture');
  // The actual OG patch plays with the shared MIDI controls, not Field PCM.
  act(()=>usePlayInputStore.getState().setPcEnabled(false));
  vi.mocked(audioEngine.play).mockClear();vi.mocked(audioEngine.stop).mockClear();
  act(()=>window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyQ',bubbles:true})));
  expect(audioEngine.play).not.toHaveBeenCalled();
  act(()=>port.onmidimessage?.({data:new Uint8Array([0x90,69,100])}));
  const call=vi.mocked(audioEngine.play).mock.calls.at(-1)!;
  expect(call[0].numberOfChannels).toBe(1);
  expect(call[1]).toBe('synth-midi:69');
  expect((call[2] as {pitchSemitones:number}).pitchSemitones).toBeCloseTo(-12*Math.log2(442/440),5);
  act(()=>port.onmidimessage?.({data:new Uint8Array([0x80,69,0])}));
  expect(audioEngine.stop).toHaveBeenCalled();
  act(()=>usePlayInputStore.getState().setPcEnabled(true));
  if(oldMidi)Object.defineProperty(navigator,'requestMIDIAccess',oldMidi);
  else delete (navigator as unknown as {requestMIDIAccess?:unknown}).requestMIDIAccess;

  await act(async () => find('field').click());
  expect((document.querySelector('input[placeholder="mon patch"]') as HTMLInputElement).value).toBe(
    'Original loaded'
  );
});

it('real drum editor reopens raw referenced source with preserved pitch, reverse, volume and playmode', async () => {
  const pack = {
    format: 'resonance-op1-pack',
    version: 2,
    target: 'op-1-drum-24',
    name: 'AZ_TEST',
    pads: [
      {
        pad: 1,
        source: '01_ONE_SHOTS/01_DRUMS/01_KICKS/Probe.wav',
        pitch: 7,
        reverse: true,
        playmode: 1,
        volume: 1234,
        gainDb: -3,
      },
    ],
  };
  const data = new TextEncoder().encode(JSON.stringify(pack)).buffer;
  const read = vi.fn(async (rel: string) =>
    rel.endsWith('.pack.json') ? data : new ArrayBuffer(16)
  );
  window.resonanceFS = {
    readDir: async () => [{ name: 'AZ_TEST.pack.json', isFile: true, isDir: false }],
    stat: async () => ({ exists: false }),
    readFile: read,
  } as unknown as DesktopFS;
  useUiStore.getState().editDrumPack('03_HARDWARE/OP-1_DRUM_PATCHES/AZ_TEST.pack.json');
  await act(async () =>
    renderer.render(
      <Op1KitBuilderModal
        isOpen
        onClose={() => undefined}
        libraryRoot="fixture"
        availableSamples={[]}
        resolveAudio={async () => {
          throw new Error('not used');
        }}
      />
    )
  );
  expect([...document.querySelectorAll('input')].some((e) => e.value === 'AZ_TEST')).toBe(true);
  expect(document.body.textContent).toContain('+7 st');
  expect(document.body.textContent).toContain('1234');
  expect(document.body.textContent).toContain('ACTIF');
  expect(read).toHaveBeenCalledWith(pack.pads[0].source, 'fixture');
});


it('imports a verified native proposal into real drum studio, blocks export and preserves editor on wrong SHA',async()=>{
  const {encodeWav24}=await import('../../tools/wav-node.mts');
  const {decodeNativeWav}=await import('../services/nativeWav');
  const {fingerprintAssistantSegment,SEGMENT_FINGERPRINT_VERSION}=await import('../services/assistantKitReview');
  const {createHash}=await import('node:crypto');
  const pcm=new Float32Array(2400);pcm[15]=.3;pcm[16]=-.2;
  const bytes=Uint8Array.from(encodeWav24([pcm],24000));
  const wav=decodeNativeWav(bytes,true)!;
  const segment=await fingerprintAssistantSegment(wav,0,2400);
  const c={source:'probe.wav',sourceSha256:createHash('sha256').update(bytes).digest('hex'),...segment,sourceFrames:2400,sampleRate:24000,startFrame:0,endFrame:2400,family:'kick',structure:'one-shot',evidence:'human'};
  const variants=await Promise.all([1,2,3,4].map(async i=>{
    const altPcm=new Float32Array(2400);altPcm[12]=.3+i*.05;altPcm[13]=-.1-i*.05;
    const data=Uint8Array.from(encodeWav24([altPcm],24000));
    return {data,candidate:{...c,source:'variant-'+i+'.wav',sourceSha256:createHash('sha256').update(data).digest('hex'),
      ...await fingerprintAssistantSegment(decodeNativeWav(data,true)!,0,2400)}};
  }));
  const files=new Map([['probe.wav',bytes],...variants.map(v=>[v.candidate.source,v.data] as const)]);
  const req={fingerprintVersion:SEGMENT_FINGERPRINT_VERSION,schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates:[c,...variants.map(v=>v.candidate)]};
  const read=vi.fn(async(p:string)=>files.get(p)!.buffer);
  const write=vi.fn(async()=>true);
  window.resonanceFS={readDir:async()=>[],stat:async()=>({exists:false}),readAudioBounded:read,writeFile:write} as unknown as DesktopFS;
  vi.spyOn(window,'confirm').mockReturnValue(true);
  await act(async()=>renderer.render(<Op1KitBuilderModal isOpen onClose={()=>undefined} libraryRoot="fixture" availableSamples={[]} resolveAudio={async()=>{throw new Error('not used');}}/>));
  const input=document.querySelector('[aria-label="Manifeste proposition IA"]') as HTMLInputElement;
  const load=async(value:unknown)=>{
    const text=JSON.stringify(value);
    Object.defineProperty(input,'files',{configurable:true,value:[{size:text.length,text:async()=>text}]});
    await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>{await new Promise(r=>setTimeout(r,20));});
  };
  await load(req);
  expect(read).toHaveBeenCalledWith('probe.wav','fixture');
  expect(document.body.textContent).toContain('Revue IA · écoute et sauvegarde en copie');
  expect([...document.querySelectorAll('input')].some(e=>e.value==='AZ_TECHNO_KIT_REVUE')).toBe(true);
  const find=(text:string)=>[...document.querySelectorAll('button')].find(x=>x.textContent?.trim()===text);
  expect(find('Sauver copie revue')?.disabled).toBe(true);
  expect(find('Exporter Patch OP-1 (.AIF)')?.disabled).toBe(true);
  expect(write).not.toHaveBeenCalled();
  const panel=document.querySelector('[aria-label="Alternatives IA du pad"]')!;
  const option=[...panel.querySelectorAll('button')].find(b=>!b.disabled)!;
  const path=option.getAttribute('title')!;
  const originalHeading=[...document.querySelectorAll('h3')].find(h=>h.textContent?.includes('Paramètres Touche'))!.textContent;
  await act(async()=>option.click());
  await vi.waitFor(async()=>{await act(async()=>{});expect(document.body.textContent).toContain('Pad 1 : alternative vérifiée');},{timeout:3000});
  expect(read).toHaveBeenCalledWith(path,'fixture');
  const currentHeading=[...document.querySelectorAll('h3')].find(h=>h.textContent?.includes('Paramètres Touche'))!.textContent;
  expect(currentHeading).toContain(path);expect(currentHeading).not.toBe(originalHeading);
  const oldOption=[...document.querySelectorAll<HTMLButtonElement>('[aria-label="Alternatives IA du pad"] button')].find(b=>!b.disabled)! as HTMLButtonElement;
  const oldPath=oldOption.title,originalBytes=files.get(oldPath)!;
  const tampered=Uint8Array.from(originalBytes);tampered[50]^=1;files.set(oldPath,tampered);
  await act(async()=>oldOption.click());
  await vi.waitFor(async()=>{await act(async()=>{});expect(oldOption.disabled).toBe(false);},{timeout:3000});
  expect([...document.querySelectorAll('h3')].find(h=>h.textContent?.includes('Paramètres Touche'))!.textContent).toBe(currentHeading);
  files.set(oldPath,originalBytes);
  expect(find('Exporter Patch OP-1 (.AIF)')?.disabled).toBe(true);
  expect(write).not.toHaveBeenCalled();
  await load({...req,candidates:[{...c,sourceSha256:'0'.repeat(64)}]});
  expect([...document.querySelectorAll('input')].some(e=>e.value==='AZ_TECHNO_KIT_REVUE')).toBe(true);
  expect(write).not.toHaveBeenCalled();
},15000);


it('saves a complete reviewed kit from studio without replacing a file, and refuses its transfer',async()=>{
  const {encodeWav24}=await import('../../tools/wav-node.mts');
  const {decodeNativeWav}=await import('../services/nativeWav');
  const {fingerprintAssistantSegment,SEGMENT_FINGERPRINT_VERSION}=await import('../services/assistantKitReview');
  const {OP1_DEFAULT_CATEGORIES}=await import('../services/op1Composite');
  const {sendPackFileToMachine}=await import('../services/op1PackTransfer');
  const {createHash}=await import('node:crypto');
  const pcm=new Float32Array(24*2400);
  for(let i=0;i<24;i++){pcm[i*2400+100]=.25+i*.01;pcm[i*2400+101]=-.15-i*.006;}
  const bytes=Uint8Array.from(encodeWav24([pcm],24000));
  const wav=decodeNativeWav(bytes,true)!;
  const sourceSha256=createHash('sha256').update(bytes).digest('hex');
  const candidates=await Promise.all(OP1_DEFAULT_CATEGORIES.map(async(d,i)=>({
    source:'probe.wav',sourceSha256,...await fingerprintAssistantSegment(wav,i*2400,(i+1)*2400),
    sourceFrames:pcm.length,sampleRate:24000,startFrame:i*2400,endFrame:(i+1)*2400,family:d.suggestedType,
    structure:d.suggestedType==='loop'?'loop':'one-shot',evidence:'human',...(d.suggestedType==='hihat'?{hat:d.label.includes('Open')?'open':'closed'}:{})
  })));
  const req={fingerprintVersion:SEGMENT_FINGERPRINT_VERSION,schemaVersion:1,factoryStyle:'AZ_TECHNO_KIT',candidates};
  const outputs=new Map<string,Uint8Array>();
  const write=vi.fn(async(p:string,b:Uint8Array)=>{if(outputs.has(p))return false;outputs.set(p,Uint8Array.from(b));return true;});
  window.resonanceFS={readDir:async()=>[],stat:async(p:string)=>({exists:outputs.has(p)}),readAudioBounded:async()=>bytes.buffer,
    mkdirp:async()=>true,writeFileExclusive:write,readFile:async(p:string)=>Uint8Array.from(outputs.get(p)!).buffer} as unknown as DesktopFS;
  vi.spyOn(window,'confirm').mockReturnValue(true);
  await act(async()=>renderer.render(<Op1KitBuilderModal isOpen onClose={()=>undefined} libraryRoot="fixture" availableSamples={[]} resolveAudio={async()=>{throw new Error('not used');}}/>));
  const input=document.querySelector('[aria-label="Manifeste proposition IA"]') as HTMLInputElement;
  const text=JSON.stringify(req);
  Object.defineProperty(input,'files',{configurable:true,value:[{size:text.length,text:async()=>text}]});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>{await new Promise(r=>setTimeout(r,40));});
  const find=(text:string)=>[...document.querySelectorAll('button')].find(x=>x.textContent?.trim()===text);
  expect(find('Sauver copie revue')?.disabled).toBe(false);
  await act(async()=>find('Sauver copie revue')!.click());
  await act(async()=>{await vi.waitFor(()=>expect(write).toHaveBeenCalledTimes(2),{timeout:10000});});
  const rel='03_HARDWARE/OP-1_DRUM_PATCHES/AZ_TECHNO_KIT_REVUE.pack.json';
  const saved=JSON.parse(new TextDecoder().decode(outputs.get(rel)!));
  expect(saved.reviewOnly).toBe(true);
  expect(saved.pads).toHaveLength(24);
  expect(saved.pads.every((p:{sourceSha256:string})=>p.sourceSha256===sourceSha256)).toBe(true);
  expect(find('Exporter Patch OP-1 (.AIF)')?.disabled).toBe(true);
  const send=vi.fn();
  const prior=Object.getOwnPropertyDescriptor(window,'resonanceOP1');
  Object.defineProperty(window,'resonanceOP1',{configurable:true,value:{sendPack:send}});
  try{await expect(sendPackFileToMachine(rel,'fixture')).rejects.toThrow(/revue/);expect(send).not.toHaveBeenCalled();}
  finally{if(prior)Object.defineProperty(window,'resonanceOP1',prior);else Reflect.deleteProperty(window,'resonanceOP1');}
},15000);
