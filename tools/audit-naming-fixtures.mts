/** Nommage par lot, sur données fabriquées : contrôle des corrections N59 à N61. */
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { exportMultipleWavsAsZip } from '../src/services/audioConverter';
import { hydrateManifestEntries } from '../src/services/libraryManifest';
import { classifySampleForLibrary } from '../src/services/proFolderOrganizer';
import { planBatchNaming } from '../src/services/sampleNamingConvention';

const row = { path: '/01_ONE_SHOTS/01_DRUMS/01_KICKS', fileName: 'AZ_Kick_probe.wav', type: 'kick', sampleRate: 24000 };
const [sample] = hydrateManifestEntries([row]);
const plan = planBatchNaming([sample, { ...sample, id: 'autre' }]);
assert.equal(plan[0].newPath, classifySampleForLibrary(sample).folderPath);
assert.notEqual(plan[0].exportPath, plan[1].exportPath);

const data = new Float32Array(240);
data[60] = 0.5;
const audioBuffer = { length: 240, numberOfChannels: 1, sampleRate: 24000, duration: 0.01, getChannelData: () => data } as unknown as AudioBuffer;
const zip = await exportMultipleWavsAsZip(
  plan.map((p) => ({ sample: p.sample, destinationPath: p.exportPath })),
  { resolveAudio: async (s) => ({ ...s, audioBuffer }) }
);
const names = Object.values((await JSZip.loadAsync(await zip.arrayBuffer())).files).filter((f) => !f.dir).map((f) => f.name);
assert.deepEqual(names, plan.map((p) => p.exportPath));
assert.ok(names.every((n) => n.startsWith('01_ONE_SHOTS/') && n.endsWith('.wav')));
console.log(JSON.stringify({ names }, null, 2));
