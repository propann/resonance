#!/usr/bin/env python3
"""Independent real corpus builder test on temporary measurement impulses."""
import json, hashlib, subprocess, sys, tempfile, struct, wave
from pathlib import Path
from collections import defaultdict
def digest(b):return hashlib.sha256(b).hexdigest()
def wav(p,a):
    p.parent.mkdir(parents=True,exist_ok=True)
    with wave.open(str(p),'wb') as w:
        w.setparams((1,2,44100,0,'NONE','not compressed'))
        x=[0]*4410;x[50]=a;x[51]=-a
        w.writeframes(struct.pack('<'+'h'*len(x),*x))
with tempfile.TemporaryDirectory(prefix='resonance-ia-corpus-') as td:
    parent=Path(td);lib=parent/'lib';dest=parent/'corpus'
    base=lib/'01_ONE_SHOTS/01_DRUMS/01_KICKS'
    wav(base/'packA'/'same.wav',4000);wav(base/'packB'/'same.wav',16000)
    # Same PCM, distinct WAV containers and arbitrary names; no shared stem.
    reference=(base/'packA'/'same.wav').read_bytes()
    for i,name in enumerate(['alpha','bravo','charlie','delta','echo','foxtrot']):
        data=bytearray(reference);data+=b'JUNK'+struct.pack('<I',4)+struct.pack('<I',i)
        struct.pack_into('<I',data,4,len(data)-8)
        (base/(name+'.wav')).write_bytes(data)
    original={p.relative_to(lib).as_posix():digest(p.read_bytes()) for p in lib.rglob('*.wav')}
    cmd=[sys.executable,str(Path(__file__).with_name('build-qualification-corpus.py')),'--library',str(lib),'--out',str(dest),'--per-family','20']
    run=subprocess.run(cmd,capture_output=True,text=True,check=True)
    rows=json.loads((dest/'labels.json').read_text())['entries']
    by_path=defaultdict(list);by_pcm=defaultdict(set)
    mismatches=[]
    for r in rows:
        by_path[r['file']].append(r['sha256'])
        p=dest/r['file']
        if digest(p.read_bytes())!=r['sha256']:mismatches.append(r['id'])
        if r['type']=='kick':
            with wave.open(str(p),'rb') as w: by_pcm[digest(w.readframes(w.getnframes()))].add(r['split'])
    result={'builder_exit':run.returncode,'duplicate_output_paths':sum(len(v)>1 for v in by_path.values()),'manifest_sha_mismatches':len(mismatches),'same_pcm_across_train_test':sum(len(v)>1 for v in by_pcm.values()),'originals_unchanged':all(digest((lib/p).read_bytes())==h for p,h in original.items())}
    print(json.dumps(result,indent=2))
