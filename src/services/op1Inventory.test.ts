import {describe,it,expect} from 'vitest';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {encodeOp1DrumPatch,encodeOp1SamplerPatch,writeOp1Aiff,readOp1PatchMeta} from './hardware/op1og';
const require=createRequire(import.meta.url);
const {inspectOp1Inventory}=require('../../desktop/op1Inventory.cjs');

describe('OP-1 visible sounds: family from APPL, not folder or name',()=>{
  it('counts nested files, separates sampler/preset/drum, flags non-OG and ignores tape and trash',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'resonance-op1-inventory-'));
    const device=path.join(root,'device');
    try {
      for(const folder of ['drum/user','drum/techno','synth/user','synth/digital','synth/.deleted','tape','album','outside']) await mkdir(path.join(device,folder),{recursive:true});
      const pcm=new Float32Array(24*80);
      for(let i=0;i<24;i++){pcm[i*80+7]=0.3;pcm[i*80+8]=-0.2;}
      const buf={numberOfChannels:1,length:pcm.length,sampleRate:44100,getChannelData:()=>pcm} as unknown as AudioBuffer;
      const slices=Array.from({length:24},(_,i)=>({startSec:i*80/44100,endSec:(i+1)*80/44100}));
      const drum=Buffer.from(await encodeOp1DrumPatch(buf,slices,'Fixture').arrayBuffer());
      const sampler=Buffer.from(await encodeOp1SamplerPatch(buf,{name:'Fixture',rootMidiNote:60}).arrayBuffer());
      const preset=Buffer.from(await writeOp1Aiff(pcm,{...readOp1PatchMeta(Uint8Array.from(sampler).buffer).json,type:'digital'}).arrayBuffer());
      const field=Buffer.from(sampler);field.write('AIFC',8);
      const files:Record<string,Buffer>={'drum/user/a.aif':drum,'drum/techno/b.AIFF':drum,'synth/user/not-a-name.aif':sampler,'synth/digital/sound.aif':preset,
        'synth/user/wrong.aif':drum,'synth/digital/field.aif':field,'synth/digital/broken.aif':Buffer.from('bad'),
        'synth/.deleted/old.aif':sampler,'tape/track_1.aif':sampler,'album/side_a.aif':sampler,'outside/secret.aif':sampler};
      for(const [rel,bytes] of Object.entries(files))await writeFile(path.join(device,rel),bytes);
      let result=await inspectOp1Inventory(device);
      expect(result.status).toBe('complete');
      expect(result.families).toEqual({drum:{count:2,bytes:drum.length*2},sampler:{count:1,bytes:sampler.length},preset:{count:1,bytes:preset.length},unknown:{count:3,bytes:drum.length+field.length+3}});
      // A linked folder must never count its target or be interpreted as clean.
      if(process.platform!=='win32'){
        await symlink(path.join(device,'outside'),path.join(device,'synth','linked'),'dir');
        result=await inspectOp1Inventory(device);
        expect(result.status).toBe('partial');expect(result.skipped).toBe(1);
        expect(result.families.sampler.count).toBe(1);
      }
      // Every original byte remains unchanged.
      for(const [rel,bytes] of Object.entries(files))expect(await readFile(path.join(device,rel))).toEqual(bytes);
    }finally{await rm(root,{recursive:true,force:true});}
  });
  it('reports absent folders or nested traversal beyond bounds as partial, never a confident zero',async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'resonance-op1-inventory-bound-'));
    try {
      await mkdir(path.join(root,'drum','user'),{recursive:true});
      const deep=path.join(root,'drum','user',...Array(10).fill('folder'));
      await mkdir(deep,{recursive:true});
      await writeFile(path.join(deep,'never-read.aif'),'sentinel');
      const result=await inspectOp1Inventory(root);
      expect(result.status).toBe('partial');
      expect(result.skipped).toBeGreaterThanOrEqual(2);
      expect(result.families.unknown.count).toBe(0);
      expect(await readdir(deep)).toEqual(['never-read.aif']);
    }finally{await rm(root,{recursive:true,force:true});}
  });
});
