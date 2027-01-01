/** AUDIT 05 — real IPC handlers in VM, artificial roots and process/port boundaries.
 * No arguments, device scanning, external root or personal data. All mutations
 * are bounded to one fresh temporary fixture. Assertions record old defects. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {createRequire} = require('node:module');
const {EventEmitter}=require('node:events');
(async()=>{
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'resonance-desktop-audit-'));
 const result={};
 try {
  const handlers=new Map(),configDir=path.join(tmp,'config'),cfg=path.join(configDir,'resonance-config.json');await fs.mkdir(configDir);
  const rootA=path.join(tmp,'libraryA'),rootB=path.join(tmp,'libraryB');await fs.mkdir(rootA);await fs.mkdir(rootB);
  const children=[];let failConfig=false,failUnlockPath='';
  const fsProxy={...fs,writeFile:async(p,...args)=>{if(failConfig&&String(p)===cfg+'.tmp')throw Error('fixture write failure');return fs.writeFile(p,...args);},unlink:async(p,...args)=>{if(failUnlockPath===String(p))throw Object.assign(Error('fixture unlink refused'),{code:'EACCES'});return fs.unlink(p,...args);}};
  const fakeSpawn=()=>{const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{child.killed=true;return true;};children.push(child);return child;};
  const electron={app:{setName(){},getPath(){return configDir;},whenReady(){return new Promise(()=>{});},on(){}},BrowserWindow:{},Menu:{setApplicationMenu(){}},dialog:{},ipcMain:{handle:(k,v)=>handlers.set(k,v)}};
  const file=path.resolve('desktop/main.cjs'),rq=createRequire(file),source=await fs.readFile(file,'utf8');const log=[];
  const ctx={require:name=>name==='electron'?electron:name==='node:fs/promises'?fsProxy:name==='child_process'?{spawn:fakeSpawn}:rq(name),__dirname:path.dirname(file),process,Buffer,console:{...console,error:(...args)=>log.push(String(args[0]))},setTimeout,clearTimeout,module:{exports:{}}};
  vm.runInNewContext(source+'\nmodule.exports.auditSetDevice=(root)=>{op1Root=root;op1CandidateRoots=()=>[];};module.exports.auditSetWindow=()=>{mainWindow={};};',ctx,{filename:file});
  const call=(name,...args)=>handlers.get(name)(null,...args);await call('fs:setRoot',rootA);
  // N47: restoration accepts an ordinary file as a library root.
  const fileRoot=path.join(tmp,'not-a-directory');await fs.writeFile(fileRoot,'FIXTURE');const selected=await call('fs:setRoot',fileRoot);result.N47={fileAccepted:selected===fileRoot,isDirectory:(await fs.stat(fileRoot)).isDirectory()};assert.equal(selected,fileRoot);await call('fs:setRoot',rootA);
  // N48: target once expected to be audio is now a directory; recursive remove eats nested sentinel.
  const changed=path.join(rootA,'formerly.wav');await fs.mkdir(changed);await fs.writeFile(path.join(changed,'UNRELATED'),'fixture');const removed=await call('fs:remove','formerly.wav',rootA);
  result.N48={returned:removed,targetDirectoryRetained:await fs.stat(changed).then(()=>true,()=>false)};assert.equal(removed,true);assert.equal(result.N48.targetDirectoryRetained,false);
  // N49/N51: owning a lease does not constrain calls to generic writers; actual lock is empty.
  const token=await call('fs:lockLibraryMutation',rootA);const lockPath=path.join(rootA,'_MANIFEST/.machine-tri.lock');const lockBytes=(await fs.stat(lockPath)).size;
  const write=await call('fs:writeFile','other.txt',Buffer.from('fixture'),rootA);result.N49={writeWithoutLeaseToken:write,leaseStillPresent:await fs.stat(lockPath).then(()=>true,()=>false)};
  result.N51={lockBytes};assert.equal(write,true);assert.equal(lockBytes,0);await call('fs:unlockLibraryMutation',token);
  // N50: corrupt main config overwrites good backup before failed publication.
  await fs.writeFile(cfg,'{');await fs.writeFile(cfg+'.bak',JSON.stringify({auditSentinel:'survived'}));assert.equal(await call('cfg:get','auditSentinel'),'survived');failConfig=true;
  const configSuccess=await call('cfg:set','auditSetting','new');failConfig=false;
  const after=await call('cfg:get','auditSentinel');result.N50={reportedSuccess:configSuccess,goodBackupLost:after===null,backupBytes:await fs.readFile(cfg+'.bak','utf8')};assert.equal(configSuccess,true);assert.equal(after,null);
  await fs.writeFile(cfg,'{}');await fs.writeFile(cfg+'.bak','{}');
  // S04 previously static: the actual preload drops options.
  const apis={},invocations=[];const preload=await fs.readFile(path.join(path.dirname(file),'preload.cjs'),'utf8');
  vm.runInNewContext(preload,{require:()=>({contextBridge:{exposeInMainWorld:(k,v)=>{apis[k]=v;}},ipcRenderer:{invoke:(...args)=>{invocations.push(args);return Promise.resolve([]);}}})});
  await apis.resonanceFS.readDir('fixture',{stats:false});result.S04={sent:invocations[0],statsOptionForwarded:invocations[0].length===3};assert.equal(invocations[0].length,2);
  // N52: file head API silently follows changed library, even if caller supplies prior root.
  await fs.writeFile(path.join(rootA,'same.wav'),'AAA');await fs.writeFile(path.join(rootB,'same.wav'),'BBB');await call('fs:setRoot',rootB);
  const head=await call('fs:readFilePart','same.wav',0,3,rootA);result.N52={expectedRoot:'A',actual:Buffer.from(head).toString('utf8')};assert.equal(result.N52.actual,'BBB');await call('fs:setRoot',rootA);
  // N53: device root path still exists but shape no longer valid. Candidate discovery is mocked out.
  const fakeDev=path.join(tmp,'fake-device');await fs.mkdir(fakeDev);ctx.module.exports.auditSetDevice(fakeDev);const detected=await call('op1:detect');const storage=await call('op1:storage');
  result.N53={detectClaimsRoot:!!detected.root,storageClaimsRoot:!!storage.root};assert.equal(!!detected.root,true);assert.equal(!!storage.root,false);
  // S06/N54: stop clears registration immediately, older close deletes newer same-id process.
  const a=await call('tools:run','verifier');await call('tools:stop');const b=await call('tools:run','verifier');children[0].emit('close',null);
  result.N54={firstRun:a.ok,secondRun:b.ok,firstKillRequested:children[0].killed,statusAfterOldClose:(await call('tools:status')).length,secondStillOpen:!children[1].killed};assert.equal(a.ok,true);assert.equal(b.ok,true);assert.equal(result.N54.statusAfterOldClose,0);children[1].emit('close',0);
  // N55: dangling symlink outside selected root, but still INSIDE temporary test sandbox.
  const sentinel=path.join(tmp,'outside-fixture','new.txt');await fs.mkdir(path.dirname(sentinel));await fs.symlink(sentinel,path.join(rootA,'dangling-link'));
  const writeOutside=await call('fs:writeFile','dangling-link',Buffer.from('TEST_ONLY'),rootA);result.N55={returned:writeOutside,siblingSentinelCreated:await fs.stat(sentinel).then(()=>true,()=>false)};assert.equal(result.N55.siblingSentinelCreated,true);
  // N56: root itself accepted as a recursive delete target (fixture only).
  const emptyTestRoot=path.join(tmp,'delete-root');await fs.mkdir(emptyTestRoot);await fs.writeFile(path.join(emptyTestRoot,'KEEP'),'fixture');await call('fs:setRoot',emptyTestRoot);
  const r56=await call('fs:remove','.',emptyTestRoot);result.N56={returned:r56,rootRetained:await fs.stat(emptyTestRoot).then(()=>true,()=>false)};assert.equal(result.N56.rootRetained,false);await call('fs:setRoot',rootA);
  // N58: root changes while an artificial cover picker is pending.
  const coverSource=path.join(tmp,'fixture-cover.png');await fs.writeFile(coverSource,'COVER_FIXTURE');ctx.module.exports.auditSetWindow();let pick;electron.dialog.showOpenDialog=()=>new Promise(resolve=>{pick=resolve;});await call('fs:setRoot',rootA);const imported=call('fs:importAsset','covers','fixture');await call('fs:setRoot',rootB);pick({canceled:false,filePaths:[coverSource]});const cover=await imported;result.N58={reported:cover.ok,inA:await fs.stat(path.join(rootA,'covers/fixture.png')).then(()=>true,()=>false),inB:await fs.stat(path.join(rootB,'covers/fixture.png')).then(()=>true,()=>false)};assert.equal(cover.ok,true);assert.equal(result.N58.inA,false);assert.equal(result.N58.inB,true);await call('fs:setRoot',rootA);
  // N57: a failed unlock leaves the in-process lease active, even if stale file later cleared.
  const lock=await call('fs:lockLibraryMutation',rootA);failUnlockPath=lockPath;let rejected=false;try{await call('fs:unlockLibraryMutation',lock);}catch{rejected=true;}failUnlockPath='';await fs.unlink(lockPath);let stillBlocked=false;try{await call('fs:lockLibraryMutation',rootA);}catch{stillBlocked=true;}result.N57={unlockRejected:rejected,blockedAfterFixtureLockRemoved:stillBlocked};assert(rejected);assert(stillBlocked);
  console.log(JSON.stringify(result,null,2));
 } finally {await fs.rm(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
