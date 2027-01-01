import { describe,expect,it,vi } from 'vitest';
import { useOp1Store } from './op1Store';
import { detectOp1,getOp1Storage, type Op1Detection, type Op1Storage } from '../services/op1Machine';
vi.mock('../services/op1Machine',()=>({detectOp1:vi.fn(),getOp1Storage:vi.fn()}));
const detect=vi.mocked(detectOp1),measure=vi.mocked(getOp1Storage);
const disk=(root:string,freeBytes:number):Op1Storage=>({root,totalBytes:500,freeBytes,packs:[]});
describe('mesure OP-1 liée au volume actif',()=>{
 it('ignores a late refresh from another volume and never attaches mismatched storage',async()=>{
   let finish:(v:Op1Detection)=>void=()=>{};
   detect.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({root:'B',packs:[]});
   measure.mockResolvedValueOnce(disk('B',300));
   const a=useOp1Store.getState().refresh();
   await useOp1Store.getState().refresh();
   measure.mockResolvedValueOnce(disk('A',20));
   finish({root:'A',packs:[]});await a;
   expect(useOp1Store.getState().root).toBe('B');
   expect(useOp1Store.getState().storage?.freeBytes).toBe(300);
   detect.mockResolvedValueOnce({root:'B',packs:[]});measure.mockResolvedValueOnce(disk('A',10));
   await useOp1Store.getState().refresh();
   expect(useOp1Store.getState().storage).toBeNull();
 });
 it('shows ambiguous detection, never retains a previous volume or its storage',async()=>{
   detect.mockResolvedValueOnce({root:null,packs:[],ambiguous:true});
   measure.mockResolvedValueOnce(disk('B',300));
   await useOp1Store.getState().refresh();
   expect(useOp1Store.getState()).toMatchObject({status:'ambiguous',root:null,packs:[],storage:null});
 });
});
