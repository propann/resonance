#!/usr/bin/env python3
"""Reproduce the CLI boundary independently of CUDA. Fake inference only.
All paths are isolated synthetic fixtures; no real library/media access."""
import importlib.util
import sys
import json
import hashlib
import tempfile
import wave
from pathlib import Path
from types import SimpleNamespace
import contextlib
import io

spec=importlib.util.spec_from_file_location('hybrid_tri',Path(__file__).with_name('hybrid_tri.py'))
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
def digest(b): return hashlib.sha256(b).hexdigest()
class FakeEngine:
    def __init__(self,model_dir,model,device,cache):
        self.rev='fixture';self.model_sha='fixture';self.clap=SimpleNamespace(device='cpu')
    def analyze_bytes(self,data,margin):
        return {'sha256':digest(data),'family':'abstain','structure':'abstain','status':'ok','reasons':['fixture model boundary']}
mod.HybridEngine=FakeEngine
def synthetic(p,a):
    import struct
    with wave.open(str(p),'wb') as w:
        w.setparams((1,2,44100,0,'NONE','not compressed'))
        w.writeframes(struct.pack('<'+'h'*8,*([0,a,-a,0]*2)))
def run(root,cache,out):
    old=sys.argv
    try:
        sys.argv=['hybrid_tri.py','--dir',str(root),'--cache-dir',str(cache),'--out',str(out),'--device','cpu']
        with contextlib.redirect_stdout(io.StringIO()):
            mod.main()
        return False  # no refusal
    except SystemExit:
        return True   # CLI refused the operation (expected safe behavior after fix)
    finally: sys.argv=old
with tempfile.TemporaryDirectory(prefix='resonance-ia-safety-') as td:
    parent=Path(td); root=parent/'library';root.mkdir()
    source=root/'fixture.wav';synthetic(source,4000); original=source.read_bytes()
    cache=parent/'cache';outside=parent/'outside.wav';synthetic(outside,16000)
    link=root/'alias.wav'
    link_ok=True
    try: link.symlink_to(outside)
    except OSError: link_ok=False  # no symlink privilege on this host
    report=parent/'report.json'
    run(root,cache,report)
    items=json.loads(report.read_text())['items']
    link_read=link_ok and any(x.get('file')=='alias.wav' and x.get('sha256')==digest(outside.read_bytes()) for x in items)
    refused=run(root,cache,source)
    output_mutated=source.read_bytes()!=original
    source.write_bytes(original)  # restore only the temporary fixture
    # Cache temporary file name can itself be a symlink to a library original.
    cachefile=cache/'embeddings-small.json';tmp=cachefile.with_suffix('.tmp')
    tmp_ok=True
    try: tmp.symlink_to(source)
    except OSError: tmp_ok=False; tmp.write_bytes(b'SENTINEL')
    sentinel=tmp.read_bytes()
    c=mod.EmbeddingCache(cachefile);c.save()
    cache_mutated=source.read_bytes()!=original
    tmp_untouched=tmp.read_bytes()==sentinel
    result={'sha':'a1f590922d85af1a15895dc7935b4c349d648e7a','out_refused_or_untouched':refused and not output_mutated,'out_overwrites_source':output_mutated,'external_audio_read_via_symlink':link_read,'cache_tmp_overwrites_source':cache_mutated,'cache_tmp_left_untouched':tmp_untouched,'symlink_privilege':link_ok and tmp_ok,
            'safe':(not output_mutated) and (not link_read) and (not cache_mutated) and refused}
    print(json.dumps(result,indent=2))
