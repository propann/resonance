import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const {storageBudget,assertRecordingReserve,RESERVE_BYTES,WARNING_BYTES}=require('../../desktop/op1StorageBudget.cjs');
const MIB=1024*1024;
const stats=(free:number)=>({bsize:4096,blocks:512*MIB/4096,bavail:free/4096});
describe('réserve USB OP-1 — jamais la flash interne',()=>{
  it('distinguishes free, reserve, usable and warning; unknown is not full',()=>{
    expect(storageBudget(stats(100*MIB))).toMatchObject({source:'usb-volume',freeBytes:100*MIB,reserveBytes:64*MIB,warningBytes:96*MIB,usableForTransferBytes:36*MIB,storageState:'ok'});
    expect(storageBudget(stats(80*MIB)).storageState).toBe('low');
    expect(storageBudget(stats(32*MIB)).storageState).toBe('protected');
    expect(storageBudget(null)).toMatchObject({freeBytes:null,totalBytes:null,storageState:'unknown'});
    expect(storageBudget(stats(600*MIB)).storageState).toBe('unknown');
  });
  it('checks both staging and final allocations at the exact boundary',()=>{
    const size=4097,peak=2*8192+4*MIB;
    const r=assertRecordingReserve(stats(RESERVE_BYTES+peak),[size]);
    expect(r.peakBytes).toBe(peak);expect(r.remainingDuringTransfer).toBe(RESERVE_BYTES);
    expect(()=>assertRecordingReserve(stats(RESERVE_BYTES+peak-4096),[size])).toThrow(/Réserve/);
    expect(()=>assertRecordingReserve(stats(WARNING_BYTES),[0])).toThrow(/Taille/);
    expect(()=>assertRecordingReserve(null,[size])).toThrow(/non mesurable/);
  });
});
