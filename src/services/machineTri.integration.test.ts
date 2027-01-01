import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, rmSync, symlinkSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { encodeWav24, decodeWav } from '../../tools/wav-node.mts';
const roots: string[] = [];
const createRoot = () => { const r = mkdtempSync(path.join(tmpdir(), 'resonance-tri-test-')); roots.push(r); mkdirSync(path.join(r,'00_RECEPTION')); return r; };
afterEach(() => roots.splice(0).forEach(r => rmSync(r,{recursive:true,force:true})));
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const probe = (frequency: number, duration=.12, amplitude=.25) => encodeWav24([Float32Array.from({ length: Math.round(duration * 24000) }, (_,i) => amplitude*Math.sin(2*Math.PI*frequency*i/24000)*Math.exp(-i/(duration*12000)))],24000);
function place(root: string, name: string, bytes: Buffer) { const file=path.join(root,'00_RECEPTION',name);writeFileSync(file,bytes);return file; }
function run(root: string, ...args: string[]) { return spawnSync(process.execPath,['--import','tsx','tools/machine-tri.mts',root,...args],{ encoding:'utf-8' }); }
function files(root: string): string[] { return readdirSync(root,{recursive:true,withFileTypes:true}).filter(x=>x.isFile()).map(x=>path.join(x.parentPath,x.name)).sort(); }
const image = (root: string) => Object.fromEntries(files(root).map(f=>[path.relative(root,f),digest(readFileSync(f))]));
function journal(root: string) { return readFileSync(path.join(root,'_MANIFEST/resonance-library.journal.ndjson'),'utf8').trim().split('\n').map(l=>JSON.parse(l)); }

describe('real sorter CLI on isolated synthetic files',()=>{
  it('dry-run byte-identical; apply moves only the acoustically proven kick — name-only sounds stay put as À vérifier; repeat idempotent',()=>{
    const r=createRoot(); const source=probe(70); const snareProbe=probe(1200); const padProbe=probe(440,3.2);
    place(r,'AZ_Kick_Unsorted.wav',source); place(r,'Snare_Probe.wav',snareProbe); place(r,'Pad_Oneshot_Probe.wav',padProbe);
    // N43 : « Snare »/« Pad » ne sont que des noms — des sinus purs ne sont
    // pas des preuves acoustiques. Seul le kick corroboré par sa courbe
    // (sub 70 Hz, attaque instantanée) est déplacé ; exit 1 signale la
    // révision humaine, jamais un classement au hasard.
    const before=image(r);
    const dry=run(r,'--from','00_RECEPTION');
    expect(dry.status).toBe(1); expect(dry.stdout).toContain('À vérifier'); expect(image(r)).toEqual(before);
    const applied=run(r,'--from','00_RECEPTION','--apply');
    expect(applied.status).toBe(1); expect(applied.stdout).toContain('À vérifier');
    const rows=journal(r); expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({name:'AZ_Kick_Unsorted',type:'kick',path:'/01_ONE_SHOTS/01_DRUMS/01_KICKS'});
    for (const row of rows) { const bytes=readFileSync(path.join(r,row.path,row.fileName)); const wav=decodeWav(bytes)!; expect(wav.sampleRate).toBe(24000); expect(wav.bitDepth).toBe(24); expect(digest(bytes)).toBe(row.machine.outputSha256); expect(row.fileName.length).toBeLessThanOrEqual(64); expect(row.machine.truePeakDb).toBeLessThanOrEqual(-.5); }
    expect(rows[0].machine.sourceSha256).toBe(digest(source));
    // les sons non prouvés restent EN PLACE, octets strictement intacts
    expect(readFileSync(path.join(r,'00_RECEPTION','Snare_Probe.wav'))).toEqual(snareProbe);
    expect(readFileSync(path.join(r,'00_RECEPTION','Pad_Oneshot_Probe.wav'))).toEqual(padProbe);
    const after=image(r);
    const again=run(r,'--apply');
    expect(again.status).toBe(1); expect(again.stdout).toContain('À vérifier'); expect(image(r)).toEqual(after); expect(journal(r)).toHaveLength(1);
    const verify = spawnSync(process.execPath,['--import','tsx','tools/verifier-tri.mts',r],{encoding:'utf8'}); expect(verify.status).toBe(0);expect(verify.stdout).toContain('total : 1');
    const empty = createRoot();expect(spawnSync(process.execPath,['--import','tsx','tools/verifier-tri.mts',empty],{encoding:'utf8'}).status).not.toBe(0);
    expect(run(r,'--rebuild-manifest').status).toBe(0); const snap=JSON.parse(readFileSync(path.join(r,'_MANIFEST/resonance-library.json'),'utf8'));
    // le disque est la vérité : le kick rangé + les deux sons EN ATTENTE de vérification
    expect(snap.samples).toHaveLength(3);
    const kickRow=snap.samples.find((s: {path: string})=>s.path==='/01_ONE_SHOTS/01_DRUMS/01_KICKS');
    expect(kickRow.machine.outputSha256).toBeTruthy();
    expect(snap.samples.filter((s: {path: string})=>s.path==='/00_RECEPTION')).toHaveLength(2);
    expect(snap.samples.every((s: { path: string; machine?: { outputSha256?: string } })=>s.path==='/00_RECEPTION' ? s.machine===undefined : true)).toBe(true);
  });
  it('refuses silence/truncation/duplicate without losing input and reports nonzero; duplicates remain recognized on retry',()=>{
    const r=createRoot(); const tone=probe(70); place(r,'Kick_A.wav',tone); const duplicate=place(r,'Kick_B.wav',tone); const silence=place(r,'Silence.wav',probe(70,.12,0)); const malformed=place(r,'Truncated.wav',tone.subarray(0,-6));
    const result=run(r,'--apply');expect(result.status).toBe(1); expect(result.stdout).toContain('Doublon SHA-256'); expect(result.stdout).toContain('silencieux'); expect(journal(r)).toHaveLength(1);
    expect(readFileSync(duplicate)).toEqual(tone); expect(existsSync(silence)).toBe(true); expect(existsSync(malformed)).toBe(true);
    const after=image(r); expect(run(r,'--apply').status).toBe(1); expect(image(r)).toEqual(after);
  });
  it('keeps distinct collisions, bounds long names and never writes outside the root',()=>{
    const r=createRoot(); const other=createRoot(); const outside=place(other,'Kick_Ext.wav',probe(90)); const outsideHash=digest(readFileSync(outside));
    const long='Kick_'+ 'Long'.repeat(30); place(r,long+'.wav',probe(80)); mkdirSync(path.join(r,'00_RECEPTION','collision'));writeFileSync(path.join(r,'00_RECEPTION','collision',long+'.wav'),probe(90));
    try { symlinkSync(outside,path.join(r,'00_RECEPTION','Kick_Link.wav')); } catch(error) { if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error; } // Windows may require Developer Mode
    const invalid=run(r,'--from',path.relative(r,other),'--apply'); expect(invalid.status).not.toBe(0); expect(digest(readFileSync(outside))).toBe(outsideHash);
    expect(run(r,'--apply').status).toBe(0); const rows=journal(r);expect(rows).toHaveLength(2); expect(new Set(rows.map(x=>x.fileName)).size).toBe(2); expect(rows.every(x=>x.fileName.length<=64)).toBe(true);
    expect(digest(readFileSync(outside))).toBe(outsideHash); expect(statSync(outside).isFile()).toBe(true);
  });
});
