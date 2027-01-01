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
import subprocess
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
#  808/bass 15-16, pad/pad/lead/vocal/vocal 17-21, fx/fx/loop 22-24).
PAD_FAMILIES = (["kick"] * 3 + ["snare"] * 2 + ["clap"] * 2 + ["hihat"] * 3 + ["cymbal"]
                + ["percussion"] * 3 + ["808", "bass", "pad", "pad", "lead", "vocal", "vocal", "fx", "fx", "loop"])


def kit_proposal(items: list[dict], query_cos: dict[str, float] | None) -> dict:
    """One different sound per pad (N96). A pad without a sure candidate stays
    'a-verifier': no copy, no multi-sound file, no second-choice family."""
    queues: dict[str, list[dict]] = {}
    for it in items:
        if it["status"] != "ok":
            continue
        if it["structure"] == "loop":
            queues.setdefault("loop", []).append(it)
        elif it["structure"] == "one-shot" and it["family"] not in ("abstain", "reject"):
            queues.setdefault(it["family"], []).append(it)
    for lst in queues.values():
        lst.sort(key=lambda it: (query_cos or {}).get(it["sha256"], 0.0), reverse=True)
    pads, used = [], set()
    for i, fam in enumerate(PAD_FAMILIES, start=1):
        pad = {"pad": i, "family": fam, "status": "a-verifier"}
        queue = queues.get(fam, [])
        while queue:
            c = queue.pop(0)
            identity = {c["sha256"], c.get("pcm_sha256") or c["sha256"]}
            if used & identity:
                continue
            used |= identity
            pad.update(file=c["file"], sha256=c["sha256"], status="proposed")
            break
        pads.append(pad)
    return {"layout": "op1-og-24-pads (PAD_SUGGESTED_FAMILY)", "pads": pads,
            "filled": sum(1 for p in pads if p["status"] == "proposed"),
            "note": "proposal only - OP-1 OG materialization is a separate audited step"}


def slice_proposals(items: list[dict], root: Path) -> list[dict]:
    """Exact slice regions for loops (N97), measured by the SAME planner as the
    app (tools/regions-decoupe.mts). Without it, loops stay 'a-verifier'."""
    loops = [{"file": it["file"], "sha256": it["sha256"]} for it in items if it["status"] == "ok" and it["structure"] == "loop"]
    if not loops:
        return []
    try:
        run = subprocess.run([os.environ.get("NODE", "node"), "--import", "tsx", "tools/regions-decoupe.mts", str(root)],
                             cwd=TOOLS.parent, input=json.dumps(loops).encode(), capture_output=True, timeout=600)
        if run.returncode == 0:
            return json.loads(run.stdout)
        reason = "slice planner failed"
    except (OSError, subprocess.TimeoutExpired):
        reason = "slice planner unavailable (Node.js)"
    return [{**loop, "status": "a-verifier", "reason": reason} for loop in loops]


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
    assert kp["pads"][23]["file"] == "l1.wav" and kp["filled"] == 4
    copies = [{**items[0], "file": "copy.wav"}, {**items[1], "structure": "multi-sound"}]
    assert kit_proposal([items[0], *copies], None)["filled"] == 1  # no duplicate, no multi-sound
    assert slice_proposals(items[:1], TOOLS) == []
    assert len(PAD_FAMILIES) == 24
    return {"selftest": "PASS", "checks": "kit layout 24 pads by family + query cosine ranking, a-verifier slots, no duplicate, no multi-sound, slices for loops only"}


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
    cache_root = h.protected_cache_root(args.cache_dir, root)
    out_path = h.safe_report_path(args.out, [root, cache_root]) if args.out else None

    idx = cs.load_index(Path(args.index).resolve(strict=True)) if args.index else None
    if idx:
        cs.check_scope(idx, args.model, root)
    indexed = {e["file"]: e for e in idx["entries"]} if idx else {}

    cache = h.EmbeddingCache(cache_root / f"embeddings-{args.model}.json")
    engine = h.HybridEngine(args.model_dir, args.model, args.device, cache)
    if args.head:
        engine.set_head(h.load_head(Path(args.head), engine))

    q_emb = cs.TextEncoder(args.model_dir, args.model).encode([args.query])[0] if args.query else None

    files = sorted(h.iter_corpus_files(root))
    if args.limit:
        files = files[: args.limit]
    cancelled = {"flag": False}
    signal.signal(signal.SIGINT, lambda s, f: cancelled.__setitem__("flag", True))
    items, entries, reindexed = [], [], 0
    t0 = time.perf_counter()
    for i, rel in enumerate(files):
        if cancelled["flag"]:
            break
        try:
            data = h.confined_read(root, rel, h.MAX_BYTES)
            d = engine.analyze_bytes(data, args.margin)
            sha = d["sha256"]
            # N93: an index row only counts for the very bytes just read; otherwise
            # the vector comes from this analysis, never from the old content.
            known = indexed.get(rel)
            if known and known["sha256"] == sha:
                emb, pcm = known.get("emb"), known.get("pcm_sha256")
            else:
                emb, pcm = (cache.get(sha) or {}).get("emb"), h.pcm_sha(data)
                reindexed += 1
            qcos = round(cs.cosine(h.emb_from_b64(emb), q_emb), 6) if emb and q_emb is not None else None
            entries.append({"file": rel, "sha256": sha, "pcm_sha256": pcm, "emb": emb})
            items.append({"file": rel, "sha256": sha, "pcm_sha256": pcm, "family": d["family"], "structure": d["structure"],
                          "status": d["status"], "reasons": d.get("reasons"),
                          "features": d.get("features"), "query_cosine": qcos})
        except Exception as e:
            items.append({"file": rel, "status": "error", "error": type(e).__name__})
        if (i + 1) % 25 == 0:
            print(json.dumps({"progress": i + 1, "total": len(files)}), file=sys.stderr, flush=True)
    cache.save()

    live = {"entries": entries}
    found = cs.find_duplicates(entries, 0.98, lambda: cancelled["flag"])
    exact_of = {i: rows for rows in found["exact"].values() for i in rows}
    position = {e["file"]: i for i, e in enumerate(entries)}
    for it in items:
        i = position.get(it["file"])
        if i is not None:
            it["pcm_duplicates"] = [entries[j]["file"] for j in exact_of.get(i, []) if j != i]
            it["near_dup_cluster"] = entries[found["group_of"][i]]["file"]

    query_cos = {it["sha256"]: it["query_cosine"] for it in items if it.get("query_cosine") is not None}
    result = {"schemaVersion": 1, "mode": "proposal-read-only", "no_file_was_modified": True,
              "model": {"name": args.model, "revision": engine.rev, "sha256": engine.model_sha},
              "head_sha256": (getattr(engine, "head", None) or {}).get("head_sha256"),
              "index": {"path": str(args.index), "sha256": idx["index_sha256"], "reindexed": reindexed} if idx else None,
              "query": args.query, "metric": "cosine (explicit, no confidence)" if args.query else None,
              "device": str(engine.clap.device), "taxonomy": h.TAXONOMY_VERSION,
              "cancelled": cancelled["flag"], "processed": len(items), "total": len(files),
              "seconds": round(time.perf_counter() - t0, 2),
              "search_topk": cs.search(live, q_emb, args.top_k) if q_emb is not None else None,
              "dedup": cs.dedup_report(live, 0.98, found=found), "kit": kit_proposal(items, query_cos),
              "slices": slice_proposals(items, root),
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
