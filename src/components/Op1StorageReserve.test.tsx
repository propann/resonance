// @vitest-environment jsdom
import React,{ act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect,it,vi } from 'vitest';
import { useOp1Store } from '../stores/op1Store';
import { Op1StorageReserve } from './Op1StorageReserve';
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
it('shows unknown state without inventing full storage, then separate USB reserve',async()=>{
  const box=document.createElement('div');document.body.append(box);const root=createRoot(box);
  const MIB=1024*1024;
  try {
    useOp1Store.setState({status:'connected',root:'fixture',storage:null});
    await act(async()=>root.render(<Op1StorageReserve/>));
    expect(box.textContent).toContain('non mesuré');
    expect(box.textContent).not.toContain('64');
    await act(async()=>useOp1Store.setState({storage:{root:'fixture',source:'usb-volume',totalBytes:256*MIB,freeBytes:40*MIB,packs:[],reserveBytes:64*MIB,warningBytes:96*MIB,storageState:'protected',measuredAt:Date.now()}}));
    expect(box.textContent).toContain('40.0 Mio');
    expect(box.textContent).toContain('64.0 Mio');
    expect(box.textContent).toContain('Transfert bloqué');
    await act(async()=>useOp1Store.setState(s=>({storage:s.storage?{...s.storage,inventory:{source:'usb-visible',status:'partial',families:{drum:{count:7,bytes:123},sampler:{count:3,bytes:456},preset:{count:4,bytes:789},unknown:{count:2,bytes:12}},skipped:1,visited:17,scannedAt:Date.now()}}:null})));
    expect(box.textContent).toContain('7 kits · 3 samplers · 4 presets synthé');
    expect(box.textContent).toContain('2 à vérifier');
    expect(box.textContent).toContain('inventaire partiel');
    expect(box.textContent).toContain('Emplacements internes non mesurés');
    expect(box.textContent).toContain('Flash interne');
  } finally {await act(async()=>root.unmount());box.remove();useOp1Store.setState({status:'none',root:null,storage:null});}
});

it('edits the shared persisted reserve in seconds from a transfer window',async()=>{
  const box=document.createElement('div');document.body.append(box);const root=createRoot(box);
  const old=Object.getOwnPropertyDescriptor(window,'resonanceOP1');
  const MIB=1024*1024;
  const policy=(seconds:number)=>({reserveSeconds:seconds,reserveBytes:Math.max(64,Math.ceil(seconds*352800/MIB))*MIB,warningBytes:154*MIB,reserveFloorBytes:64*MIB,fourTrackBytesPerSecond:352800,minimumReserveSeconds:180,maximumReserveSeconds:360,reserveStepSeconds:30});
  let seconds=180;
  const storage=()=>({root:null,source:'usb-volume' as const,totalBytes:null,freeBytes:null,packs:[],storageState:'unknown' as const,...policy(seconds)});
  const setReserve=vi.fn(async(value:number)=>{seconds=value;return {ok:true,policy:policy(value)};});
  Object.defineProperty(window,'resonanceOP1',{configurable:true,value:{setReserve,detect:async()=>({root:null,packs:[]}),storage:async()=>storage()}});
  try {
    useOp1Store.setState({status:'none',root:null,storage:storage()});
    await act(async()=>root.render(<Op1StorageReserve/>));
    const input=box.querySelector('input[type=range]') as HTMLInputElement;
    expect(input.value).toBe('180');
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'360');
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
    });
    expect(box.textContent).toContain('6 min 00 s');
    expect(box.textContent).toContain('122.0 Mio');
    expect(setReserve).not.toHaveBeenCalled();
    await act(async()=>box.querySelector<HTMLButtonElement>('button')!.click());
    expect(setReserve).toHaveBeenCalledWith(360);
    expect(useOp1Store.getState().storage?.reserveSeconds).toBe(360);
    expect(box.textContent).not.toContain('Non appliqué');
  } finally {await act(async()=>root.unmount());box.remove();if(old)Object.defineProperty(window,'resonanceOP1',old);else Reflect.deleteProperty(window,'resonanceOP1');useOp1Store.setState({status:'none',root:null,storage:null});}
});
