// @ts-nocheck -- observation for local combined PR12/13/14/15; no real media or device.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {encodeWav24,decodeWav,asAudioBuffer} from './wav-node.mts';
import {greenSounds,FIXTURE_RATE} from './kit-quali-fixtures.mts';
import {ROLE_PADS} from '../src/services/op1KitPlacement';
import {hydrateManifestEntries} from '../src/services/libraryManifest';
import {materializePack} from '../src/services/op1Pack';
import {readOp1PatchMeta} from '../src/services/hardware/op1og';
const parent=await mkdtemp(path.join(tmpdir(),'resonance-merge-contracts-'));
const results={};
const hash=b=>createHash('sha256').update(b).digest('hex');
const name='AZ_MERGE_KIT',dir='03_HARDWARE/OP-1_DRUM_PATCHES',cover=dir+'/covers/'+name+'.png';
const shaRows=[];
try {
 const root=path.join(parent,'library');
 await mkdir(path.join(root,dir,'covers'),{recursive:true});await mkdir(path.join(root,'01_ONE_SHOTS'),{recursive:true});
 const sounds=greenSounds();
 const pads=[];
 for(let i=0;i<24;i++){
   const source='01_ONE_SHOTS/pad-'+(i+1)+'.wav';
   const raw=encodeWav24([sounds[i]],FIXTURE_RATE);
   await writeFile(path.join(root,source),raw);
   pads.push({pad:i+1,source,gainDb:0,sourceSha256:hash(raw)});
   shaRows.push({path:'/01_ONE_SHOTS',fileName:path.basename(source),machine:{outputSha256:hash(raw)}});
 }
 const h=hydrateManifestEntries(shaRows);
 results.manifestIdentity={rows:shaRows.length,expectedHash:shaRows[0].machine.outputSha256,actualHash:h[0].sourceSha256??null,hashedRows:h.filter(s=>s.sourceSha256).length};
 assert.equal(results.manifestIdentity.hashedRows,0);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS3sAAAAASUVORK5CYII=','base64');
 await writeFile(path.join(root,cover),png);
 const pack={format:'resonance-op1-pack',version:2,name,target:'op-1-drum-24',createdAt:'2027-01-01T00:00:00Z',loudnessTargetLufs:-18,cover,convention:{rows:ROLE_PADS,evidence:{},notes:[]},pads};
 const packPath=path.join(root,dir,name+'.pack.json');
 await writeFile(path.join(root,dir,name+'.convention-pads.json'),JSON.stringify({kits:[{name,distinct:24,rows:ROLE_PADS}]}));
 async function audit(tag,obj){
   await writeFile(packPath,JSON.stringify(obj));
   const report=path.join(parent,tag+'.json');
   const r=spawnSync(process.execPath,['--import','tsx','tools/audit-kits-zones.mts',root,'--json',report],{encoding:'utf8',timeout:30000});
   const k=JSON.parse(await readFile(report,'utf8')).kits[0];
   return {exit:r.status,verdict:k.verdict,decodable:k.decodable,audible:k.audible,missing:k.problems.filter(s=>s.includes('source introuvable à la matérialisation')).length};
 }
 const legacy=await audit('legacy',{...pack,pads:pads.map(({sourceSha256,...p})=>p)});
 const hashed=await audit('hashed',pack);
 results.kitContract={legacy,hashed,allShaCorrect:true};
 assert.equal(legacy.exit,0);assert.equal(hashed.exit,2);assert.equal(hashed.missing,24);
 const create=(channels,n,sr)=>({numberOfChannels:channels,length:n,sampleRate:sr,duration:n/sr, data:Array.from({length:channels},()=>new Float32Array(n)),getChannelData(c){return this.data[c];}});
 const mat=await materializePack(pack,async rel=>asAudioBuffer(decodeWav(await readFile(path.join(root,rel)))),create,undefined,undefined,async rel=>hash(await readFile(path.join(root,rel))));
 assert.equal(mat.missing.length,0);
 const aif=await mat.aif.arrayBuffer();const meta=readOp1PatchMeta(aif);
 assert(meta.conforms);assert.equal(meta.sampleRate,44100);
 // Actual Electron IPC handlers with a stub Electron runtime and a synthetic OP-1-shaped directory.
 const fake=path.join(parent,'fake-device');
 await mkdir(path.join(fake,'drum','user'),{recursive:true});await mkdir(path.join(fake,'synth','user'),{recursive:true});
 const handlers=new Map();
 const electron={app:{setName(){},getPath(){return parent;},whenReady(){return new Promise(()=>{});},on(){}},BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{},ipcMain:{handle:(k,v)=>handlers.set(k,v)}};
 const file=path.resolve('desktop/main.cjs'),rq=createRequire(file);
 const env={require:n=>n==='electron'?electron:rq(n),__dirname:path.dirname(file),process,Buffer,console,setTimeout,clearTimeout,module:{exports:{}}};
 vm.runInNewContext(await readFile(file,'utf8')+'\nmodule.exports.setFixture=(device,library)=>{op1Root=device;currentRoot=library;};',env,{filename:file});
 env.module.exports.setFixture(fake,root);
 const call=(k,...args)=>handlers.get(k)(null,...args);
 const sent=await call('op1:sendPack',{fileName:name+'.aif',conventionName:name+'.json',aif,conventionJson:JSON.stringify(pack.convention),target:'op-1-original'});
 results.ipcDrum={conformantPCM:meta.conforms,sampleRate:meta.sampleRate,frames:meta.numFrames??null,error:sent.error??null,ok:sent.ok,written:await stat(path.join(fake,'drum','user',name+'.aif')).then(()=>true,()=>false)};
 assert.equal(sent.ok,false);assert.match(sent.error,/existsSync/);
 const preview=await call('tools:run','tri',{dryRun:true});
 results.dryRun={ok:preview.ok,error:preview.error};assert.equal(preview.ok,false);
}finally{await rm(parent,{recursive:true,force:true});}
console.log(JSON.stringify(results,null,2));
