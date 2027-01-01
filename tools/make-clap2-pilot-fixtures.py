#!/usr/bin/env python3
"""Create only non-musical synthetic verification signals in a fresh temp directory."""
import hashlib
import json
from pathlib import Path
import tempfile
import wave
import numpy as np

root=Path(tempfile.mkdtemp(prefix="resonance-clap2-fixtures-"))
rate=32000
n=rate*2
rng=np.random.default_rng(42)
samples=[
    ("impulse",np.concatenate([np.zeros(rate//2),np.array([.85]),np.zeros(n-rate//2-1)]),"other"),
    ("white_noise",rng.normal(0,.15,n),"other"),
    ("test_sine",.25*np.sin(2*np.pi*1000*np.arange(n)/rate),"other"),
    ("silence",np.zeros(3200),"reject"),
    ("dc",np.full(3200,1200/32767),"reject"),
]
rows=[]
for i,(name,signal,label) in enumerate(samples):
    file=root/(name+".wav")
    with wave.open(str(file),"wb") as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(rate)
        w.writeframes((np.clip(signal,-1,1)*32767).astype("<i2").tobytes())
    rows.append({"id":f"fixture-{i}","file":file.name,"sha256":hashlib.sha256(file.read_bytes()).hexdigest(),
                 "group":f"fixture-group-{i}","split":"test","type":label})
(root/"labels.json").write_text(json.dumps({"schemaVersion":1,"entries":rows}),encoding="utf-8")
print(root)
