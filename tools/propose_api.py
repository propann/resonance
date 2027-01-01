#!/usr/bin/env python3
"""API de proposition UNIQUE pour l'UI Resonance (PR #17).

One read-only JSON document per call, merging:
  - hybrid analysis (family/structure/status/reasons, per-family thresholds,
    head schemaVersion 2 pinned by SHA-256, identical on CPU/GPU);
  - CLAP2 text search (explicit cosine, FR/EN) when --query is given;
  - dedup: exact PCM groups + near-duplicate clusters (REPORT ONLY);
  - kit proposal (24 pads, convention layout) and slice proposal (loop onsets).

Nothing is ever moved, renamed, deleted or rewritten. The output file is
created exclusively (O_EXCL) outside the analyzed root and the cache dir.
Progress goes to stderr as JSONL; SIGINT cancels and writes a partial doc.

    python tools/propose_api.py --selftest
    python tools/propose_api.py --dir <folder> --index <index.json> --head <head.json> \
        --model small --model-dir <snapshot> --cache-dir <cache> --device cuda:0 \
        [--query "caisse claire sèche"] [--top-k 10] --out proposal.json
"""
from __future__ import annotations

import argparse
import json
import os
import signal
import sys
import time
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import hybrid_tri as h
import clap2_search as cs
import clap2_model_spec as model_spec

# 24-pad layout aligned with src/services/op1KitPlacement.ts PAD_SUGGESTED_FAMILY
# (kicks 1-3, snares 4-5, claps 6-7, hats 8-10, cymbal 11, percs 12-14,
#  808/bass 15-16, pad/lead/vocal 17-21, fx/loop 22-24).
PAD_FAMILIES = (["kick"] * 3 + ["snare"] * 2 + ["clap"] * 2 + ["hihat"] * 3 + ["cymbal"]
                + ["percussion"] * 3 + ["808", "bass"] + ["pad", "lead", "vocal", "fx", "loop"]
                + ["fx", "loop", "other"])


def kit_proposal(items: list[dict], query_cos: dict[str, float] | None) -> dict:
    """Assign one candidate per pad by family; unfilled/uncertain pads are
    marked 'a-verifier'. Pure proposal, no file touched."""
    by_fam: dict[str, list[dict]] = {}
    for it in items:
        if it["status"] == "ok" and it["family"] not in ("abstain", "reject"):
            by_fam.setdefault(it["family"], []).append(it)
    def rank(it):
        return (query_cos or {}).get(it["sha256"], 0.0)
    # each pad of a family consumes the NEXT best unused candidate
    queues = {fam: sorted(lst, key=rank, reverse=True) for fam, lst in by_fam.items()}
    pads = []
    for i, fam in enumerate(PAD_FAMILIES, start=1):
        q = queues.get(fam, [])
        if q:
            c = q.pop(0)
            pads.append({"pad": i, "family": fam, "file": c["file"], "sha256": c["sha256"],
                         "status": "proposed"})
        else:
            pads.append({"pad": i, "family": fam, "status": "a-verifier"})
    return {"layout": "op1-og-24-pads (PAD_SUGGESTED_FAMILY)", "pads": pads,
            "filled": sum(1 for p in pads if p["status"] == "proposed"),
            "note": "proposal only - OP-1 OG materialization is a separate audited step"}


def slice_proposal(item: dict) -> dict | None:
    """For loop-structure items: propose slice markers at measured onsets.
    Times come from DSP features (physical units); nothing is written."""
    f = item.get("features") or {}
    if item.get("structure") != "loop":
        return None
    return {"file": item["file"], "proposed_slices": int(f.get("onset_count") or 0),
            "bpm_measured": f.get("bpm"), "duration_s": f.get("duration_s"),
            "note": "slice markers proposed from measured onsets; no file modified"}


