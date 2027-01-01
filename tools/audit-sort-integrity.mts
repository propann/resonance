/** Audit 04 — synthetic sentinels only, no user paths or physical devices.
 * Characterizes the pinned candidate defects. Fault shim only affects a new tmp tree. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {encodeWav24,decodeWav,asAudioBuffer} from './wav-node.mts';
import {readLibraryManifest} from '../src/services/localLibrary';
import {entryFromPath} from '../src/services/manifestRebuilder';
import {hydrateManifestEntries} from '../src/services/libraryManifest';
import {analyseBuffer} from '../src/services/analysisWorker';
import {calculateAudioMetrics, classifySample, detectLoopVsOneShot} from '../src/services/audioAnalyzer';
const base=await fs.mkdtemp(path.join(os.tmpdir(),'resonance-sort-audit-'));
const result:Record<string,unknown>={};
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const probe=(hz=70,rate=24000,dur=.12)=>Float32Array.from({length:Math.round(rate*dur)},(_,i)=>.25*Math.sin(2*Math.PI*hz*i/rate)*Math.exp(-i/(dur*rate*.5)));
const wav=(hz=70)=>encodeWav24([probe(hz)],24000);
const snapRel='_MANIFEST/resonance-library.json', logRel='_MANIFEST/resonance-library.journal.ndjson';
async function put(root:string,rel:string,bytes:Buffer|string){const p=path.join(root,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,bytes);return p;}
async function mk(name:string){const root=path.join(base,name);await fs.mkdir(root);return root;}
async function snap(root:string,samples:unknown[]){return put(root,snapRel,JSON.stringify({samples}));}
async function journal(root:string){return (await fs.readFile(path.join(root,logRel),'utf8')).trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));}
async function exists(p:string){return fs.stat(p).then(()=>true,()=>false);}
function run(root:string,args:string[]=[],tool='machine-tri',shim?:string,env:Record<string,string>={}){return spawnSync(process.execPath,['--import','tsx',...(shim?['--import',pathToFileURL(shim).href]:[]),`tools/${tool}.mts`,root,...args],{encoding:'utf8',timeout:15000,env:{...process.env,...env}});}
const target=(row:{path:string,fileName:string})=>`${row.path.replace(/^\//,'')}/${row.fileName}`;
try {
 // N27: real measurements and channel count disappear on hydration; unknown rate fabricated.
 const h=hydrateManifestEntries([{path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'AZ_Kick_probe.wav',channels:1,bitDepth:16,sampleRate:24000,peakDb:-6,rmsDb:-15,lufs:-17,favorite:true,rating:5},{fileName:'unknown.wav'}]);
 result.N27={known:{channels:h[0].channels,peak:h[0].peakDb,lufs:h[0].lufs,available:h[0].measurementsAvailable,favorite:h[0].favorite,rating:h[0].rating},unknown:{rate:h[1].sampleRate,depth:h[1].bitDepth,channels:h[1].channels}};assert.equal(h[0].channels,2);assert.equal(h[0].lufs,0);assert.equal(h[1].sampleRate,48000);
 // N28: rebuild enumerates inbox but excludes legitimate hardware patch records.
 const r28=await mk('scope');await put(r28,'03_HARDWARE/OP-1_DRUM_PATCHES/old.aif','FIXTURE');await put(r28,'00_RECEPTION/incoming.wav',wav());await put(r28,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_existing.wav',wav());
 await snap(r28,[{path:'/03_HARDWARE/OP-1_DRUM_PATCHES',fileName:'old.aif',type:'multi-sound'},{path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'AZ_Kick_existing.wav',type:'kick'}]);
 const c28=run(r28,['--rebuild-manifest']);const rows28=JSON.parse(await fs.readFile(path.join(r28,snapRel),'utf8')).samples;result.N28={exit:c28.status,paths:rows28.map(target),hardwareStillOnDisk:await exists(path.join(r28,'03_HARDWARE/OP-1_DRUM_PATCHES/old.aif'))};assert.equal(c28.status,0);assert(!rows28.some((x:{fileName:string})=>x.fileName==='old.aif'));assert(rows28.some((x:{fileName:string})=>x.fileName==='incoming.wav'));
 // N29: canonical filename and directory suffice to skip an invalid file, return zero.
 const r29=await mk('canonical');const malformed=await put(r29,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_broken.wav','INVALID WAV');const c29=run(r29,['--apply']);result.N29={exit:c29.status,sourceStillThere:await exists(malformed),journalExists:await exists(path.join(r29,logRel)),report:c29.stdout.split('\n').filter(s=>/sons|traités|WAV/.test(s)).slice(0,5)};assert.equal(c29.status,0);assert.equal(await exists(path.join(r29,logRel)),false);
 // N30: move/re-encode an indexed file; append does not tombstone old path.
 const r30=await mk('ghost');const oldRel='01_ONE_SHOTS/05_FX_TEXTURES/Kick_probe.wav';const old=await put(r30,oldRel,wav());await snap(r30,[{path:'/01_ONE_SHOTS/05_FX_TEXTURES',fileName:'Kick_probe.wav',type:'kick',favorite:true,rating:5,notes:'Fixture metadata'}]);
 const c30=run(r30,['--apply']);const j30=await journal(r30);const s30=JSON.parse(await fs.readFile(path.join(r30,snapRel),'utf8')).samples;result.N30={exit:c30.status,oldExists:await exists(old),snapshotEntries:s30.length,journalEntries:j30.length,newPath:target(j30[0]),ratingPreserved:j30[0].rating??null,notesPreserved:j30[0].notes??null};assert.equal(c30.status,0);assert.equal(await exists(old),false);assert.equal(s30.length+j30.length,2);assert.equal(j30[0].rating,undefined);
 // N31: valid JSON but not a samples-array is accepted by APPLY.
 const r31=await mk('invalid-schema');const src31=await put(r31,'00_RECEPTION/Kick_probe.wav',wav());await put(r31,snapRel,JSON.stringify({samples:{bad:true}}));const c31=run(r31,['--apply']);result.N31={exit:c31.status,sourceExists:await exists(src31),invalidSnapshotStillPresent:!Array.isArray(JSON.parse(await fs.readFile(path.join(r31,snapRel),'utf8')).samples),journalEntries:(await journal(r31)).length};assert.equal(c31.status,0);assert.equal(await exists(src31),false);
 // N32: standard RIFF ancillary chunks disappear, source unlinked.
 const r32=await mk('chunks');const start=wav();const tag=Buffer.alloc(24);tag.write('LIST',0);tag.writeUInt32LE(16,4);tag.write('INFO',8);tag.write('INAM',12);tag.writeUInt32LE(4,16);tag.write('AUDT',20);const original=Buffer.concat([start,tag]);original.writeUInt32LE(original.length-8,4);const src32=await put(r32,'00_RECEPTION/Kick_probe.wav',original);const c32=run(r32,['--apply']);const j32=(await journal(r32))[0];const out32=await fs.readFile(path.join(r32,target(j32)));result.N32={exit:c32.status,sourceExists:await exists(src32),originalLIST:original.includes(Buffer.from('LIST')),outputLIST:out32.includes(Buffer.from('LIST')),metadataSentinelRetained:out32.includes(Buffer.from('AUDT'))};assert.equal(c32.status,0);assert.equal(await exists(src32),false);assert(!out32.includes(Buffer.from('AUDT')));
 // N33: corrupt fmt metadata still accepted by node codec.
 const bad=Buffer.from(wav());bad.writeUInt16LE(1,32);bad.writeUInt32LE(1,28);const d33=decodeWav(bad);result.N33={accepted:!!d33,blockAlign:bad.readUInt16LE(32),expectedAlign:3,byteRate:bad.readUInt32LE(28),expectedRate:72000};assert(d33);
 // N34: false substring loop and invented bar count.
 const probeBuf=asAudioBuffer(decodeWav(wav())!);const sys=detectLoopVsOneShot(probeBuf,'system_alert.wav');const breakfast=detectLoopVsOneShot(probeBuf,'breakfast_hit.wav');result.N34={duration:probeBuf.duration,system:sys,breakfast};assert.equal(sys.isLoop,true);assert.equal(sys.loopBars,1);assert.equal(breakfast.isLoop,true);
 // N35: browser-facing worker reports a silent sound as high-confidence and assigns a key.
 const silent=analyseBuffer({id:1,channels:[new Float32Array(7200)],sampleRate:24000,name:'AUDIT_silence.wav',index:1});result.N35={peak:silent.metrics.peakDb,type:silent.classification.type,confidence:silent.classification.acousticConfidence,key:silent.pitchKey};assert.equal(silent.metrics.peakDb,-96);assert(silent.pitchKey?.keyString);
 // N36: sample-rate dependent pseudo-centroid and family for the same test tone.
 const a=asAudioBuffer({channels:[probe(8000,24000,.3)],sampleRate:24000,bitDepth:24,codec:1});const b=asAudioBuffer({channels:[probe(8000,96000,.3)],sampleRate:96000,bitDepth:24,codec:1});const ma=calculateAudioMetrics(a),mb=calculateAudioMetrics(b);result.N36={frequency:8000,at24k:{centroid:ma.spectralCentroid,type:classifySample(a,'fixture.wav',ma,0).type},at96k:{centroid:mb.spectralCentroid,type:classifySample(b,'fixture.wav',mb,0).type}};assert(Math.abs(ma.spectralCentroid-mb.spectralCentroid)>1000);
 // N37: verifier follows intermediate directory symlink, only between our two temporary fixtures.
 const r37=await mk('verifier-root'),other=await mk('fake-sibling');await put(other,'01_DRUMS/01_KICKS/AZ_Kick_external.wav',wav());await fs.symlink(other,path.join(r37,'01_ONE_SHOTS'),'dir');const c37=run(r37,[],'verifier-tri');result.N37={exit:c37.status,examinedOutsideSelectedFixture:c37.stdout.includes('total : 1')};assert.equal(c37.status,0);assert(c37.stdout.includes('total : 1'));
 // N38: verifier ignores the output hash in the journal and approves changed bytes.
 const r38=await mk('verify-hash');await put(r38,'00_RECEPTION/Kick_probe.wav',wav());assert.equal(run(r38,['--apply']).status,0);const j38=(await journal(r38))[0];const file38=path.join(r38,target(j38));await fs.writeFile(file38,wav(110));const c38=run(r38,[],'verifier-tri');const now38=hash(await fs.readFile(file38));result.N38={exit:c38.status,hashMatches:now38===j38.machine.outputSha256,total:c38.stdout.split('\n').find(l=>l.startsWith('total :'))};assert.equal(c38.status,0);assert.notEqual(now38,j38.machine.outputSha256);
 // N39: dry-run proposes the same destination twice for distinct files, apply uses suffix.
 const r39=await mk('collision');await put(r39,'00_RECEPTION/A/Kick_probe.wav',wav(70));await put(r39,'00_RECEPTION/B/Kick_probe.wav',wav(90));const c39a=run(r39);const c39b=run(r39,['--apply']);result.N39={dryExit:c39a.status,applyExit:c39b.status,planned:c39a.stdout.split('\n').filter(l=>l.includes('Kick_probe.wav  →')),actual:(await journal(r39)).map(x=>x.fileName)};assert.equal(c39a.status,0);assert.equal(c39b.status,0);assert.equal(new Set((await journal(r39)).map(x=>x.fileName)).size,2); assert.equal(new Set((result.N39 as {planned:string[]}).planned).size,1); assert.equal((result.N39 as {planned:string[]}).planned.length,2);
 // Positive control: injected refusal to remove the source after journal commit is recoverable without data loss.
 const r40=await mk('fault');const f40=await put(r40,'00_RECEPTION/Kick_probe.wav',wav());const sha40=hash(await fs.readFile(f40));const shim=path.join(base,'fault.mjs');await fs.writeFile(shim,`import fs from 'node:fs/promises'; const prev=fs.unlink; fs.unlink=async(p,...args)=>String(p)===process.env.AUDIT_ONLY_PATH?Promise.reject(Object.assign(new Error('fixture unlink refused'),{code:'EACCES'})):prev(p,...args);`);
 const c40=run(r40,['--apply'],'machine-tri',shim,{AUDIT_ONLY_PATH:f40});const j40=(await journal(r40))[0];const replay40=run(r40,['--apply']);result.control={firstExit:c40.status,replayExit:replay40.status,sourceIntact:hash(await fs.readFile(f40))===sha40,outputIntact:hash(await fs.readFile(path.join(r40,target(j40))))===j40.machine.outputSha256,duplicatesRefused:replay40.stdout.includes('Doublon SHA-256'),lockReleased:!await exists(path.join(r40,'_MANIFEST/.machine-tri.lock'))};assert.equal(c40.status,1);assert.equal(replay40.status,1);assert((result.control as {sourceIntact:boolean}).sourceIntact);
 // N40: simulate abrupt process exit at opening a journal, after destination fsync.
 const r41=await mk('interrupted-publication');const source41=await put(r41,'00_RECEPTION/Kick_probe.wav',wav(70));const digest41=hash(await fs.readFile(source41));
 const crash=path.join(base,'crash.mjs');await fs.writeFile(crash,`import fs from 'node:fs/promises'; const prev=fs.open; fs.open=async(p,...args)=>String(p)===process.env.AUDIT_ONLY_PATH?process.exit(77):prev(p,...args);`);
 const c41=run(r41,['--apply'],'machine-tri',crash,{AUDIT_ONLY_PATH:path.join(r41,logRel)});
 const lock41=path.join(r41,'_MANIFEST/.machine-tri.lock');const target41=path.join(r41,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_Kick_probe.wav');
 const lockPresent=await exists(lock41),orphanPresent=await exists(target41);assert.equal(c41.status,77);assert(lockPresent);assert(orphanPresent);
 // The child has exited; remove ONLY its stale lock in this newly created fixture.
 const refuseLocked=run(r41,['--apply']);assert.notEqual(refuseLocked.status,0);await fs.unlink(lock41);
 const replay41=run(r41,['--apply']);result.N40={interruptedExit:c41.status,lockPresent,lockedReplayExit:refuseLocked.status,orphanPresent,sourceIntact:hash(await fs.readFile(source41))===digest41,replayedExit:replay41.status,replayedNumericDuplicate:replay41.stdout.includes('Doublon numérique'),journalExists:await exists(path.join(r41,logRel))};assert.equal(replay41.status,1);assert.equal(await exists(path.join(r41,logRel)),false);
 // N41: interruption after snapshot publication but before journal retirement;
 // replay of a stale row reintroduces an orphan (the app keys snapshot+journal).
 const r42=await mk('compaction-fault');await put(r42,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_existing.wav',wav());await snap(r42,[]);
 const stale={path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'AZ_Kick_deleted.wav',type:'kick'};await put(r42,logRel,JSON.stringify(stale)+'\n');
 const rmShim=path.join(base,'rm-fault.mjs');await fs.writeFile(rmShim,`import fs from 'node:fs/promises';const prev=fs.rm;fs.rm=async(p,...args)=>String(p)===process.env.AUDIT_ONLY_PATH?process.exit(78):prev(p,...args);`);
 const c42=run(r42,['--rebuild-manifest'],'machine-tri',rmShim,{AUDIT_ONLY_PATH:path.join(r42,logRel)});
 const fresh42=JSON.parse(await fs.readFile(path.join(r42,snapRel),'utf8')).samples;const leftover42=await journal(r42);Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{
   stat:async(rel:string)=>{const st=await fs.stat(path.join(r42,rel)).catch(()=>null);return {exists:!!st,isFile:!!st?.isFile(),isDir:!!st?.isDirectory(),size:st?.size??0,mtimeMs:st?.mtimeMs??0};},
   readFile:async(rel:string)=>{const b=await fs.readFile(path.join(r42,rel));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}
 }}}); const mergedApp=await readLibraryManifest(r42); const merged42=new Map(mergedApp.map(x=>[target(x as {path:string,fileName:string}),x]));
 result.N41={interruptedExit:c42.status,snapshot:fresh42.map(target),oldJournal:leftover42.map(target),merged:[...merged42.keys()],ghostPresent:merged42.has(target(stale)),appReaderUsed:true,lockPresent:await exists(path.join(r42,'_MANIFEST/.machine-tri.lock'))};assert.equal(c42.status,78);assert(merged42.has(target(stale)));
 // N42: quality verifier declares success with a level outside target and NOT peak limited.
 result.N42={exit:c38.status,underGainReported:c38.stdout.includes('sous-gain 1/1'),peakLimited:c38.stdout.includes('plafonnés TP 1/1')};assert.equal(c38.status,0);assert((result.N42 as {underGainReported:boolean}).underGainReported);
 // N43: filename can determine incompatible acoustic verdicts for identical PCM with 0.97 confidence.
 const same=asAudioBuffer(decodeWav(wav(70))!);const m=calculateAudioMetrics(same);const va=classifySample(same,'AZ_Kick_Probe.wav',m,0),vb=classifySample(same,'AZ_Vocal_Probe.wav',m,0);result.N43={sameSignal:true,a:{type:va.type,confidence:va.acousticConfidence,details:va.acousticDetails},b:{type:vb.type,confidence:vb.acousticConfidence,details:vb.acousticDetails}};assert.equal(va.type,'kick');assert.equal(vb.type,'vocal');assert.equal(vb.acousticConfidence,.97);
 // N44: manifest reconstruction promotes a take number to measured-looking BPM and guesses codec.
 const rebuilt=entryFromPath('01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_Variant_99.wav');const mp3=entryFromPath('01_ONE_SHOTS/05_FX_TEXTURES/AZ_Fx_Test.mp3');result.N44={oneShotTakeNumber:99,reconstructedBpm:rebuilt.bpm,formatForMp3:mp3.format};assert.equal(rebuilt.bpm,99);assert.equal(mp3.format,'wav');
 // N45: writer and verifier disagree about a declared drum loop with a vendor token VocalPack.
 const r45=await mk('family-disagreement');await put(r45,'00_RECEPTION/AZ_Kick_VocalPack_Loop.wav',wav(70));const written45=run(r45,['--apply']);const j45=(await journal(r45))[0];const checked45=run(r45,[],'verifier-tri');result.N45={writerExit:written45.status,type:j45.type,category:j45.category,destination:j45.path,verifierExit:checked45.status};assert.equal(written45.status,0);assert.equal(j45.type,'kick');assert(j45.path.includes('03_VOCAL_LOOPS'));assert.equal(checked45.status,1);
 // N46: constant offset has no AC signal, but peak-based validity accepts it and removes the source.
 const r46=await mk('dc-only');const dc=new Float32Array(4800).fill(.1);const src46=await put(r46,'00_RECEPTION/Kick_DC.wav',encodeWav24([dc],24000));const c46=run(r46,['--apply']);const j46=(await journal(r46))[0];const dw=decodeWav(await fs.readFile(path.join(r46,target(j46))))!;const min=dw.channels[0].reduce((x,v)=>Math.min(x,v),Infinity),max=dw.channels[0].reduce((x,v)=>Math.max(x,v),-Infinity);const cv46=run(r46,[],'verifier-tri');result.N46={writerExit:c46.status,type:j46.type,sourceExists:await exists(src46),dcOutputMin:min,dcOutputMax:max,acRange:max-min,verifierExit:cv46.status};assert.equal(c46.status,0);assert.equal(cv46.status,0);assert.equal(max,min);assert.equal(await exists(src46),false);
 console.log(JSON.stringify(result,null,2));
} finally {await fs.rm(base,{recursive:true,force:true});}
