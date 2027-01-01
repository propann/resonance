/** A reviewed assistant kit can be saved as an ordinary V2 data pack with
 * SHA-bearing pads and explicit reviewOnly. No transfer or promotion here. */
import {assertSourceSha} from './embeddingNeighbors';
import {decodeNativeWav,type DecodedWav} from './nativeWav';
import {fingerprintAssistantSegment} from './assistantKitReview';
import {materializePack,requireReadyPack,packConventionTable,validatePack,packFileName,type Op1PackFile} from './op1Pack';
import type {CreateBuffer,Op1DrumSlice} from './op1Composite';
import type {DesktopFS} from './desktopBridge';
import {OP1_SAMPLE_RATE,OP1_MAX_DRUM_SEC} from './hardware/op1og';
const MAX=16*1024*1024,MAX_TOTAL=64*1024*1024,MAX_PCM=96*1024*1024;
type Entry={buffer:AudioBuffer;sha256:string;wav:DecodedWav};

/** Shared for opening, listening and saving verified WAV packs. Reads once,
 * hashes those bytes then decodes those SAME bytes without rate conversion. */
export function createVerifiedPackReader(root:string,fs:Pick<DesktopFS,'readAudioBounded'>,create:CreateBuffer,check:()=>void=()=>{}){
  if(!root || !fs.readAudioBounded)throw new Error('Lecture WAV bornée et racine attendue requises.');
  const cache=new Map<string,Promise<Entry>>();
  let bytesTotal=0,pcmTotal=0;
  return async (source:string,expected:string):Promise<Entry>=>{
    check();
    const key=source+'|'+expected;
    if(!cache.has(key))cache.set(key,(async()=>{
      const bytes=await fs.readAudioBounded!(source,root);
      check();bytesTotal+=bytes.byteLength;
      if(bytes.byteLength>MAX||bytesTotal>MAX_TOTAL)throw new Error('Budget de lecture dépassé.');
      await assertSourceSha(bytes,expected);
      const wav=decodeNativeWav(new Uint8Array(bytes),true);
      if(!wav)throw new Error('WAV natif invalide ou non supporté.');
      pcmTotal+=wav.channels.length*wav.channels[0].length*4;
      if(pcmTotal>MAX_PCM)throw new Error('Budget mémoire dépassé.');
      const buffer=create(wav.channels.length,wav.channels[0].length,wav.sampleRate);
      for(let i=0;i<wav.channels.length;i++)buffer.getChannelData(i).set(wav.channels[i]);
      check();
      return {buffer,sha256:expected,wav};
    })());
    return cache.get(key)!;
  };
}

function nativeFrames(sec:number|undefined,fallback:number,rate:number){
  if(sec===undefined)return fallback;
  const n=sec*rate;
  if(!Number.isFinite(n)||Math.abs(n-Math.round(n))>1e-6)throw new Error('Bornes non alignées aux trames natives.');
  return Math.round(n);
}

export async function saveVerifiedReviewPack(pack:Op1PackFile,slices:Op1DrumSlice[],root:string,fs:DesktopFS,create:CreateBuffer,check:()=>void=()=>{}){
  if(!fs.writeFileExclusive)throw new Error('Écriture exclusive indisponible.');
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(pack.name)||/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(pack.name))throw new Error('Choisir un nom de kit sûr (64 caractères maximum).');
  const review={...pack,reviewOnly:true as const};
  const problems=validatePack(review);
  if(problems.length)throw new Error(problems.join('; '));
  const read=createVerifiedPackReader(root,fs,create,check);
  const seen=new Set<string>();
  let total=0;
  for(const p of review.pads){
    check();
    const {buffer,wav}=await read(p.source,p.sourceSha256!);
    const start=nativeFrames(p.sourceStartSec,0,wav.sampleRate);
    const end=nativeFrames(p.sourceEndSec,buffer.length,wav.sampleRate);
    const actual=await fingerprintAssistantSegment(wav,start,end);
    if(actual.monoAcPeak<1/32768||seen.has(actual.pcmSha256))throw new Error('Tranche silencieuse ou PCM en double au pad '+p.pad);
    seen.add(actual.pcmSha256);
    const old=slices[p.pad-1]?.audioBuffer ?? slices[p.pad-1]?.sampleItem?.audioBuffer;
    if(!old||old.length!==buffer.length||old.sampleRate!==buffer.sampleRate||old.numberOfChannels!==buffer.numberOfChannels)throw new Error('PCM du pad différent de la source relue.');
    const previous=await fingerprintAssistantSegment({channels:Array.from({length:old.numberOfChannels},(_,c)=>old.getChannelData(c)),sampleRate:old.sampleRate,bitDepth:32,codec:3},start,end);
    if(previous.pcmSha256!==actual.pcmSha256)throw new Error('PCM du pad différent de la source relue.');
    total+=Math.ceil((end-start)*OP1_SAMPLE_RATE/wav.sampleRate);
  }
  if(total>OP1_SAMPLE_RATE*OP1_MAX_DRUM_SEC)throw new Error('Budget du kit dépassé.');
  const materialized=await materializePack(review,async()=>{throw new Error('Lecture non vérifiée interdite.');},create,read);
  requireReadyPack(materialized);
  if(materialized.truncatedPads.length)throw new Error('Tranches raccourcies : sauvegarde refusée.');
  const saved={...review,convention:materialized.convention};
  const dir='03_HARDWARE/OP-1_DRUM_PATCHES';
  const rel=dir+'/'+packFileName(saved.name),convention=dir+'/'+saved.name+'.convention-pads.json';
  check();
  // Refuse existing names; publish convention first, pack marker last. If
  // publication is interrupted, report it, never silently delete any file.
  if(!(await fs.mkdirp(dir,root)))throw new Error('Dossier des packs indisponible.');
  if((await fs.stat(rel,root)).exists || (await fs.stat(convention,root)).exists)throw new Error('Nom déjà présent : choisir un autre nom (aucun écrasement).');
  const enc=new TextEncoder(),json=enc.encode(JSON.stringify(saved,null,2)),table=enc.encode(packConventionTable(saved,saved.convention,seen.size));
  async function writeAndCheck(file:string,data:Uint8Array){
    check();
    if(!(await fs.writeFileExclusive!(file,data,root)))throw new Error('Écriture exclusive refusée : '+file);
    check();
    const actual=new Uint8Array(await fs.readFile(file,root));
    if(actual.length!==data.length||actual.some((v,i)=>v!==data[i]))throw new Error('Relecture différente : '+file);
  }
  await writeAndCheck(convention,table);
  try{await writeAndCheck(rel,json);}catch(e){throw new Error('Publication incomplète (convention créée, pack non confirmé) : '+(e instanceof Error?e.message:String(e)));}
  check();
  return {pack:saved,rel,convention};
}
