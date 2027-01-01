#!/usr/bin/env python3
"""Reproducible qualification bench for the hybrid triage engine (v2, N92).

For each requested CLAP2 model on the same frozen corpus:
  - COLD cache pass on the test split (embeddings computed), then WARM passes;
  - supervised heads fitted on the TRAIN partition only, PER-FAMILY thresholds
    calibrated on the CALIBRATION partition only (never test);
  - evaluation on the frozen TEST split (hybrid decisions);
  - CPU pass loading the SAME head file + SAME embedding cache: decisions must be
    identical GPU vs CPU, decision by decision;
  - timing, throughput, VRAM peak, extrapolation to the full library;
  - optional eval-tri-reference.mts baseline JSONs (same corpus/test split).

Read-only: never modifies any sound. Writes one JSON per model + aggregate.

    python tools/run-ia-bench.py --corpus <corpus> --cache-dir <cache> \
        --out-dir docs/audits/2027-01-01 --device cuda:0 \
        --baseline-test ... --baseline-calibration ...
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import numpy as np
import hybrid_tri as h
import clap2_model_spec as model_spec


def snapshot_dir(cache_dir: Path, model: str) -> Path:
    rev = model_spec.MODELS[model][1]
    repo = model_spec.MODELS[model][0].replace("/", "--")
    p = cache_dir / f"models--{repo}" / "snapshots" / rev
    if not p.is_dir():
        raise SystemExit(f"snapshot missing for {model}: {p}")
    return p


def load_head_file(path: Path):
    raw = json.loads(path.read_text())
    import hashlib
    blob = json.dumps({k: v for k, v in raw.items() if k != "head_sha256"}, sort_keys=True)
    assert hashlib.sha256(blob.encode()).hexdigest() == raw["head_sha256"], "head SHA mismatch"
    def to_head(hh):
        hh = dict(hh)
        hh["W"] = np.array(hh["W"], dtype=np.float32)
        hh["b"] = np.array(hh["b"], dtype=np.float32)
        for k in ("dsp_mean", "dsp_std"):
            if hh.get(k) is not None:
                hh[k] = np.array(hh[k], dtype=np.float64)
        return hh
    return {"zs_margin": raw.get("zs_margin", 0.05), "head_sha256": raw["head_sha256"],
            "family": to_head(raw["family"]), "structure": to_head(raw["structure"])}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--cache-dir", default=None, help="defaut: $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/clap2-cache, puis ~/Models/clap2-cache")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--models", default="small,medium,large")
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--margin", type=float, default=0.05)
    ap.add_argument("--cpu-subset", type=int, default=60)
    ap.add_argument("--baseline-test")
    ap.add_argument("--baseline-calibration")
    args = ap.parse_args()
    if getattr(args, "cache_dir", None) is None:
        args.cache_dir = str(h.default_cache_dir())

    root = Path(args.corpus).resolve(strict=True)
    cache_dir = Path(args.cache_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    aggregate = {"schemaVersion": 2, "corpus": str(root), "device": args.device,
                 "margin": args.margin, "taxonomy": h.TAXONOMY_VERSION,
                 "models": {}, "baseline": {}, "started": time.strftime("%Y-%m-%dT%H:%M:%S")}

    for model in [m.strip() for m in args.models.split(",") if m.strip()]:
        snap = snapshot_dir(cache_dir, model)
        # COLD pass: fresh cache file, test split only (embeddings computed)
        cold_cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}-cold.json")
        cold_engine = h.HybridEngine(str(snap), model, args.device, cold_cache)
        t0 = time.perf_counter()
        cold = h.evaluate_corpus(cold_engine, root, "labels.json", "test", args.margin)
        cold_wall = time.perf_counter() - t0
        cold_cache.save()

        # MAIN pass: shared cache, train heads (train partition), calibrate per-family
        # thresholds (calibration partition), evaluate test + calibration
        cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}.json")
        engine = h.HybridEngine(str(snap), model, args.device, cache)
        t0 = time.perf_counter()
        head = h.train_heads(engine, root, "labels.json", args.margin)
        cache.save()
        test = h.evaluate_corpus(engine, root, "labels.json", "test", args.margin)
        calib = h.evaluate_corpus(engine, root, "labels.json", "calibration", args.margin)
        cache.save()
        head_file = cache_dir / f"head-{model}-{h.TAXONOMY_VERSION}.json"

        # WARM re-run of the test split (cache hit): throughput without embedding
        t0 = time.perf_counter()
        warm = h.evaluate_corpus(engine, root, "labels.json", "test", args.margin)
        warm_wall = time.perf_counter() - t0

        # N92: CPU engine, SAME head file + SAME cache -> decisions must match GPU 1:1
        cpu_cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}.json")  # shared read
        cpu_engine = h.HybridEngine(str(snap), model, "cpu", cpu_cache)
        cpu_engine.set_head(load_head_file(head_file))
        cpu_test = h.evaluate_corpus(cpu_engine, root, "labels.json", "test", args.margin)
        gpu_dec = {d["id"]: (d["family"], d["structure"]) for d in test["decisions"]}
        cpu_dec = {d["id"]: (d["family"], d["structure"]) for d in cpu_test["decisions"]}
        mismatches = [i for i in gpu_dec if gpu_dec[i] != cpu_dec.get(i)]
        # CPU timing on a bounded subset with its own cache (cold CPU embeddings)
        cpu_cold_cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}-cpu-cold.json")
        cpu_cold = h.HybridEngine(str(snap), model, "cpu", cpu_cold_cache)
        cpu_cold.set_head(load_head_file(head_file))
        rows = h.pilot.validate(json.loads(h.pilot.bounded_read(root, "labels.json", 5 * 1024 * 1024)))
        subset = [r for r in rows if r["split"] == "test"][: args.cpu_subset]
        tc0 = time.perf_counter()
        for r in subset:
            data = h.pilot.bounded_read(root, r["file"], h.MAX_BYTES)
            cpu_cold.analyze_bytes(data, args.margin)
        cpu_elapsed = time.perf_counter() - tc0
        cpu_cold_cache.save()

        f = test["family"]
        entry = {"model": {"name": model, "revision": engine.rev, "sha256": engine.model_sha, "snapshot": str(snap)},
                 "head_sha256": head["head_sha256"],
                 "head_provenance": head["provenance"],
                 "per_family_thresholds": head["family"]["thresholds"],
                 "per_family_calibration": head["family"]["calibration"],
                 "test": {k: test[k] for k in ("family", "structure", "proposed_family", "zero_shot_only_family",
                                               "files_per_second", "inference_seconds", "peak_cuda_allocated_bytes",
                                               "est_seconds_for_%d_files" % h.LIBRARY_ESTIMATE)},
                 "calibration": {"family": calib["family"]["per_class"]},
                 "cold_cache": {"wall_seconds": round(cold_wall, 2), "files_per_second": cold["files_per_second"]},
                 "warm_cache": {"wall_seconds": round(warm_wall, 2), "files_per_second": warm["files_per_second"]},
                 "cpu_gpu_decision_mismatches": len(mismatches),
                 "cpu_fallback": {"files": len(subset), "seconds": round(cpu_elapsed, 2),
                                  "files_per_second": round(len(subset) / max(cpu_elapsed, 1e-9), 2),
                                  "est_seconds_for_%d_files" % h.LIBRARY_ESTIMATE:
                                      round(h.LIBRARY_ESTIMATE / max(len(subset) / max(cpu_elapsed, 1e-9), 1e-9), 1)},
                 "wall_seconds": round(time.perf_counter() - t0, 1)}
        aggregate["models"][model] = entry
        (out_dir / f"hybrid-{model}-bench.json").write_text(json.dumps(entry, ensure_ascii=False, indent=1, allow_nan=False))
        p = test["proposed_family"]
        print(f"[{model}] test n={test['rows']} proposed prec={p['precision']} cov={p['coverage_of_valid']:.3f} "
              f"mismatches_cpu_gpu={len(mismatches)} cold={cold['files_per_second']:.1f}f/s warm={warm['files_per_second']:.1f}f/s "
              f"vram_Mo={round((test['peak_cuda_allocated_bytes'] or 0)/2**20)} cpu={entry['cpu_fallback']['files_per_second']:.1f}f/s", flush=True)

    for key, path in (("test", args.baseline_test), ("calibration", args.baseline_calibration)):
        if path and Path(path).is_file():
            b = json.loads(Path(path).read_text())
            aggregate["baseline"][key] = {k: b[k] for k in ("rows", "groups", "named", "blind", "guarded",
                                                            "categoryBlindCorrect", "categoryLabeled")}
    (out_dir / "ia-bench-2027-01-01.json").write_text(json.dumps(aggregate, ensure_ascii=False, indent=1, allow_nan=False))
    print(json.dumps({"done": True, "out": str(out_dir / "ia-bench-2027-01-01.json")}, indent=1))


if __name__ == "__main__":
    main()