def cmd_selftest():
    items = [
        {"file": "k1.wav", "sha256": "a" * 64, "family": "kick", "structure": "one-shot", "status": "ok", "features": {}},
        {"file": "k2.wav", "sha256": "b" * 64, "family": "kick", "structure": "one-shot", "status": "ok", "features": {}},
        {"file": "s1.wav", "sha256": "c" * 64, "family": "snare", "structure": "one-shot", "status": "ok", "features": {}},
        {"file": "l1.wav", "sha256": "d" * 64, "family": "loop", "structure": "loop", "status": "ok",
         "features": {"onset_count": 8, "bpm": 120.0, "duration_s": 4.0}},
        {"file": "x.wav", "sha256": "e" * 64, "family": "abstain", "structure": "abstain", "status": "ok", "features": {}},
    ]
    kp = kit_proposal(items, {"a" * 64: 0.9, "b" * 64: 0.1})
    assert kp["pads"][0]["file"] == "k1.wav" and kp["pads"][0]["pad"] == 1
    assert kp["pads"][1]["file"] == "k2.wav"
    assert kp["pads"][3]["file"] == "s1.wav"  # pad 4 = snare
    assert kp["pads"][10]["status"] == "a-verifier"  # no cymbal
    assert kp["filled"] == 4
    sp = slice_proposal(items[3])
    assert sp and sp["proposed_slices"] == 8 and sp["bpm_measured"] == 120.0
    assert slice_proposal(items[0]) is None
    assert len(PAD_FAMILIES) == 24
    return {"selftest": "PASS", "checks": "kit layout 24 pads by family + query cosine ranking, a-verifier slots, slice proposal from measured onsets, loop-only"}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--dir"); ap.add_argument("--index"); ap.add_argument("--head")
    ap.add_argument("--model", default="small"); ap.add_argument("--model-dir")
    ap.add_argument("--cache-dir", default=None, help="defaut: $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/clap2-cache, puis ~/Models/clap2-cache")
    ap.add_argument("--device", default="cuda:0"); ap.add_argument("--margin", type=float, default=0.05)
    ap.add_argument("--query"); ap.add_argument("--top-k", type=int, default=10)
    ap.add_argument("--out"); ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()
    if getattr(args, "cache_dir", None) is None:
        args.cache_dir = str(h.default_cache_dir())

    if args.selftest:
        print(json.dumps(cmd_selftest(), indent=1))
        return

    root = Path(args.dir).resolve(strict=True)
    cache_root = Path(args.cache_dir).resolve(strict=False)
    out_path = h.safe_report_path(args.out, [root, cache_root]) if args.out else None

    idx = cs.load_index(Path(args.index).resolve(strict=True)) if args.index else None
    index_rows, index_M = cs.index_matrix(idx) if idx else ([], np.zeros((0, 0)))
    file_to_emb_row = {r["file"]: i for i, r in enumerate(index_rows)}

    cache = h.EmbeddingCache(cache_root / f"embeddings-{args.model}.json")
    engine = h.HybridEngine(args.model_dir, args.model, args.device, cache)
    if args.head:
        raw = json.loads(Path(args.head).read_text())
        import hashlib
        blob = json.dumps({k: v for k, v in raw.items() if k != "head_sha256"}, sort_keys=True)
        assert hashlib.sha256(blob.encode()).hexdigest() == raw["head_sha256"], "head SHA mismatch"
        def to_head(hh):
            hh = dict(hh)
            hh["W"] = np.array(hh["W"], dtype=np.float32); hh["b"] = np.array(hh["b"], dtype=np.float32)
            for k in ("dsp_mean", "dsp_std"):
                if hh.get(k) is not None:
                    hh[k] = np.array(hh[k], dtype=np.float64)
            return hh
        engine.set_head({"zs_margin": raw.get("zs_margin", 0.05), "head_sha256": raw["head_sha256"],
                         "family": to_head(raw["family"]), "structure": to_head(raw["structure"])})

    q_emb = None
    if args.query:
        q_emb = cs.TextEncoder(args.model_dir, args.model).encode([args.query])[0]

    # dedup clusters over the index (report only)
    dedup = cs.dedup_report(idx, 0.98) if idx else None
    pcm_groups: dict[str, list[str]] = {}
    cluster_of: dict[str, int] = {}
    if idx:
        for g in dedup.get("exact", []):
            for f in g["files"]:
                pcm_groups.setdefault(g["pcm_sha256"], []).append(f)
        # full exact groups (not truncated sample)
        by_pcm: dict[str, list[str]] = {}
        for e in idx["entries"]:
            if e.get("pcm_sha256"):
                by_pcm.setdefault(e["pcm_sha256"], []).append(e["file"])
        pcm_groups = {k: v for k, v in by_pcm.items() if len(v) > 1}
        uf = cs._UF()
        for i, e in enumerate(idx["entries"]):
            if e.get("pcm_sha256"):
                pass
        # near clusters: reuse dedup_report internals on full data
        rows, M = cs.index_matrix(idx)
        if M.size:
            S = M @ M.T
            for a in range(len(rows)):
                for b in range(a + 1, len(rows)):
                    if S[a, b] >= 0.98:
                        uf.union(rows[a]["file"], rows[b]["file"])
        for e in idx["entries"]:
            uf.find(e["file"])
        for e in idx["entries"]:
            cluster_of[e["file"]] = uf.find(e["file"])

    files = sorted(h.iter_corpus_files(root))
    if args.limit:
        files = files[: args.limit]
    cancelled = {"flag": False}
    signal.signal(signal.SIGINT, lambda s, f: cancelled.__setitem__("flag", True))
    items = []
    t0 = time.perf_counter()
    for i, rel in enumerate(files):
        if cancelled["flag"]:
            break
        try:
            data = h.confined_read(root, rel, h.MAX_BYTES)
            d = engine.analyze_bytes(data, args.margin)
            sha = d["sha256"]
            qcos = None
            if q_emb is not None:
                ri = file_to_emb_row.get(rel)
                if ri is not None and index_M.size:
                    qcos = round(float(index_M[ri] @ cs.normalize64(q_emb)), 6)
            items.append({"file": rel, "sha256": sha, "family": d["family"], "structure": d["structure"],
                          "status": d["status"], "reasons": d.get("reasons"),
                          "features": d.get("features"),
                          "query_cosine": qcos,
                          "pcm_duplicates": pcm_groups.get(next((e["pcm_sha256"] for e in idx["entries"] if e["file"] == rel), ""), []) if idx else [],
                          "near_dup_cluster": cluster_of.get(rel) if idx else None})
        except Exception as e:
            items.append({"file": rel, "status": "error", "error": type(e).__name__})
        if (i + 1) % 25 == 0:
            print(json.dumps({"progress": i + 1, "total": len(files)}), file=sys.stderr, flush=True)
    cache.save()

    query_cos = {it["sha256"]: it["query_cosine"] for it in items if it.get("query_cosine") is not None}
    result = {"schemaVersion": 1, "mode": "proposal-read-only", "no_file_was_modified": True,
              "model": {"name": args.model, "revision": engine.rev, "sha256": engine.model_sha},
              "head_sha256": (getattr(engine, "head", None) or {}).get("head_sha256"),
              "index": {"path": str(args.index), "sha256": idx["index_sha256"]} if idx else None,
              "query": args.query, "metric": "cosine (explicit, no confidence)" if args.query else None,
              "device": str(engine.clap.device), "taxonomy": h.TAXONOMY_VERSION,
              "cancelled": cancelled["flag"], "processed": len(items), "total": len(files),
              "seconds": round(time.perf_counter() - t0, 2),
              "search_topk": cs.search(idx, q_emb, args.top_k) if (idx and q_emb is not None) else None,
              "dedup": dedup, "kit": kit_proposal(items, query_cos),
              "slices": [s for s in (slice_proposal(it) for it in items) if s],
              "items": items}
    if out_path:
        h.write_report_exclusive(out_path, json.dumps(result, ensure_ascii=False, indent=1))
    print(json.dumps({k: v for k, v in result.items() if k not in ("items", "dedup", "kit", "slices", "search_topk")}, indent=1))


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(json.dumps({"error_type": type(e).__name__, "detail": "local failure; see local logs"}))
        raise SystemExit(2)
