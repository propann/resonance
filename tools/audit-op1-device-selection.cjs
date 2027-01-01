/** Audit 07: actual detection/storage handlers on artificial directories.
 * No disk scan, no external mount, no real device writes. */
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {createRequire}=require('node:module');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'resonance-op1-selection-'));
 try{
   const handlers=new Map();
   const electron={app:{setName(){},getPath(){return tmp;},whenReady(){return new Promise(()=>{});},on(){}},BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{},ipcMain:{handle:(k,v)=>handlers.set(k,v)}};
   const file=path.resolve('desktop/main.cjs'),rq=createRequire(file);
   const env={require:n=>n==='electron'?electron:rq(n),__dirname:path.dirname(file),process,Buffer,console,setTimeout,clearTimeout,module:{exports:{}}};
   const a=path.join(tmp,'directory-copy'),b=path.join(tmp,'disk-fixture'); 
   for(const root of [a,b]){await fs.mkdir(path.join(root,'drum','user'),{recursive:true});await fs.mkdir(path.join(root,'synth','user'),{recursive:true});}
   await fs.mkdir(path.join(a,'drum','other-bank'));
   await fs.writeFile(path.join(a,'drum','other-bank','nested.aif'),'fixture');
   await fs.writeFile(path.join(a,'synth','user','existing.aif'),'fixture');
   for(let i=0;i<34;i++)await fs.writeFile(path.join(a,'drum','user',`fixture-${i}.aif`),'fixture');
   vm.runInNewContext(await fs.readFile(file,'utf8')+'\nmodule.exports.setCandidates=(items)=>{op1CandidateRoots=()=>items;op1Root=null;};',env,{filename:file});
   env.module.exports.setCandidates([a,b]);
   const call=(k,...args)=>handlers.get(k)(null,...args);
   const detected=await call('op1:detect');const storage=await call('op1:storage');
   assert.equal(detected.root,a);assert.equal(detected.packs.length,34);assert.equal(storage.packs.length,34);
   assert.equal('candidates' in detected,false);assert.equal('model' in detected,false);assert.equal('firmware' in detected,false);
   assert.equal('samplerCount' in storage,false);assert.equal('drumCount' in storage,false);
   console.log(JSON.stringify({base:'bbd1e39',N81:{candidates:2,chosenFirstOrdinaryCopy:true,picker:false,model:false,firmware:false},N82:{directDrumEntries:34,nestedDrumEntriesOmitted:1,synthEntriesOmitted:1,profileCapacityExposed:false,totalBytesMeasured:storage.totalBytes!==null}},null,2));
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
