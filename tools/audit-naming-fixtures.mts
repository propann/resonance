/** Read-only naming workflow characterization, synthetic metadata/impulses. */
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {hydrateManifestEntries,reconcileManifestSamples} from '../src/services/libraryManifest';
import {batchRenameSamples,DEFAULT_NAMING_CONFIG} from '../src/services/sampleNamingConvention';
import {exportMultipleWavsAsZip} from '../src/services/audioConverter';
import {classifySampleForLibrary} from '../src/services/proFolderOrganizer';
const original=hydrateManifestEntries([{path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS',fileName:'AZ_Kick_probe.wav',type:'kick',sampleRate:24000}]);
const {updatedSamples,diffList}=batchRenameSamples(original,DEFAULT_NAMING_CONFIG);const renamed=updatedSamples[0];const restored=reconcileManifestSamples(updatedSamples,original,false)[0];
const canon=classifySampleForLibrary(renamed).folderPath;
const result:Record<string,unknown>={N59:{before:original[0].folderPath,preview:renamed.folderPath,canonical:canon,originalDiskPath:original[0].diskPath,afterApplyDiskPath:renamed.diskPath,afterRefreshName:restored.name,originalName:original[0].name,changed:diffList[0].changed}};
assert.equal(renamed.folderPath,'/01_Drums/Kicks');assert.equal(renamed.diskPath,original[0].diskPath);assert.equal(restored.name,original[0].name);
let error='';try{await exportMultipleWavsAsZip([{sample:renamed,destinationPath:(renamed as typeof renamed & {path?:string}).path||`${renamed.folderId}/${renamed.name}`}]);}catch(e){error=(e as Error).message;}
result.N60={error};assert(error.includes('Son indisponible'));
const c=new Float32Array(240);c[60]=.5;const audio={length:240,numberOfChannels:1,sampleRate:24000,duration:.01,getChannelData:()=>c} as unknown as AudioBuffer;
const zip=await exportMultipleWavsAsZip([{sample:{...renamed,audioBuffer:audio},destinationPath:(renamed as typeof renamed & {path?:string}).path||`${renamed.folderId}/${renamed.name}`}]);const archive=await JSZip.loadAsync(await zip.arrayBuffer());const names=Object.keys(archive.files).filter(n=>!archive.files[n].dir);result.N61={entries:names,wavExtension:names.every(n=>n.endsWith('.wav'))};assert.equal(names.length,1);assert(!names[0].endsWith('.wav'));
console.log(JSON.stringify(result,null,2));
