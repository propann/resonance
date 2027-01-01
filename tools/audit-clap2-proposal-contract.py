#!/usr/bin/env python3
"""Independent small synthetic contract tests for the real search/proposal API.
No model loaded, no real stock, no audio/music downloaded. Only inference and
text encoder are faked for the end-to-end stale-index CLI test.
"""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import struct
import sys
import tempfile
from types import SimpleNamespace
import wave
import numpy as np
import clap2_search as cs
import propose_api as api
import hybrid_tri as h

def sha(v): return hashlib.sha256(v).hexdigest()
def entry(name, v, pcm, raw_hash=None):
    return {"file":name,"sha256":raw_hash or sha(name.encode()),"pcm_sha256":pcm,
            "emb":h.emb_to_b64(np.array(v,np.float32)) if v is not None else None}

# Expected disjoint exact pair (0,3) and near pair (1,2). Missing vectors
# must not shift the integer identities of the remaining entries.
idx={"entries":[entry("missing.wav",None,"a"*64),entry("a.wav",[1,0],"b"*64),
                entry("b.wav",[1,0],"c"*64),entry("c.wav",[0,1],"a"*64)]}
dedup=cs.dedup_report(idx,.98)

# Actual canonical OG layout, compare against real source (same 24 keys)
expected=["kick"]*3+["snare"]*2+["clap"]*2+["hihat"]*3+["cymbal"]+["percussion"]*3+["808","bass","pad","pad","lead","vocal","vocal","fx","fx","loop"]
layout_mismatch=[{"pad":i,"expected":a,"actual":b} for i,(a,b) in enumerate(zip(expected,api.PAD_FAMILIES),1) if a!=b]
# Same source content in two paths and multi-sound assigned directly.
items=[{"file":name,"sha256":"e"*64,"status":"ok","family":"kick","structure":structure}
       for name,structure in [("copy-a.wav","one-shot"),("copy-b.wav","multi-sound")]]
kp=api.kit_proposal(items,None)
loop=api.slice_proposal({"file":"probe.wav","structure":"loop","features":{"onset_count":8,"bpm":120,"duration_s":4}})

class FakeEngine:
    def __init__(self,model_dir,model,device,cache):
        self.rev="current";self.model_sha="c"*64;self.clap=SimpleNamespace(device="cpu"); self.head=None
    def analyze_bytes(self,data,margin):
        return {"sha256":sha(data),"status":"ok","family":"kick","structure":"one-shot","features":{}}
class FakeText:
    def __init__(self,*args): pass
    def encode(self,texts): return np.array([[1.,0.]])

h.HybridEngine=FakeEngine;cs.TextEncoder=FakeText
with tempfile.TemporaryDirectory(prefix="resonance-index-audit-") as tmp:
    t=Path(tmp);root=t/"sources";root.mkdir();p=root/"probe.wav"
    with wave.open(str(p),"wb") as w:
        w.setparams((1,2,44100,0,"NONE","not compressed"))
        w.writeframes(struct.pack("<4h",0,16000,-16000,0))
    actual=sha(p.read_bytes());old="d"*64
    report=t/"report.json";index=t/"index.json"
    payload={"schemaVersion":cs.INDEX_SCHEMA,"kind":"clap2-audio-index","taxonomy":"wrong-taxonomy",
             "model":"large","revision":"wrong","model_sha256":"a"*64,"dim":2,"root":"unrelated-authorized-fixture",
             "entries":[entry("probe.wav",[1,0],"f"*64,old)],"n":1}
    payload["index_sha256"]=sha(json.dumps(payload,sort_keys=True).encode());index.write_text(json.dumps(payload))
    sys.argv=["propose_api.py","--dir",str(root),"--index",str(index),"--query","kick",
              "--device","cpu","--cache-dir",str(t/"cache"),"--out",str(report)]
    with contextlib.redirect_stdout(io.StringIO()):
        api.main()
    received=json.loads(report.read_text())
    row=received["items"][0]
    # The same index has valid internal checksum but wrong scope and old SHA.
    result={"audited_sha":"e2c2e2d4ca236492e87d93283aa17286ac033104",
        "expected_clusters":2,"actual_clusters":dedup["clusters"],"near_pair":dedup["near_sample"],
        "og_layout_differences":layout_mismatch,
        "same_file_hash_used_multiple_pads":kp["filled"]==2,
        "multi_sound_inserted":kp["pads"][1].get("file")=="copy-b.wav",
        "slice_marker_count_only":loop.get("proposed_slices")==8 and not any(k in loop for k in ("markers","regions","startFrame","endFrame")),
        "foreign_index_scope_accepted":received["model"]["name"]!="large" and row["query_cosine"]==1.,
        "stale_cosine_attached_to_new_sha":row["sha256"]==actual and row["sha256"]!=old and row["query_cosine"]==1.,
        "search_result_contains_stale_sha":received["search_topk"][0]["sha256"]==old,
        "source_unchanged":sha(p.read_bytes())==actual,
        "matrix_float64_bytes_at_106181":106181**2*8,
        "matrix_float64_gib_at_106181":round(106181**2*8/2**30,3)}
    print(json.dumps(result,indent=2))
