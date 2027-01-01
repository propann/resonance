// @vitest-environment jsdom
import React,{ act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect,it } from 'vitest';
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
    expect(box.textContent).toContain('Flash interne');
  } finally {await act(async()=>root.unmount());box.remove();useOp1Store.setState({status:'none',root:null,storage:null});}
});
