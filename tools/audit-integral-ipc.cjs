/** Banc d'observation des vrais handlers IPC, avec Electron simulé.
 * Aucun accès à un appareil physique, aucune bibliothèque réelle.
 * Les assertions décrivent les défauts de la version auditée. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const {createRequire} = require('node:module');
(async () => {
  const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'resonance-ipc-audit-'));
  try {
    const handlers=new Map();
    const configDir=path.join(tmp,'nonexistent-config');
    const electron={
      app:{setName(){},getPath(){return configDir;},whenReady(){return new Promise(()=>{});},on(){}},
      BrowserWindow:{}, Menu:{setApplicationMenu(){}}, dialog:{}, ipcMain:{handle:(k,v)=>handlers.set(k,v)},
    };
    const file=path.resolve('desktop/main.cjs');const rq=createRequire(file);
    const code=await fs.readFile(file,'utf8');const log=[];
    const ctx={require:(name)=>name==='electron'?electron:rq(name), __dirname:path.dirname(file), process, Buffer, console:{...console,error:(...args)=>log.push(String(args[0]))}, setTimeout, clearTimeout, module:{exports:{}}};
    vm.runInNewContext(code+'\nmodule.exports.auditSetDevice=(root)=>{op1Root=root;};',ctx,{filename:file});
    // E13: save config returns success even if the directory cannot be opened.
    const saved=await handlers.get('cfg:set')(null,'auditSetting','sentinel');
    const configExists=await fs.stat(path.join(configDir,'resonance-config.json')).then(()=>true,()=>false);
    assert.equal(saved,true);assert.equal(configExists,false);
    // E14: normal main IPC blindly replaces a same-name kit with arbitrary bytes.
    const device=path.join(tmp,'fake-device');await fs.mkdir(path.join(device,'drum','user'),{recursive:true});await fs.mkdir(path.join(device,'synth'));
    const old=path.join(device,'drum','user','audit.aif');await fs.writeFile(old,'ORIGINAL');
    ctx.module.exports.auditSetDevice(device);
    const result=await handlers.get('op1:sendPack')(null,{fileName:'audit.aif',aif:Buffer.from('JUNK'),conventionName:'audit.json',conventionJson:'not-json'});
    const replaced=await fs.readFile(old,'utf8');assert.equal(result.ok,true);assert.equal(replaced,'JUNK');
    // E15: package manifest omits CLI tools required by installed Tools menu.
    const pkg=JSON.parse(await fs.readFile('package.json','utf8'));
    const files=pkg.build.files;assert(!files.some(s=>s.startsWith('tools/')));assert(pkg.devDependencies.tsx);assert(!pkg.dependencies.tsx);
    console.log(JSON.stringify({E13:{success:saved,configExists,logged:log.includes('[config] write failed')},E14:{success:result.ok,originalReplaced:replaced==='JUNK',invalidConventionAccepted:true},E15:{includedFiles:files,tsxOnlyDev:true}},null,2));
  } finally {await fs.rm(tmp,{recursive:true,force:true});}
})().catch(err=>{console.error(err);process.exitCode=1;});
