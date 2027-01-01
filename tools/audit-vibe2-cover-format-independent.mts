// @ts-nocheck -- observation sur ad12bed, fixtures synthétiques uniquement.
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
const parent=await mkdtemp(path.join(tmpdir(),'resonance-vibe2-cover-'));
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
 // Genuine baseline. Now change only cover bytes, no audio change.
 const validCover=spawnSync(process.env.PYTHON || 'python',['-c','from PIL import Image;import sys;im=Image.open(sys.argv[1]);im.verify();im=Image.open(sys.argv[1]);im.load()',path.join(root,cover)],{encoding:'utf8'});
 assert.equal(validCover.status,0,'Pillow requis, baseline valide');
 results.baseline.referenceDecoderExit=validCover.status;
 const realCover=dir+'/covers/'+name+'.jpg';
 const image=path.join(root,realCover);
 pack.cover=realCover;
 await writeFile(path.join(root,dir,name+'.pack.json'),JSON.stringify(pack));
 for (const [tag,fmt] of [['gifAsJPG','GIF'],['tiffAsJPG','TIFF']]) {
   const create=spawnSync(process.env.PYTHON || 'python',['-c','from PIL import Image;import sys;im=Image.new("RGB",(32,32),(62,104,219));im.save(sys.argv[1],format=sys.argv[2])',image,fmt],{encoding:'utf8'});
   assert.equal(create.status,0,create.stderr);
   results[tag]=await audit(tag);
 }
 await writeFile(image,'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#1155aa"/></svg>');
 results.svgAsJPG=await audit('svgAsJPG');
 pack.cover=cover;
 await writeFile(path.join(root,dir,name+'.pack.json'),JSON.stringify(pack));
 const fakeWebp=Buffer.alloc(30);fakeWebp.write('RIFF',0);fakeWebp.writeUInt32LE(22,4);fakeWebp.write('WEBPVP8X',8);fakeWebp.writeUInt32LE(10,16);
 const fakeJpeg=Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex');
 const invalidCrc=Buffer.from(validPng);invalidCrc[29]^=0xff; // IHDR checksum
 for(const [tag,data] of Object.entries({fakeWebp,fakeJpeg,invalidCrc})){
   const image=path.join(parent,tag+'.img');
   await writeFile(image,data);
   const decoder=spawnSync(process.env.PYTHON || 'python',['-c','from PIL import Image;import sys;im=Image.open(sys.argv[1]);im.verify();im=Image.open(sys.argv[1]);im.load()',image],{encoding:'utf8'});
   await writeFile(path.join(root,cover),data);
   results[tag]={...await audit(tag),referenceDecoderExit:decoder.status}; assert.equal(decoder.status,1);assert.equal(results[tag].coverValid,false);assert.equal(results[tag].exit,2);
 }
}finally{await rm(parent,{recursive:true,force:true});}
console.log(JSON.stringify(results,null,2));
