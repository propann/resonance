#!/usr/bin/env python3
"""Reproducible qualification bench for the hybrid triage engine.

Runs, for each requested CLAP2 model on the same frozen corpus:
  - supervised head trained on the CALIBRATION split only (thresholds
    calibrated there), then evaluation on the TEST split (hybrid decision);
  - the zero-shot-only view of the same decisions;
  - timing, throughput, VRAM peak, extrapolation to the full library;
  - one CPU-fallback timing pass on a bounded subset.

Optionally embeds the eval-tri-reference.mts baseline JSON (same corpus, same
test split) for the comparison table. Writes one JSON report per model plus an
aggregate into --out-dir. Never modifies any sound; reads the corpus only.

    python tools/run-ia-bench.py --corpus "C:/Users/azoth/CORPUS-QUALIF-2027-01-01" \
        --cache-dir "C:/Users/azoth/Models/clap2-cache" \
        --out-dir docs/audits/2027-01-01 --device cuda:0 \
        --baseline-test /path/baseline-test.json
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import hybrid_tri as h
import clap2_model_spec as model_spec


def snapshot_dir(cache_dir: Path, model: str) -> Path:
    rev = model_spec.MODELS[model][1]
    repo = model_spec.MODELS[model][0].replace("/", "--")
    p = cache_dir / f"models--{repo}" / "snapshots" / rev
    if not p.is_dir():
        raise SystemExit(f"snapshot missing for {model}: {p}")
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--cache-dir", default=str(Path.home() / "Models" / "clap2-cache"))
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--models", default="small,medium,large")
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--margin", type=float, default=0.05)
    ap.add_argument("--cpu-subset", type=int, default=100, help="files for the CPU fallback timing pass")
    ap.add_argument("--baseline-test")
    ap.add_argument("--baseline-calibration")
    args = ap.parse_args()

    root = Path(args.corpus).resolve(strict=True)
    cache_dir = Path(args.cache_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    aggregate = {"schemaVersion": 1, "corpus": str(root), "device": args.device,
                 "margin": args.margin, "taxonomy": h.TAXONOMY_VERSION,
                 "models": {}, "baseline": {}, "started": time.strftime("%Y-%m-%dT%H:%M:%S")}

    for model in [m.strip() for m in args.models.split(",") if m.strip()]:
        snap = snapshot_dir(cache_dir, model)
        cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}.json")
        engine = h.HybridEngine(str(snap), model, args.device, cache)
        t0 = time.perf_counter()
        head = h.train_heads(engine, root, "labels.json", args.margin)
        cache.save()
        test = h.evaluate_corpus(engine, root, "labels.json", "test", args.margin)
        calib = h.evaluate_corpus(engine, root, "labels.json", "calibration", args.margin)
        cache.save()
        # CPU fallback timing on a bounded subset (same model, device cpu)
        cpu_engine = h.HybridEngine(str(snap), model, "cpu", h.EmbeddingCache(cache_dir / f"embeddings-{model}-cpu.json"))
        rows = h.pilot.validate(json.loads(h.pilot.bounded_read(root, "labels.json", 5 * 1024 * 1024)))
        subset = [r for r in rows if r["split"] == "test"][: args.cpu_subset]
        tc0 = time.perf_counter()
        for r in subset:
            data = h.pilot.bounded_read(root, r["file"], h.MAX_BYTES)
            cpu_engine.analyze_bytes(data, args.margin)
        cpu_elapsed = time.perf_counter() - tc0
        entry = {"model": {"name": model, "revision": engine.rev, "sha256": engine.model_sha,
                           "snapshot": str(snap)},
                 "head_calibration": {"family": head["family"]["calibration"],
                                    "structure": head["structure"]["calibration"]},
                 "test": {k: test[k] for k in ("family", "structure", "zero_shot_only_family", "abstention_rate",
                                               "files_per_second", "inference_seconds",
                                               "peak_cuda_allocated_bytes", "est_seconds_for_%d_files" % h.LIBRARY_ESTIMATE)},
                 "calibration": {k: calib[k] for k in ("family", "files_per_second")},
                 "cpu_fallback": {"files": len(subset), "seconds": round(cpu_elapsed, 2),
                                  "files_per_second": round(len(subset) / max(cpu_elapsed, 1e-9), 2),
                                  "est_seconds_for_%d_files" % h.LIBRARY_ESTIMATE:
                                      round(h.LIBRARY_ESTIMATE / max(len(subset) / max(cpu_elapsed, 1e-9), 1e-9), 1)},
                 "wall_seconds": round(time.perf_counter() - t0, 1)}
        aggregate["models"][model] = entry
        (out_dir / f"hybrid-{model}-bench.json").write_text(json.dumps(entry, ensure_ascii=False, indent=1, allow_nan=False))
        f = entry["test"]["family"]
        print(f"[{model}] test n={test['rows']} hybrid prec={f['precision_accepted']} cov={f['coverage']:.3f} "
              f"zs_prec={entry['test']['zero_shot_only_family']['precision_accepted']} "
              f"f/s={entry['test']['files_per_second']} vram_Mo={round((test['peak_cuda_allocated_bytes'] or 0)/2**20)} "
              f"cpu_f/s={entry['cpu_fallback']['files_per_second']}", flush=True)

    for key, path in (("test", args.baseline_test), ("calibration", args.baseline_calibration)):
        if path and Path(path).is_file():
            b = json.loads(Path(path).read_text())
            aggregate["baseline"][key] = {k: b[k] for k in ("rows", "groups", "named", "blind", "guarded",
                                                            "categoryBlindCorrect", "categoryLabeled")}
    (out_dir / "ia-bench-2027-01-01.json").write_text(json.dumps(aggregate, ensure_ascii=False, indent=1, allow_nan=False))
    print(json.dumps({"done": True, "out": str(out_dir / "ia-bench-2027-01-01.json")}, indent=1))


if __name__ == "__main__":
    main()
