// @ts-nocheck -- observations sur bae9617
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {encodeWav24} from './wav-node.mts';
import {readLibraryManifest} from '../src/services/localLibrary';
const base=await fs.mkdtemp(path.join(tmpdir(),'resonance-vibe1-reprise-'));
const runtime=['--import',process.env.AUDIT_NODE_LOADER||'tsx'];
const results={};
const sha=b=>createHash('sha256').update(b).digest('hex');
const makeWav=hz=>encodeWav24([Float32Array.from({length:2880},(_,i)=>.25*Math.sin(2*Math.PI*hz*i/24000)*Math.exp(-i/1440))],24000);
const snap='_MANIFEST/resonance-library.json', log='_MANIFEST/resonance-library.journal.ndjson', lock='_MANIFEST/.machine-tri.lock';
const exists=p=>fs.stat(p).then(()=>true,()=>false);
async function put(root,rel,content){const p=path.join(root,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,content);return p;}
async function mk(n){const p=path.join(base,n);await fs.mkdir(p);return p;}
function run(root,args=[],tool='machine-tri',shim,env={}){
 return spawnSync(process.execPath,[...runtime,...(shim?['--import',shim]:[]),'tools/'+tool+'.mts',root,...args],{encoding:'utf8',timeout:30000,env:{...process.env,...env}});
}
try{
 const r40=await mk('before-journal');const src=await put(r40,'00_RECEPTION/Kick_probe.wav',makeWav(70));
 const digest=sha(await fs.readFile(src));
 const shim=await put(base,'stop-before-journal.mjs',"import fs from 'node:fs/promises';const prev=fs.open;fs.open=async(p,...args)=>String(p)===process.env.AUDIT_ONLY_PATH?process.exit(77):prev(p,...args); import {syncBuiltinESMExports} from 'node:module';syncBuiltinESMExports();");
 const c=run(r40,['--apply'],'machine-tri',shim,{AUDIT_ONLY_PATH:path.join(r40,log)});
 const target=path.join(r40,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_Kick_probe.wav');
 const locked=run(r40,['--apply']);
 if(c.status!==77)console.error(c.stdout,c.stderr);assert.equal(c.status,77);assert(await exists(path.join(r40,lock)));assert(await exists(target));
 // Only remove stale lock of this exited synthetic child, never auto-recovery on real stock.
 await fs.unlink(path.join(r40,lock));const replay=run(r40,['--apply']);
 results.N40={interruptedExit:c.status,lockedReplayExit:locked.status,orphanExists:await exists(target),sourceIntact:sha(await fs.readFile(src))===digest,replayExit:replay.status,numericDuplicate:replay.stdout.includes('Doublon numérique'),journalExists:await exists(path.join(r40,log))};
 assert.equal(replay.status,1);assert.equal(results.N40.journalExists,false);
 const r41=await mk('after-snapshot');await put(r41,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_existing.wav',makeWav(70));await put(r41,snap,JSON.stringify({samples:[]}));
 const stale={path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'AZ_Kick_deleted.wav',type:'kick'};
 await put(r41,log,JSON.stringify(stale)+'\n');
 const shim2=await put(base,'stop-before-journal-retirement.mjs',"import fs from 'node:fs/promises';const prev=fs.rm;fs.rm=async(p,...args)=>String(p)===process.env.AUDIT_ONLY_PATH?process.exit(78):prev(p,...args); import {syncBuiltinESMExports} from 'node:module';syncBuiltinESMExports();");
 const c2=run(r41,['--rebuild-manifest'],'machine-tri',shim2,{AUDIT_ONLY_PATH:path.join(r41,log)});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{resonanceFS:{
 stat:async rel=>{const s=await fs.stat(path.join(r41,rel)).catch(()=>null);return {exists:!!s,isFile:!!s?.isFile(),isDir:!!s?.isDirectory(),size:s?.size??0,mtimeMs:s?.mtimeMs??0};},
 readFile:async rel=>{const b=await fs.readFile(path.join(r41,rel));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);}
 }}});
 const merged=await readLibraryManifest(r41);
 results.N41={interruptedExit:c2.status,merged:merged.map(x=>x.fileName),ghostPresent:merged.some(x=>x.fileName===stale.fileName),snapshotEntries:JSON.parse(await fs.readFile(path.join(r41,snap),'utf8')).samples.map(x=>x.fileName),lockPresent:await exists(path.join(r41,lock))};
 assert.equal(c2.status,78);assert.equal(results.N41.ghostPresent,true);
 const r38=await mk('verify-hash');await put(r38,'00_RECEPTION/Kick_probe.wav',makeWav(70));
 assert.equal(run(r38,['--apply']).status,0);
 const j=JSON.parse((await fs.readFile(path.join(r38,log),'utf8')).trim());
 const out=path.join(r38,j.path.replace(/^\//,''),j.fileName);
 await fs.writeFile(out,makeWav(110));
 const v=run(r38,[],'verifier-tri');
 results.N38={changedHash:sha(await fs.readFile(out))!==j.machine.outputSha256,exit:v.status,hashCheck:v.stdout.split('\n').filter(l=>/SHA|empreinte/i.test(l)).map(l=>l.replaceAll(base,'<tmp>'))};
 assert.equal(results.N38.changedHash,true);assert.notEqual(v.status,0);
 // N38: the hash gate covers sampled files only, not the entire manifest.
 const r38b=await mk('verify-hash-sampled');
 const firstRel='01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_A.wav', secondRel='01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_B.wav';
 const canonical=await fs.readFile(target);
 await put(r38b,firstRel,canonical);
 await put(r38b,secondRel,makeWav(110));
 const entry=(rel)=>({path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:path.basename(rel),machine:{outputSha256:sha(canonical)}});
 await put(r38b,snap,JSON.stringify({samples:[entry(firstRel),entry(secondRel)]}));
 const sample=run(r38b,['--per-family','1'],'verifier-tri');
 results.N38Sampled={exit:sample.status,secondHashWrong:sha(await fs.readFile(path.join(r38b,secondRel)))!==sha(canonical),hashCheck:sample.stdout.split('\n').filter(l=>/cohérence stock/.test(l))};
 assert.equal(sample.status,0);
 const r28=await mk('rebuild-scope');
 await put(r28,'00_RECEPTION/incoming.wav',makeWav(70));
 await put(r28,'01_ONE_SHOTS/01_DRUMS/01_KICKS/AZ_Kick_exists.wav',canonical);
 const c28=run(r28,['--rebuild-manifest']);
 const rows=JSON.parse(await fs.readFile(path.join(r28,snap),'utf8')).samples;
 results.N28={exit:c28.status,paths:rows.map(x=>x.path+'/'+x.fileName)};
 assert(rows.some(x=>x.fileName==='incoming.wav'));
 // Ancestor symlink: lstat of the final nested directory reports a real directory.
 const r37=await mk('root-link'),outside=await mk('outside-link');
 await put(outside,'01_DRUMS/01_KICKS/AZ_Kick_external.wav',makeWav(70));await fs.symlink(outside,path.join(r37,'01_ONE_SHOTS'),'dir');
 const vr=run(r37,[],'verifier-tri');results.N37={exit:vr.status,examinedOutside:vr.stdout.includes('total : 1')};
 assert.equal(results.N37.examinedOutside,true);
}finally{await fs.rm(base,{recursive:true,force:true});}
console.log(JSON.stringify(results,null,2));
