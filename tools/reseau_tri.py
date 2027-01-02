#!/usr/bin/env python3
"""Réseau « famille » du tri IA (v7). Il entend mieux que la tête simple de
`train-tri.py` ; examen dans docs/BENCH-TRI-IA-2027-01-01.md.

    python tools/reseau_tri.py --appris <écoutes.npz> --out <réseau.npz>

`écoutes.npz` : emb (CLAP2 small), dsp (hybrid_tri), y (numéro de famille), classes.
Le réseau rendu se donne à `avis-tri.py --head`.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hybrid_tri as h

SEEDS, EPOCHS, HIDDEN, SCALE = 3, 25, 768, 22.0
# Ce qu'il faut au réseau pour décider SANS mot du fabricant (≈ 90 % de justes ou
# plus à l'examen). Famille absente : jamais seul.
ALONE = {"kick": 0.7, "snare": 0.7, "percussion": 0.7, "lead": 0.8, "vocal": 0.8, "bass": 0.85, "fx": 0.9}


def provenance() -> dict:
    return {"model": "small", "model_sha256": h.model_spec.MODEL_INTEGRITY["small"][1],
            "taxonomy": h.TAXONOMY_VERSION, "dsp_feature_keys": list(h.FEATURE_KEYS)}


def inputs(net: dict, emb: np.ndarray, dsp: np.ndarray) -> np.ndarray:
    return np.concatenate([emb * SCALE, np.clip((dsp - net["mean"]) / net["std"], -6, 6)], 1).astype(np.float32)


def probabilities(net: dict, emb: np.ndarray, dsp: np.ndarray) -> np.ndarray:
    """Sans torch : même réponse sur tous les ordinateurs."""
    x, total = inputs(net, emb, dsp), 0.0
    erf = np.vectorize(math.erf, otypes=[np.float64])
    for w1, b1, w2, b2 in net["layers"]:
        a = (x @ w1.T + b1).astype(np.float64)
        z = (0.5 * a * (1 + erf(a / math.sqrt(2)))) @ w2.T + b2
        z = np.exp(z - z.max(1, keepdims=True))
        total = total + z / z.sum(1, keepdims=True)
    return total / len(net["layers"])


def load(path: Path) -> dict:
    data = path.read_bytes()
    raw = np.load(io.BytesIO(data), allow_pickle=False)
    if "provenance" not in raw or json.loads(str(raw["provenance"])) != provenance():
        raise ValueError("réseau appris pour un autre modèle : refusé (N92)")
    return {"classes": [str(c) for c in raw["classes"]], "mean": raw["mean"], "std": raw["std"], "sha256": hashlib.sha256(data).hexdigest(),
            "layers": [tuple(raw[f"{i}_{n}"] for n in ("1.weight", "1.bias", "4.weight", "4.bias")) for i in range(SEEDS)]}


def learn(emb, dsp, y, classes, device="cuda:0") -> dict:
    import torch
    net = {"mean": dsp.mean(0), "std": dsp.std(0) + 1e-6}
    x, t, k = torch.tensor(inputs(net, emb, dsp), device=device), torch.tensor(y, device=device), len(classes)
    weight = (1 / torch.bincount(t, minlength=k).float().clamp(min=50)) ** 0.5
    weight, saved = weight / weight.mean(), {}
    for seed in range(SEEDS):
        torch.manual_seed(seed)
        rng = np.random.default_rng(seed)
        model = torch.nn.Sequential(torch.nn.Dropout(0.2), torch.nn.Linear(x.shape[1], HIDDEN), torch.nn.GELU(),
                                    torch.nn.Dropout(0.5), torch.nn.Linear(HIDDEN, k)).to(device)
        opt = torch.optim.AdamW(model.parameters(), 1e-3, weight_decay=0.1)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, EPOCHS)
        for _ in range(EPOCHS):
            order = torch.randperm(len(x), device=device)
            for start in range(0, len(x), 512):
                a = order[start:start + 512]
                b, mix = a[torch.randperm(len(a), device=device)], float(rng.beta(0.3, 0.3))
                out = model(x[a] * mix + x[b] * (1 - mix))
                loss = lambda i: torch.nn.functional.cross_entropy(out, t[i], weight=weight, label_smoothing=0.05)
                opt.zero_grad()
                (loss(a) * mix + loss(b) * (1 - mix)).backward()
                opt.step()
            sched.step()
        saved.update({f"{seed}_{n}": v.cpu().numpy() for n, v in model.state_dict().items()})
    return {"classes": np.array(classes), **net, **saved, "provenance": np.array(json.dumps(provenance()))}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--appris", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--device", default="cuda:0")
    args = ap.parse_args()
    d = np.load(args.appris, allow_pickle=False)
    net = learn(d["emb"], d["dsp"], d["y"], [str(c) for c in d["classes"]], args.device)
    with open(args.out, "xb") as f:
        np.savez(f, **net)
    print(json.dumps({"sons": len(d["y"]), "sha256": load(Path(args.out))["sha256"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
