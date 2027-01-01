import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeOp1SamplerPatch } from './hardware/op1og';
import { defaultSynthPatchJson, encodeOp1SynthPatch, OP1_SYNTH_FRAMES } from './op1SynthPatch';
const require = createRequire(import.meta.url);
const {validateOriginalSampler, publishNewSampler} = require('../../desktop/op1OriginalGuard.cjs') as {
  validateOriginalSampler(payload: {target?: string; aif: ArrayBuffer}): Buffer;
  publishNewSampler(destination: string, bytes: Buffer, recheck: () => Promise<void>): Promise<void>;
};
async function fixture() {
  const pcm = new Float32Array(400); pcm[3] = 0.3;
  const source = {numberOfChannels:1,length:pcm.length,sampleRate:44100,getChannelData:()=>pcm} as unknown as AudioBuffer;
  return (await encodeOp1SamplerPatch(source,{name:'Fixture',rootMidiNote:60}).arrayBuffer());
}
describe('IPC target OG: real encoder contract', () => {
  it('accepts a real OG encoder fixture and rejects absent target', async () => {
    const aif = await fixture();
    expect(validateOriginalSampler({target:'op-1-original',aif})).toEqual(Buffer.from(aif));
    expect(()=>validateOriginalSampler({aif})).toThrow(/original/);
  });
  it('rejects Field AIFC, truncation and invalid PCM attributes', async () => {
    const field = new Float32Array(OP1_SYNTH_FRAMES);
    const aif = await encodeOp1SynthPatch(field,field,defaultSynthPatchJson('Fixture',440)).arrayBuffer();
    expect(()=>validateOriginalSampler({target:'op-1-original',aif})).toThrow();
    const og = await fixture();
    expect(()=>validateOriginalSampler({target:'op-1-original',aif:og.slice(0,-2)})).toThrow();
    const modified = og.slice(0); new DataView(modified).setUint16(20,2,false);
    expect(()=>validateOriginalSampler({target:'op-1-original',aif:modified})).toThrow();
  });
  it('publishes identical bytes to a temporary directory, never overwrites',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'resonance-og-fixture-'));
    try{
      const path=join(dir,'fixture.aif'), bytes=Buffer.from(await fixture());
      await publishNewSampler(path,bytes,async()=>{});
      expect(await readFile(path)).toEqual(bytes);
      const old=Buffer.from('prior independent fixture');
      await writeFile(path,old);
      await expect(publishNewSampler(path,bytes,async()=>{})).rejects.toMatchObject({code:'EEXIST'});
      expect(await readFile(path)).toEqual(old);
      await expect(publishNewSampler(join(dir,'cancelled.aif'),bytes,async()=>{throw Error('machine changed')})).rejects.toThrow('machine changed');
      expect(await readdir(dir)).toEqual(['fixture.aif']);
    }finally{await rm(dir,{recursive:true,force:true});}
  });
});
