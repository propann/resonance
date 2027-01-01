/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any -- harnais historique b4d88e6 : verbatim, contrats du SHA audite. */
// @ts-nocheck -- observation sur cdbeb4a, fixtures synthétiques uniquement.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {crc32,deflateSync} from 'node:zlib';
import {encodeWav24,decodeWav,asAudioBuffer} from './wav-node.mts';
import {greenSounds,FIXTURE_RATE} from './kit-quali-fixtures.mts';
import {ROLE_PADS} from '../src/services/op1KitPlacement';
import {materializePack} from '../src/services/op1Pack';
const parent=await mkdtemp(path.join(tmpdir(),'resonance-vibe2-pcm-'));
const root=path.join(parent,'library'),dir='03_HARDWARE/OP-1_DRUM_PATCHES',name='AZ_COUNTER_KIT',cover=dir+'/covers/'+name+'.png';
const sha=b=>createHash('sha256').update(b).digest('hex');
const results={};
try{
 await mkdir(path.join(root,dir,'covers'),{recursive:true});await mkdir(path.join(root,'01_ONE_SHOTS'),{recursive:true});
 // Valid decoded 1x1 grayscale PNG: filter byte + pixel.
 const chunk=(type,data)=>{const head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);tail.writeUInt32BE(crc32(body));return Buffer.concat([head,body,tail]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(1,0);ihdr.writeUInt32BE(1,4);ihdr[8]=8;
 const pngHead=Buffer.from([137,80,78,71,13,10,26,10]);
 const validPng=Buffer.concat([pngHead,chunk('IHDR',ihdr),chunk('IDAT',deflateSync(Buffer.from([0,127]))),chunk('IEND',Buffer.alloc(0))]);
 await writeFile(path.join(root,cover),validPng);
 const pads=[],sounds=greenSounds();
 for(let i=0;i<24;i++){const source='01_ONE_SHOTS/'+i+'.wav';const raw=encodeWav24([sounds[i]],FIXTURE_RATE);await writeFile(path.join(root,source),raw);pads.push({pad:i+1,source,gainDb:0,sourceSha256:sha(raw)});}
 const pack={format:'resonance-op1-pack',version:2,name,target:'op-1-drum-24',createdAt:'2027-01-01T00:00:00Z',loudnessTargetLufs:-18,cover,convention:{rows:ROLE_PADS,evidence:{},notes:[]},pads};
 await writeFile(path.join(root,dir,name+'.pack.json'),JSON.stringify(pack));
 await writeFile(path.join(root,dir,name+'.convention-pads.json'),JSON.stringify({kits:[{name,distinct:24,rows:ROLE_PADS}]}));
 const create=(channels,n,sr)=>({numberOfChannels:channels,length:n,sampleRate:sr,duration:n/sr,data:Array.from({length:channels},()=>new Float32Array(n)),getChannelData(c){return this.data[c];}});
 const mat=await materializePack(pack,async rel=>asAudioBuffer(decodeWav(await readFile(path.join(root,rel)))),create,undefined,undefined,async rel=>sha(await readFile(path.join(root,rel))));
 assert.equal(mat.missing.length,0);
 const bytes=Buffer.from(await mat.aif.arrayBuffer()),aifPath=path.join(root,dir,name+'.aif');
 async function audit(tag){
   const report=path.join(parent,tag+'.json');
   const r=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root,'--json',report],{encoding:'utf8',timeout:30000});
   const k=JSON.parse(await readFile(report,'utf8')).kits[0];
   return {exit:r.status,verdict:k.verdict,profile:k.profile,audible:k.audible,coverValid:k.cover?.validImage,aif:k.aif,problems:k.problems};
 }
 await writeFile(aifPath,bytes);
 results.baseline=await audit('baseline');assert.equal(results.baseline.exit,0);
 // Same header, markers and length, but an entirely silent saved export.
 const silent=Buffer.from(bytes);
 for(let o=12;o+8<=silent.length;){const n=silent.readUInt32BE(o+4);if(silent.toString('ascii',o,o+4)==='SSND'){silent.fill(0,o+16,o+8+n);break;}o+=8+n+(n%2);}
 await writeFile(aifPath,silent);
 results.silentExport={...await audit('silent'),shaDifferent:sha(silent)!==sha(bytes)};
 assert.equal(results.silentExport.exit,0);
 // Invalid AIFC header (no compression metadata), prohibited target.
 const aifc=Buffer.from(bytes);aifc.write('AIFC',8);
 await writeFile(aifPath,aifc);
 results.aifc=await audit('aifc');assert.equal(results.aifc.exit,0);
 // PNG without IDAT is never decodable as an image despite complete chunks.
 await writeFile(aifPath,bytes);await writeFile(path.join(root,cover),Buffer.concat([pngHead,chunk('IHDR',ihdr),chunk('IEND',Buffer.alloc(0))]));
 results.pngNoPixels=await audit('png-no-idat');assert.equal(results.pngNoPixels.exit,0);
}finally{await rm(parent,{recursive:true,force:true});}
console.log(JSON.stringify(results,null,2));
