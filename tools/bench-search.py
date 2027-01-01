#!/usr/bin/env python3
"""Benchmark of the local CLAP2 text search + dedup (PR #17).

Per model, on the frozen corpus:
  - build the versioned embedding index over ALL entries (embeddings reused
    from the SHA-keyed cache; cold entries computed once);
  - text search: FR and EN query per family, precision@5/@10 on the TEST
    partition only (relevant = label type == query family); cosine only;
  - near-duplicate detection: threshold calibrated on TRAIN+CALIBRATION pairs
    (same group = positive), evaluated on TEST pairs; exact PCM dedup counts;
  - search is run twice to confirm determinism; text queries are encoded on
    CPU in float64 by design, so results do not depend on the GPU (N92).

Read-only. Writes one JSON per model + an aggregate into --out-dir.

    python tools/bench-search.py --corpus <corpus> --cache-dir <cache> \
        --out-dir docs/audits/2027-01-01 --models small,medium,large --device cuda:0
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import hybrid_tri as h
import clap2_search as cs
import clap2_model_spec as model_spec


def snapshot_dir(cache_dir: Path, model: str) -> Path:
    rev = model_spec.MODELS[model][1]
    repo = model_spec.MODELS[model][0].replace("/", "--")
    p = cache_dir / f"models--{repo}" / "snapshots" / rev
    if not p.is_dir():
        raise SystemExit(f"snapshot missing for {model}: {p}")
    return p


def pairs_from_labels(rows, partition, max_pos=1500, max_neg=1500, seed=7):
    """Positive pairs: same group_key, different file (variants of one source).
    Negative pairs: different group_key. PCM-identical pairs are exact dups,
    counted separately."""
    rng = np.random.default_rng(seed)
    by_group: dict[str, list] = {}
    for r in rows:
        if r["split"] == "test" and partition != "test":
            continue
        if r.get("partition", r["split"]) != partition and partition != "all":
            continue
        by_group.setdefault(r["group"], []).append(r)
    pos, neg = [], []
    groups = list(by_group)
    for g in groups:
        mem = by_group[g]
        for a in range(len(mem)):
            for b in range(a + 1, len(mem)):
                if len(pos) < max_pos:
                    pos.append((mem[a], mem[b]))
    allrows = [r for g in groups for r in by_group[g]]
    tries = 0
    while len(neg) < max_neg and tries < max_neg * 20:
        tries += 1
        a, b = allrows[rng.integers(len(allrows))], allrows[rng.integers(len(allrows))]
        if a["group"] != b["group"]:
            neg.append((a, b))
    return pos, neg


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--corpus", required=True)
    ap.add_argument("--cache-dir", default=None, help="defaut: $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/clap2-cache, puis ~/Models/clap2-cache")
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--models", default="small,medium,large")
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--top-k", type=int, default=10)
    args = ap.parse_args()
    if getattr(args, "cache_dir", None) is None:
        args.cache_dir = str(h.default_cache_dir())

    root = Path(args.corpus).resolve(strict=True)
    cache_dir = Path(args.cache_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    labels = json.loads((root / "labels.json").read_text())["entries"]
    by_file = {r["file"]: r for r in labels}
    aggregate = {"schemaVersion": 1, "kind": "clap2-search-bench", "corpus": str(root),
                 "taxonomy": h.TAXONOMY_VERSION, "models": {}, "started": time.strftime("%Y-%m-%dT%H:%M:%S")}

    for model in [m.strip() for m in args.models.split(",") if m.strip()]:
        snap = snapshot_dir(cache_dir, model)
        t0 = time.perf_counter()
        index_path = out_dir / f"index-{model}-{h.TAXONOMY_VERSION}.json"
        if index_path.exists():
            index_path.unlink()
        info = cs.build_index(root, model, str(snap), cache_dir, args.device, index_path)
        build_s = time.perf_counter() - t0
        idx = cs.load_index(index_path)
        rows, M = cs.index_matrix(idx)
        file_row = {r["file"]: i for i, r in enumerate(rows)}
        te = cs.TextEncoder(str(snap), model)

        # --- text search precision@k on TEST partition
        test_rows = [r for r in labels if r["split"] == "test"]
        test_set = set(r["file"] for r in test_rows)
        search_metrics = {}
        t1 = time.perf_counter()
        for fam, (qfr, qen) in cs.QUERIES_FR_EN.items():
            embs = te.encode([qfr, qen])
            for lang, q, emb in (("fr", qfr, embs[0]), ("en", qen, embs[1])):
                res = cs.search(idx, emb, args.top_k)
                # restrict to test files
                res_test = [x for x in res if x["file"] in test_set]
                p5 = np.mean([1.0 if by_file[x["file"]]["type"] == fam else 0.0 for x in res_test[:5]]) if res_test[:5] else None
                p10 = np.mean([1.0 if by_file[x["file"]]["type"] == fam else 0.0 for x in res_test[:10]]) if res_test[:10] else None
                search_metrics[f"{fam}/{lang}"] = {"p@5": round(float(p5), 4) if p5 is not None else None,
                                                   "p@10": round(float(p10), 4) if p10 is not None else None,
                                                   "n_test_retrieved": len(res_test)}
        search_wall = time.perf_counter() - t1
        # determinism: run again, must be identical
        res_a = cs.search(idx, te.encode([cs.QUERIES_FR_EN["kick"][0]])[0], args.top_k)
        res_b = cs.search(idx, te.encode([cs.QUERIES_FR_EN["kick"][0]])[0], args.top_k)
        deterministic = res_a == res_b
        macro = {}
        for lang in ("fr", "en"):
            vals5 = [v["p@5"] for k, v in search_metrics.items() if k.endswith("/" + lang) and v["p@5"] is not None]
            vals10 = [v["p@10"] for k, v in search_metrics.items() if k.endswith("/" + lang) and v["p@10"] is not None]
            macro[lang] = {"p@5_macro": round(float(np.mean(vals5)), 4), "p@10_macro": round(float(np.mean(vals10)), 4)}

        # --- near-duplicate detection: calibrate on train+calibration, eval on test
        emb_of = {e["file"]: rows[i] for e, i in zip(rows, range(len(rows)))}
        Mfull = M
        def pair_cos(a, b):
            ra, rb = file_row.get(a["file"]), file_row.get(b["file"])
            if ra is None or rb is None:
                return None
            return float(Mfull[ra] @ Mfull[rb])
        pos_tr, neg_tr = pairs_from_labels(labels, "train")
        pos_ca, neg_ca = pairs_from_labels(labels, "calibration")
        pos_te, neg_te = pairs_from_labels(labels, "test")
        def cos_list(pairs):
            out = []
            for a, b in pairs:
                c = pair_cos(a, b)
                if c is not None:
                    out.append(c)
            return out
        pos_cal = cos_list(pos_tr + pos_ca)
        neg_cal = cos_list(neg_tr + neg_ca)
        pos_test = cos_list(pos_te)
        neg_test = cos_list(neg_te)
        # calibrate threshold on calibration partitions: precision>=0.98 target else max F1
        best = None
        for i in range(101):
            t = round(0.90 + 0.001 * i, 4)
            tp = sum(1 for c in pos_cal if c >= t); fp = sum(1 for c in neg_cal if c >= t)
            prec = tp / (tp + fp) if tp + fp else 1.0
            rec = tp / len(pos_cal) if pos_cal else 0.0
            f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
            if prec >= 0.98 and (best is None or rec > best[1]):
                best = (t, rec, prec, "target")
            if best is None or best[3] == "f1" and f1 > best[4]:
                if best is None or best[3] == "f1":
                    best = (t, rec, prec, "f1", f1)
        thr = best[0]
        tp = sum(1 for c in pos_test if c >= thr); fp = sum(1 for c in neg_test if c >= thr)
        prec_te = tp / (tp + fp) if tp + fp else None
        rec_te = tp / len(pos_test) if pos_test else None
        f1_te = 2 * prec_te * rec_te / (prec_te + rec_te) if prec_te and rec_te else None
        dedup = cs.dedup_report(idx, 0.98)
        entry = {"model": {"name": model, "revision": model_spec.MODELS[model][1],
                           "sha256": model_spec.MODEL_INTEGRITY[model][1]},
                 "index": {k: info[k] for k in ("schemaVersion", "taxonomy", "model", "revision", "model_sha256", "n", "build_seconds", "index_sha256")},
                 "index_build_seconds": round(build_s, 1),
                 "search": {"per_query": search_metrics, "macro": macro, "search_wall_seconds": round(search_wall, 2),
                            "deterministic": deterministic, "metric": "cosine (explicit); text encoded on CPU float64 -> device-independent"},
                 "near_dup": {"threshold_calibrated": thr, "calibration_mode": best[3],
                              "train_pos_pairs": len(pos_cal), "train_neg_pairs": len(neg_cal),
                              "test_pos_pairs": len(pos_test), "test_neg_pairs": len(neg_test),
                              "test_precision": round(prec_te, 4) if prec_te else None,
                              "test_recall": round(rec_te, 4) if rec_te else None,
                              "test_f1": round(f1_te, 4) if f1_te else None,
                              "exact_pcm_groups": dedup["exact_pcm_groups"], "near_dup_pairs_at_0.98": dedup["near_dup_pairs"]}}
        aggregate["models"][model] = entry
        (out_dir / f"search-{model}-bench.json").write_text(json.dumps(entry, ensure_ascii=False, indent=1))
        print(f"[{model}] macro FR {macro['fr']} EN {macro['en']} | near-dup thr={thr} test P/R/F1={prec_te and round(prec_te,3)}/{rec_te and round(rec_te,3)}/{f1_te and round(f1_te,3)} | exact_pcm_groups={dedup['exact_pcm_groups']} build={build_s:.0f}s det={deterministic}", flush=True)

    (out_dir / "search-bench-2027-01-01.json").write_text(json.dumps(aggregate, ensure_ascii=False, indent=1))
    print(json.dumps({"done": True, "out": str(out_dir / "search-bench-2027-01-01.json")}, indent=1))


if __name__ == "__main__":
    main()
