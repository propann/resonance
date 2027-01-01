'use strict';
// USB-visible sound inventory, NOT firmware slot telemetry or transfer validation.
// Only reads bounded IFF headers/APPL metadata; never decodes, copies or edits PCM.
const fs = require('node:fs/promises');
const {constants} = require('node:fs');
const path = require('node:path');
const LIMIT = 4096;
const MAX_DEPTH = 8;
const APPL_MAX = 32768;
const emptyFamily = () => ({count:0,bytes:0});

async function readExact(handle, size, offset) {
  const b = Buffer.alloc(size);
  const {bytesRead} = await handle.read(b,0,size,offset);
  if (bytesRead !== size) throw new Error('en-tête tronqué');
  return b;
}

async function declaredFamily(file, before, folder) {
  let handle;
  try {
    handle = await fs.open(file,constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const at = await handle.stat();
    if (!at.isFile() || at.dev!==before.dev || at.ino!==before.ino || at.size!==before.size) return 'unknown';
    const header = await readExact(handle,12,0);
    // Un OP-1 original réécrit ses sons en AIFC « sowt » ; nos envois sont en AIFF.
    const form=header.toString('ascii',8,12);
    if (header.toString('ascii',0,4)!=='FORM' || !['AIFF','AIFC'].includes(form) ||
        header.readUInt32BE(4)!==at.size-8) return 'unknown';
    let meta=null, comm=false, ssnd=false, offset=12, hops=0;
    while (offset<at.size && hops++<64) {
      const chunk = await readExact(handle,8,offset);
      const n=chunk.readUInt32BE(4),id=chunk.toString('ascii',0,4),start=offset+8,next=start+n+(n%2);
      if (next>at.size) return 'unknown';
      if (id==='COMM') {
        if (comm || (form==='AIFF' ? n!==18 : n<22 || n>512)) return 'unknown';
        const bytes=await readExact(handle,form==='AIFF' ? 18 : 22,start);
        // 44 100 Hz, ou 22 050 Hz pour l'aperçu joint aux réglages de synthé.
        if (bytes.readUInt16BE(0)!==1 || bytes.readUInt16BE(6)!==16 ||
            !['400eac44000000000000','400dac44000000000000'].includes(bytes.toString('hex',8,18)) ||
            (form==='AIFC' && !['sowt','NONE'].includes(bytes.toString('latin1',18,22)))) return 'unknown';
        comm=true;
      }
      if (id==='SSND') { if (ssnd || n<8) return 'unknown'; ssnd=true; }
      if (id==='APPL') {
        if (meta!==null || n<5 || n>APPL_MAX) return 'unknown';
        const data=await readExact(handle,n,start);
        if (data.toString('ascii',0,4)!=='op-1') return 'unknown';
        meta=JSON.parse(data.toString('utf8',4).replace(/\0+$/,'').trim());
        if (!meta || typeof meta!=='object' || Array.isArray(meta)) return 'unknown';
      }
      offset=next;
    }
    const after=await handle.stat();
    if (offset!==at.size || !comm || !ssnd || !meta || at.size!==after.size || at.mtimeMs!==after.mtimeMs ||
        meta.stereo===true || typeof meta.name!=='string') return 'unknown';
    if (folder==='drum' && meta.type==='drum' && meta.drum_version===2) return 'drum';
    if (folder==='synth' && [1,2].includes(meta.synth_version) && meta.type==='sampler' &&
        (meta.base_freq===undefined ? meta.synth_version===2 : Number.isFinite(meta.base_freq) && meta.base_freq>0)) return 'sampler';
    // Engine type is only declared by the OP-1 payload, not a proof of
    // supported plugins or a count of the actual firmware slots.
    if (folder==='synth' && [1,2].includes(meta.synth_version) && typeof meta.type==='string' &&
        /^[A-Za-z0-9_-]{1,32}$/.test(meta.type) && !['sampler','drum'].includes(meta.type)) return 'preset';
    return 'unknown';
  } catch { return 'unknown'; }
  finally { if (handle) await handle.close().catch(()=>{}); }
}

async function inspectOp1Inventory(root) {
  const result={source:'usb-visible',status:'complete',families:{drum:emptyFamily(),sampler:emptyFamily(),preset:emptyFamily(),unknown:emptyFamily()},skipped:0,visited:0,scannedAt:Date.now()};
  const base=await fs.realpath(root);
  const baseStat=await fs.lstat(root);
  if (!baseStat.isDirectory() || baseStat.isSymbolicLink()) throw new Error('racine USB non sûre');
  function skipped() { result.skipped++; result.status='partial'; }
  async function walk(dir,folder,depth) {
    if (depth>MAX_DEPTH || result.visited>=LIMIT) {skipped();return;}
    let d;
    try {
      const stat=await fs.lstat(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink()) {skipped();return;}
      const relative=path.relative(base,await fs.realpath(dir));
      if (relative==='..' || relative.startsWith('..'+path.sep) || path.isAbsolute(relative)) {skipped();return;}
      d=await fs.opendir(dir);
      for await (const entry of d) {
        if (result.visited>=LIMIT) {skipped();break;}
        result.visited++;
        // Hidden areas include Hundekraft's retained deleted presets; never
        // count them as active or descend into system / recovery data.
        if (entry.name.startsWith('.')) continue;
        const absolute=path.join(dir,entry.name);
        let st;
        try {st=await fs.lstat(absolute);} catch {skipped();continue;}
        if (st.isSymbolicLink()) {skipped();continue;}
        if (st.isDirectory()) {await walk(absolute,folder,depth+1);continue;}
        if (!st.isFile() || !/\.(aif|aiff|aifc)$/i.test(entry.name)) continue;
        const relativeFile=path.relative(base,await fs.realpath(absolute).catch(()=>path.dirname(base)));
        if (relativeFile==='..' || relativeFile.startsWith('..'+path.sep) || path.isAbsolute(relativeFile)) {skipped();continue;}
        const family=await declaredFamily(absolute,st,folder);
        result.families[family].count++;
        result.families[family].bytes+=st.size;
      }
    } catch {skipped();}
  }
  await walk(path.join(base,'drum'),'drum',0);
  await walk(path.join(base,'synth'),'synth',0);
  const after=await fs.lstat(root);
  if (after.dev!==baseStat.dev || after.ino!==baseStat.ino || await fs.realpath(root)!==base) throw new Error('volume changé');
  result.scannedAt=Date.now();
  return result;
}
module.exports={inspectOp1Inventory};
