#!/usr/bin/env python3
"""Explicit weights-only acquisition for the pinned local classifier.
No audio, dataset, remote code or paid inference. Use only a separate model cache.
"""
import argparse
import json
from pathlib import Path
from clap2_model_spec import MODELS, TOKENIZER_SHA, verify_model

p=argparse.ArgumentParser(description=__doc__)
p.add_argument("--model",choices=sorted(MODELS),default="small")
p.add_argument("--cache-dir")
p.add_argument("--verify-only",help="Verify an already acquired local directory; no network.")
args=p.parse_args()
if args.verify_only:
    target=Path(args.verify_only).resolve(strict=True)
else:
    if not args.cache_dir: p.error("--cache-dir is required for explicit download")
    from huggingface_hub import snapshot_download
    repo,revision=MODELS[args.model]
    files=["open_clip_model.safetensors","open_clip_config.json",*TOKENIZER_SHA]
    target=Path(snapshot_download(repo,revision=revision,cache_dir=args.cache_dir,allow_patterns=files,token=False))
info=verify_model(target,args.model)
print(json.dumps({"local_snapshot":str(target),"provenance":info,"verified":True},indent=2))
