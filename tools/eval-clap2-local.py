#!/usr/bin/env python3
"""Read-only local audio-embedding benchmark. No sorting, no training or network.
Labels are compatible with tools/eval-tri-reference.mts. Only opaque IDs and
aggregate results are printed. Actual model inference requires a pinned local
snapshot and optional Python dependencies. --selftest does not load a model.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import io
import json
import math
import os
from pathlib import Path
import re
import stat
import tempfile
import time

# Must be set before importing any model library. No Hub inference or telemetry.
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

from clap2_model_spec import MODELS, verify_model

FAMILY = {
    "kick": ["A single deep kick drum hit.", "A short punchy bass drum strike."],
    "snare": ["A single snare drum hit with a rattling attack.", "A dry snare or rimshot strike."],
    "hihat": ["A short closed hi-hat strike.", "An open hi-hat metallic sizzle."],
    "clap": ["A sharp isolated handclap.", "A layered electronic clap percussion hit."],
    "cymbal": ["A cymbal crash with a ringing decay.", "A metallic ride cymbal strike."],
    "percussion": ["An isolated tom, conga or hand percussion hit.", "A single shaker or auxiliary percussion strike."],
    "bass": ["A short pitched bass instrument sample.", "A low musical bass synth note."],
    "808": ["A sustained deep electronic 808 sub bass hit.", "A decaying pitched sub bass drum sample."],
    "lead": ["A single melodic keyboard or synthesizer lead note.", "A bright pitched instrumental stab."],
    "pad": ["A sustained ambient synthesizer pad.", "A soft harmonic chord or atmospheric drone."],
    "vocal": ["An isolated human voice or vocal chop.", "A brief sung or spoken vocal sound."],
    "fx": ["A designed transition sound effect.", "A synthetic impact, riser or sweep effect."],
    "other": ["A miscellaneous environmental sound.", "An abstract unidentified sound texture."],
}
STRUCTURE = {
    "one-shot": ["A single isolated sound with one onset and decay.", "A one-shot musical sample."],
    "loop": ["A repeating rhythmic or melodic musical loop.", "A repeating sequence of beats at a steady tempo."],
    "multi-sound": ["Several distinct separated sound hits in one clip.", "A recording of consecutive different isolated samples."],
}
LABELS = set(FAMILY) | {"loop", "multi-sound", "reject"}
SPLITS = {"calibration", "test"}
MAX_BYTES = 64 * 1024 * 1024

def require(condition, message):
    if not condition:
        raise ValueError(message)

def sha256(data: bytes):
    return hashlib.sha256(data).hexdigest()

def bounded_read(root: Path, rel: str, max_bytes: int):
    require(isinstance(rel, str) and rel and "\\" not in rel and not re.match(r"^[A-Za-z]:", rel)
            and all(part not in ("", ".", "..") for part in rel.split("/")), "relative path refused")
    p = root
    for part in rel.split("/"):
        p = p / part
        st = p.lstat()
        require(not stat.S_ISLNK(st.st_mode) and not getattr(st, "st_file_attributes", 0) & 0x400,
                "link/reparse point refused")
    require(p.resolve(strict=True).is_relative_to(root) and stat.S_ISREG(p.stat().st_mode),
            "file outside reference root")
    with p.open("rb") as f:
        data = f.read(max_bytes + 1)
    require(len(data) <= max_bytes, "file exceeds bounded read")
    return data

def validate(data):
    require(isinstance(data, dict) and data.get("schemaVersion") == 1
            and isinstance(data.get("entries"), list) and 1 <= len(data["entries"]) <= 5000,
            "invalid reference schema")
    ids, hashes, groups = set(), set(), {}
    for r in data["entries"]:
        require(isinstance(r, dict), "invalid reference row")
        require(isinstance(r.get("id"), str) and re.fullmatch(r"[A-Za-z0-9_-]{1,80}", r["id"])
                and isinstance(r.get("file"), str) and isinstance(r.get("group"), str) and r["group"].strip()
                and r.get("split") in SPLITS and r.get("type") in LABELS
                and isinstance(r.get("sha256"), str) and re.fullmatch(r"[a-f0-9]{64}", r["sha256"])
                and (r.get("category") is None or r["category"] in STRUCTURE), "invalid reference row")
        require(r["id"] not in ids and r["sha256"] not in hashes, "duplicate ID or SHA")
        # Un même groupe reste dans une seule partie : test, entraînement ou réglage.
        part = (r["split"], r.get("partition"))
        require(groups.get(r["group"], part) == part, "group leakage")
        ids.add(r["id"]); hashes.add(r["sha256"]); groups[r["group"]] = part
    return data["entries"]

def choose(scores, min_margin):
    ranked = sorted(scores.items(), key=lambda p: p[1], reverse=True)
    require(len(ranked) >= 2 and all(math.isfinite(v) for _,v in ranked), "invalid similarity scores")
    margin = ranked[0][1] - ranked[1][1]
    return {"top": ranked[0][0], "cosine": ranked[0][1], "margin": margin,
            "second": ranked[1][0], "prediction": ranked[0][0] if margin >= min_margin and ranked[0][0] != "other" else "abstain"}

def metrics(pairs):
    matrix = {}
    for truth, pred in pairs:
        m = matrix.setdefault(truth, {})
        m[pred] = m.get(pred, 0) + 1
    per_class = {}
    for label in sorted({t for t,_ in pairs} | {p for _,p in pairs if p != "abstain"}):
        support = sum(t == label for t,_ in pairs)
        predicted = sum(p == label for _,p in pairs)
        tp = sum(t == p == label for t,p in pairs)
        per_class[label] = {"support": support, "predicted": predicted, "precision": tp/predicted if predicted else None,
                            "recall": tp/support if support else None}
    accepted = [(t,p) for t,p in pairs if p != "abstain"]
    return {"n": len(pairs), "coverage": len(accepted)/len(pairs) if pairs else None,
            "precision_accepted": sum(t==p for t,p in accepted)/len(accepted) if accepted else None,
            "proposed_family_precision": (sum(t==p for t,p in accepted if p!="reject")/sum(p!="reject" for _,p in accepted)) if any(p!="reject" for _,p in accepted) else None,
            "unsafe_accepted_reject": sum(t=="reject" and p not in ("reject","abstain") for t,p in pairs),
            "matrix": matrix, "per_class": per_class}

def doctor():
    versions = {}
    for pkg in ("torch", "torchvision", "open_clip_torch", "soundfile", "numpy", "huggingface_hub", "safetensors"):
        try: versions[pkg] = importlib.metadata.version(pkg)
        except importlib.metadata.PackageNotFoundError: versions[pkg] = None
    devices = []
    if versions["torch"]:
        import torch
        if torch.cuda.is_available():
            for i in range(torch.cuda.device_count()):
                d = torch.cuda.get_device_properties(i)
                devices.append({"index":i,"name":d.name,"total_vram_bytes":d.total_memory})
    return {"installed": versions, "cuda": devices, "model_loaded": False}

class LocalClap:
    def __init__(self, path, model, device):
        import numpy as np
        import torch
        import open_clip
        import soundfile as sf
        self.np, self.torch, self.sf = np, torch, sf
        self.device = torch.device(device)
        require(self.device.type == "cpu" or (self.device.type == "cuda" and torch.cuda.is_available()), "requested device unavailable")
        root = Path(path).resolve(strict=True)
        require(root.is_dir(), "model directory missing")
        weights = root/"open_clip_model.safetensors"
        config = root/"open_clip_config.json"
        require(weights.is_file() and config.is_file() and set(root.glob("*.safetensors"))=={weights} and not any(root.glob("*.bin")) and not any(root.glob("*.pt")),
                "expected local OpenCLIP safetensors/config only")
        self.provenance={**verify_model(root,model),"device":str(self.device),
                         "versions":doctor()["installed"]}
        if self.device.type=="cuda":
            torch.cuda.reset_peak_memory_stats(self.device)
        started=time.perf_counter()
        identifier="local-dir:"+str(root)
        self.model, prep = open_clip.create_model_from_pretrained(identifier, device=self.device)
        self.model.eval(); self.transform = prep()
        tokenizer = open_clip.get_tokenizer(identifier)
        self.centers={}
        with torch.inference_mode():
            for name, mapping in (("family",FAMILY),("structure",STRUCTURE)):
                names=list(mapping)
                vectors=[]
                for label in names:
                    emb=self.model.encode_text(tokenizer(mapping[label]).to(self.device),normalize=True)
                    vectors.append(torch.nn.functional.normalize(emb.mean(0),dim=0))
                self.centers[name]=(names,torch.stack(vectors))
        self.load_seconds=time.perf_counter()-started

    def inspect(self,data):
        """Check technical validity before any semantic inference; not a mastering operation."""
        np, sf = self.np, self.sf
        try:
            info=sf.info(io.BytesIO(data))
        except (RuntimeError, ValueError):
            return "reject",None
        if info.frames<=0 or info.samplerate<8000 or info.samplerate>192000 or not 1<=info.channels<=8:
            return "reject",None
        if info.frames/info.samplerate>30:
            return "abstain",None
        try:
            wave, rate=sf.read(io.BytesIO(data),dtype="float32",always_2d=True)
        except (RuntimeError, ValueError):
            return "reject",None
        if len(wave)!=info.frames or not np.isfinite(wave).all() or np.max(np.abs(wave))>1.01:
            return "reject",None
        ac=wave-wave.mean(axis=0,keepdims=True)
        power=np.mean(ac**2,axis=0)
        if float(np.max(np.abs(ac)))<1/32768:
            return "reject",None
        mono=wave.mean(axis=1)
        mono_ac=mono-mono.mean()
        # Avoid phase cancellation swallowing genuine stereo. This is
        # an explicit model-input choice, never modify the original.
        strongest=int(power.argmax())
        policy="mono_mean"
        if np.mean(mono_ac**2)<float(power[strongest])*0.05:
            mono=wave[:,strongest]; policy="strongest_channel"
        # Leave native untrimmed audio otherwise. A short silent tail provides
        # one model window for very short hits, without repeating/transposing.
        if len(mono)<rate:
            mono=np.pad(mono,(0,rate-len(mono)))
            policy += "+pad_to_1s"
        return "ok",(mono.astype("float32"),rate,policy)

    def predict(self,data,margin):
        status, content=self.inspect(data)
        if status!="ok":
            return {"family":status,"structure":status,"reason":"invalid_pcm" if status=="reject" else "duration_over_30s"}
        mono, rate, policy=content
        torch=self.torch
        with torch.inference_mode():
            transformed=self.transform((torch.from_numpy(mono[None,:]),rate))
            batch={k:v[None].to(self.device) for k,v in transformed.items()}
            value=self.model.encode_audio(batch,normalize=True)[0]
            result={"input_policy":policy}
            for name,(labels,centers) in self.centers.items():
                scores=dict(zip(labels,(centers@value).cpu().tolist()))
                result[name]=choose(scores,margin)
        return result

def evaluate(args):
    root=Path(args.root).resolve(strict=True)
    require(root.is_dir() and root!=Path(root.anchor),"invalid corpus root")
    ref=validate(json.loads(bounded_read(root,args.labels,5*1024*1024)))
    chosen=[x for x in ref if x["split"]==args.split]
    require(bool(chosen),"empty split")
    require(0<=args.margin<=2,"invalid margin")
    model=LocalClap(args.model_dir,args.model,args.device)
    records=[]; pairs=[]; raw_pairs=[]; structure_pairs=[]
    started=time.perf_counter()
    for r in chosen:
        data=bounded_read(root,r["file"],MAX_BYTES)
        require(sha256(data)==r["sha256"],"SHA mismatch for "+r["id"])
        pred=model.predict(data,args.margin)
        f=pred["family"]; st=pred["structure"]
        f_pred=f["prediction"] if isinstance(f,dict) else f
        s_pred=st["prediction"] if isinstance(st,dict) else st
        if r["type"] not in ("loop","multi-sound"):
            pairs.append((r["type"],f_pred));raw_pairs.append((r["type"],f["top"] if isinstance(f,dict) else f))
        structure=r.get("category") or (r["type"] if r["type"] in ("loop","multi-sound") else None)
        if structure: structure_pairs.append((structure,s_pred))
        records.append({"id":r["id"],"truth":r["type"],"structure_truth":structure,**pred})
    if model.device.type=="cuda":model.torch.cuda.synchronize(model.device)
    elapsed=time.perf_counter()-started
    return {"schemaVersion":1,"qualification":"experimental zero-shot, no calibrated confidence, no auto-filing",
            "model":model.provenance,"split":args.split,"groups":len({r["group"] for r in chosen}),
            "rows":len(chosen),"margin_illustrative":args.margin,"family":metrics(pairs),"raw_family_top1":metrics(raw_pairs),
            "structure":metrics(structure_pairs),"model_load_seconds":model.load_seconds,"inference_seconds_including_decode":elapsed,
            "files_per_second":len(chosen)/max(elapsed,1e-9),
            "peak_cuda_allocated_bytes":model.torch.cuda.max_memory_allocated(model.device) if model.device.type=="cuda" else None,
            "peak_cuda_reserved_bytes":model.torch.cuda.max_memory_reserved(model.device) if model.device.type=="cuda" else None,
            "decisions":records}

def selftest():
    assert choose({"kick":.6,"snare":.58},.05)["prediction"]=="abstain"
    assert choose({"kick":.8,"snare":.6},.05)["prediction"]=="kick"
    assert choose({"other":.8,"kick":.6},.05)["prediction"]=="abstain"
    m=metrics([("kick","kick"),("snare","kick"),("reject","kick"),("kick","abstain")])
    assert m["unsafe_accepted_reject"]==1 and m["per_class"]["kick"]["precision"]==1/3 and m["coverage"]==.75
    with tempfile.TemporaryDirectory(prefix="resonance-clap-check-") as tmp:
        root=Path(tmp).resolve()
        (root/"a.wav").write_bytes(b"synthetic fixture bytes only")
        (root/"b.wav").write_bytes(b"separate fixture bytes")
        a={"id":"a","file":"a.wav","sha256":sha256((root/"a.wav").read_bytes()),"group":"g1","split":"calibration","type":"kick"}
        b={"id":"b","file":"b.wav","sha256":sha256((root/"b.wav").read_bytes()),"group":"g2","split":"test","type":"reject"}
        assert len(validate({"schemaVersion":1,"entries":[a,b]}))==2
        for bad in ([a,{**b,"group":"g1"}],[a,{**b,"sha256":a["sha256"]}]):
            try: validate({"schemaVersion":1,"entries":bad});raise AssertionError("invalid labels accepted")
            except ValueError: pass
        try: bounded_read(root,"../bad.wav",100);raise AssertionError("path escape accepted")
        except ValueError: pass
        try:
            (root/"link.wav").symlink_to(root/"a.wav")
            try: bounded_read(root,"link.wav",100);raise AssertionError("symlink accepted")
            except ValueError: pass
        except OSError: pass
        assert sha256(bounded_read(root,"a.wav",100))==a["sha256"]
    return {"selftest":"PASS","model_loaded":False,"tests":"path confinement, label groups, duplicate hashes, margins, abstention and confusion matrix"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--selftest",action="store_true");p.add_argument("--doctor",action="store_true")
    p.add_argument("--root");p.add_argument("--labels",default="labels.json")
    p.add_argument("--split",choices=sorted(SPLITS),default="calibration")
    p.add_argument("--model",choices=sorted(MODELS),default="small")
    p.add_argument("--model-dir");p.add_argument("--device",default="cpu");p.add_argument("--margin",type=float,default=.05)
    args=p.parse_args()
    if args.selftest: result=selftest()
    elif args.doctor: result=doctor()
    else:
        require(args.root and args.model_dir,"explicit corpus and pinned model directory required")
        result=evaluate(args)
    print(json.dumps(result,ensure_ascii=False,allow_nan=False,indent=2))

if __name__=="__main__":
    try: main()
    except Exception as e:
        # Keep machine-local paths and filenames out of shareable stdout.
        print(json.dumps({"error_type":type(e).__name__,"detail":"Evaluation failed; inspect local environment/reference/model and rerun."}))
        raise SystemExit(2)
