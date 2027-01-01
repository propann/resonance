'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const MAX=16*1024*1024;
const normalized=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const same=(a,b)=>a.dev===b.dev && a.ino===b.ino && a.size===b.size && a.mtimeMs===b.mtimeMs && a.ctimeMs===b.ctimeMs;
function safeRelative(rel){
  return typeof rel==='string' && rel.length>0 && rel.length<=512 && /\.wav$/i.test(rel) &&
    !/[\\:<>|?*"]/.test(rel) && ![...rel].some(c=>c.charCodeAt(0)<32) &&
    rel.split('/').every(p=>p && p!=='.' && p!=='..' && !/[. ]$/.test(p) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p));
}
async function readBoundedAudio(root,rel,assertCurrent=()=>{}){
  if(typeof root!=='string' || !root || !safeRelative(rel))throw new Error('Racine ou chemin WAV non valide.');
  assertCurrent();
  const base=await fs.realpath(root),rootStat=await fs.lstat(root);
  if(!rootStat.isDirectory() || rootStat.isSymbolicLink())throw new Error('Racine non autorisée.');
  async function checkPath(){
    assertCurrent();
    const st=await fs.lstat(root);
    if(st.dev!==rootStat.dev || st.ino!==rootStat.ino || st.isSymbolicLink() || normalized(await fs.realpath(root))!==normalized(base))throw new Error('Bibliothèque changée.');
    let abs=base;
    for(const segment of rel.split('/')){
      abs=path.join(abs,segment);
      const item=await fs.lstat(abs);
      if(item.isSymbolicLink() || normalized(await fs.realpath(abs))!==normalized(abs))throw new Error('Lien de source refusé.');
    }
    return abs;
  }
  const abs=await checkPath(),before=await fs.lstat(abs);
  if(!before.isFile() || before.size<1 || before.size>MAX)throw new Error('WAV ordinaire (16 Mio maximum) requis.');
  const handle=await fs.open(abs,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
    const opened=await handle.stat();
    if(!opened.isFile() || !same(before,opened))throw new Error('Source changée.');
    const data=Buffer.alloc(opened.size);let offset=0;
    while(offset<data.length){
      const {bytesRead}=await handle.read(data,offset,data.length-offset,offset);
      if(!bytesRead)throw new Error('Source tronquée.');
      offset+=bytesRead;
    }
    if(!same(opened,await handle.stat()) || await checkPath()!==abs || !same(opened,await fs.lstat(abs)))throw new Error('Source ou volume changé pendant lecture.');
    assertCurrent();
    return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
  }finally{await handle.close();}
}
module.exports={readBoundedAudio};
