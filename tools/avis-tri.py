#!/usr/bin/env python3
"""L'IA écoute un dossier de sons et donne un avis par son. Lecture seule.

Le rapport (empreinte SHA-256 → probabilité de chaque famille) est lu par
`machine-tri.mts --avis`. L'IA conseille : c'est la machine à trier qui décide,
en croisant cet avis avec le mot du fabricant.

    python tools/avis-tri.py --dir <bibliothèque/00_RECEPTION> --model-dir <CLAP2 small> \
        --head <réseau.npz ou tête.json> --out <avis.json>
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hybrid_tri as h
import reseau_tri

spec = importlib.util.spec_from_file_location("train_tri", Path(__file__).resolve().parent / "train-tri.py")
train = importlib.util.module_from_spec(spec)
spec.loader.exec_module(train)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("--dir", "--model-dir", "--head", "--out"):
        ap.add_argument(name, required=True)
    ap.add_argument("--device", default="cuda:0")
    args = ap.parse_args()
    root = Path(args.dir).resolve(strict=True)
    out = h.safe_report_path(args.out, [root])
    clap = h.pilot.LocalClap(args.model_dir, "small", args.device)
    engine = SimpleNamespace(model_name="small", rev=h.model_spec.MODELS["small"][1], model_sha=h.model_spec.MODEL_INTEGRITY["small"][1])
    network = args.head.endswith(".npz")
    loaded = reseau_tri.load(Path(args.head)) if network else h.load_head(Path(args.head), engine)
    head = loaded if network else loaded["family"]
    rows = [(rel, "", "") for rel in h.iter_corpus_files(root)]
    emb, dsp, kept = train.listen(root, rows, clap, lambda text: print(text, file=sys.stderr, flush=True))
    proba = (reseau_tri if network else train).probabilities(head, emb, dsp)
    sounds = {hashlib.sha256((root / rel).read_bytes()).hexdigest(): [round(float(p), 4) for p in row]
              for rel, row in zip(kept[:, 0], proba)}
    h.write_report_exclusive(out, json.dumps({"schemaVersion": 1, "head_sha256": loaded["sha256" if network else "head_sha256"], "classes": head["classes"],
                                              **({"alone": reseau_tri.ALONE} if network else {"thresholds": head["thresholds"]}), "sounds": sounds}))
    print(json.dumps({"fichiers": len(rows), "ecoutes": len(kept), "sons_differents": len(sounds)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
