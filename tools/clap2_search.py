#!/usr/bin/env python3
"""Local CLAP2 text search + dedup over a READ-ONLY folder of sounds.

Rules (PR #17, audit 0ce8881):
- descriptions FR/EN, cosine similarity reported EXPLICITLY as "cosine"
  (a plain geometric similarity in [-1,1]); NEVER a confidence/probability;
- versioned embedding index: schemaVersion + taxonomy + model revision/SHA +
  per-entry file SHA-256 + PCM SHA-256; the index file is created EXCLUSIVELY
  (never overwritten -> versions), embeddings reused from the SHA-keyed cache;
- exact PCM dedup (identical decoded PCM) and near-duplicate clusters
  (cosine >= threshold) are REPORTED ONLY, nothing is ever deleted/moved;
- text queries are encoded on CPU in float64 so results are identical on
  CPU and GPU (N92 consistency);
- no network, no cloud, weights stay out of Git.

    python tools/clap2_search.py --selftest
    python tools/clap2_search.py --build-index --dir <folder> --index-out <index.json> \
        --model small --model-dir <snapshot> --cache-dir <cache> --device cuda:0
    python tools/clap2_search.py --search --index <index.json> --model-dir <snapshot> \
        --model small --query "grosse caisse profonde" --top-k 10
    python tools/clap2_search.py --dedup --index <index.json> --threshold 0.98
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import math
import os
import sys
import time
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import hybrid_tri as h
import clap2_model_spec as model_spec

INDEX_SCHEMA = 3  # v3: fingerprint on every channel


def normalize64(v: np.ndarray) -> np.ndarray:
    v = np.asarray(v, dtype=np.float64)
    n = np.linalg.norm(v)
    return v / n if n > 0 else v


def cosine(a: np.ndarray, b: np.ndarray) -> float:
    """Explicit cosine similarity of two vectors (assumed or made unit here)."""
    return float(np.dot(normalize64(a), normalize64(b)))


class TextEncoder:
    """CLAP2 text encoder, ALWAYS on CPU in float64: identical results on any
    host device (N92). FR and EN queries are plain strings; no prompt tricks
    beyond the raw description."""

    def __init__(self, model_dir: str, model: str):
        self.clap = h.pilot.LocalClap(model_dir, model, "cpu")
        self.model_name = model
        self.rev = model_spec.MODELS[model][1]
        self.model_sha = model_spec.MODEL_INTEGRITY[model][1]
        import open_clip
        self.tokenizer = open_clip.get_tokenizer("local-dir:" + str(Path(model_dir).resolve(strict=True)))

    def encode(self, texts: list[str]) -> np.ndarray:
        import torch
        m = self.clap.model
        tok = self.tokenizer(texts)
        with torch.inference_mode():
            emb = m.encode_text(tok, normalize=True)
        return emb.cpu().numpy().astype(np.float64)


def build_index(root: Path, model: str, model_dir: str, cache_dir: Path, device: str,
                index_out: Path, progress=None) -> dict:
    """Build a versioned embedding index over a folder, reusing the SHA-keyed
    embedding cache (cold entries are computed once, then cached)."""
    h.protected_cache_root(cache_dir, root)
    cache = h.EmbeddingCache(cache_dir / f"embeddings-{model}.json")
    engine = h.HybridEngine(model_dir, model, device, cache)
    files = sorted(h.iter_corpus_files(root))
    entries = []
    t0 = time.perf_counter()
    for i, rel in enumerate(files):
        data = h.confined_read(root, rel, h.MAX_BYTES)
        sha = h.pilot.sha256(data)
        # ensure embedding exists (analyze fills the cache)
        engine.analyze_bytes(data, 0.05)
        rec = cache.get(sha)
        emb = h.emb_from_b64(rec["emb"]) if rec and rec.get("emb") else None
        if emb is None:
            # invalid PCM (gate reject): index it with emb=null, still dedupable by PCM
            emb_b64 = None
        else:
            emb_b64 = rec["emb"]
        entries.append({"file": rel, "sha256": sha, "pcm_sha256": h.pcm_sha(data), "emb": emb_b64})
        if progress and (i + 1) % 100 == 0:
            progress(i + 1, len(files))
    cache.save()
    index = {"schemaVersion": INDEX_SCHEMA, "kind": "clap2-audio-index",
             "taxonomy": h.TAXONOMY_VERSION, "model": model, "revision": engine.rev,
             "model_sha256": engine.model_sha, "dim": next((len(h.emb_from_b64(e["emb"])) for e in entries if e["emb"]), None),
             "created": time.strftime("%Y-%m-%dT%H:%M:%S"), "root": str(root),
             "entries": entries, "build_seconds": round(time.perf_counter() - t0, 2), "n": len(entries)}
    index["index_sha256"] = hashlib.sha256(json.dumps({k: v for k, v in index.items() if k != "index_sha256"}, sort_keys=True).encode()).hexdigest()
    if index_out.exists() or index_out.is_symlink():
        raise ValueError("index file already exists: version it (never overwrite)")
    h.write_report_exclusive(index_out, json.dumps(index))
    return {k: v for k, v in index.items() if k != "entries"}


def load_index(path: Path) -> dict:
    if path.is_symlink() or not path.is_file():
        raise ValueError("index must be a regular file (link refused)")
    idx = json.loads(path.read_text(encoding="utf-8"))
    assert idx.get("schemaVersion") == INDEX_SCHEMA and idx.get("kind") == "clap2-audio-index", "bad index schema"
    blob = json.dumps({k: v for k, v in idx.items() if k != "index_sha256"}, sort_keys=True)
    assert hashlib.sha256(blob.encode()).hexdigest() == idx["index_sha256"], "index SHA mismatch"
    return idx


def check_scope(idx: dict, model: str, root: Path | None = None):
    """N93: an index only answers for the model, labels and folder it was built on."""
    expected = {"taxonomy": h.TAXONOMY_VERSION, "model": model, "revision": model_spec.MODELS[model][1],
                "model_sha256": model_spec.MODEL_INTEGRITY[model][1]}
    wrong = [k for k, v in expected.items() if idx.get(k) != v]
    if root is not None and os.path.normcase(str(idx.get("root"))) != os.path.normcase(str(root)):
        wrong.append("root")
    if wrong:
        raise ValueError("index built for something else (%s): rebuild it (N93)" % ", ".join(wrong))


def index_matrix(idx: dict) -> tuple[list[dict], np.ndarray]:
    rows = [e for e in idx["entries"] if e.get("emb")]
    M = np.stack([normalize64(h.emb_from_b64(e["emb"])) for e in rows]) if rows else np.zeros((0, 0))
    return rows, M


def search(idx: dict, query_emb: np.ndarray, top_k: int) -> list[dict]:
    """Top-k by EXPLICIT cosine. Returns cosine values only — never a
    confidence or probability."""
    rows, M = index_matrix(idx)
    if M.size == 0 or top_k <= 0:
        return []
    q = normalize64(query_emb)
    cos = M @ q  # rows are unit-norm: this IS the cosine
    order = np.argsort(-cos)[:top_k]
    return [{"file": rows[i]["file"], "sha256": rows[i]["sha256"], "cosine": round(float(cos[i]), 6)} for i in order]


BLOCK = 2048  # similarities are computed 2048 x 2048 at a time: 16 MB, never N x N


class Clusters:
    """Groups of row numbers. Rows keep the same number everywhere (N94)."""

    def __init__(self, n: int):
        self.root = np.arange(n)

    def join(self, a: np.ndarray, b: np.ndarray):
        while True:
            ra, rb = self.root[a], self.root[b]
            different = ra != rb
            if not different.any():
                return
            low, high = np.minimum(ra, rb)[different], np.maximum(ra, rb)[different]
            np.minimum.at(self.root, high, low)
            while True:  # every row points straight at its group
                flat = self.root[self.root]
                if (flat == self.root).all():
                    break
                self.root = flat


def similar_rows(vectors: np.ndarray, threshold: float, should_stop=None):
    """Yield (a, b, cosine) for pairs a < b at or above the threshold, block by block."""
    n = len(vectors)
    for i in range(0, n, BLOCK):
        for j in range(i, n, BLOCK):
            if should_stop and should_stop():
                return
            scores = vectors[i:i + BLOCK] @ vectors[j:j + BLOCK].T
            hit = scores >= threshold - 1e-6  # float32 rounding
            if i == j:
                hit = np.triu(hit, 1)
            a, b = np.nonzero(hit)
            if a.size:
                yield a + i, b + j, scores[a, b]


def find_duplicates(entries: list[dict], cos_threshold: float, should_stop=None) -> dict:
    """Exact groups (same sound) and near neighbours, kept apart. The second one
    only compares one file per exact group. `group_of` covers both."""
    by_pcm: dict[str, list[int]] = {}
    for i, e in enumerate(entries):
        if e.get("pcm_sha256"):
            by_pcm.setdefault(e["pcm_sha256"], []).append(i)
    clusters = Clusters(len(entries))
    exact = {k: v for k, v in by_pcm.items() if len(v) > 1}
    copies = set()
    for rows in exact.values():
        clusters.join(np.full(len(rows) - 1, rows[0]), np.array(rows[1:]))
        copies.update(rows[1:])
    rows = np.array([i for i, e in enumerate(entries) if e.get("emb") and i not in copies], dtype=np.int64)
    near_count, near_sample, stopped = 0, [], [False]
    if rows.size:
        vectors = np.stack([normalize64(h.emb_from_b64(entries[i]["emb"])).astype(np.float32) for i in rows])

        def stop():
            stopped[0] = stopped[0] or bool(should_stop and should_stop())
            return stopped[0]
        for a, b, cos in similar_rows(vectors, cos_threshold, stop):
            near_count += len(a)
            for x, y, c in zip(a[:50 - len(near_sample)], b, cos):
                near_sample.append((entries[rows[x]]["file"], entries[rows[y]]["file"], round(float(c), 6)))
            clusters.join(rows[a], rows[b])
    return {"exact": exact, "near_pairs": near_count, "near_sample": near_sample,
            "group_of": clusters.root, "complete": not stopped[0]}


def dedup_report(idx: dict, cos_threshold: float, should_stop=None, found: dict | None = None) -> dict:
    """Exact PCM groups + near-duplicate clusters (cosine >= threshold).
    REPORT ONLY: nothing is deleted, moved or renamed."""
    entries = idx["entries"]
    found = found or find_duplicates(entries, cos_threshold, should_stop)
    exact = [{"pcm_sha256": k[:16], "files": [entries[i]["file"] for i in v]} for k, v in found["exact"].items()]
    sizes = np.bincount(found["group_of"]) if entries else np.zeros(0)
    return {"n": len(entries), "complete": found["complete"],
            "exact_pcm_groups": len(exact), "exact_pcm_entries": sum(len(g["files"]) for g in exact),
            "near_dup_pairs": found["near_pairs"], "clusters": int((sizes > 1).sum()),
            "exact": exact[:50], "near_sample": found["near_sample"],
            "note": "report only - no file is deleted, moved or renamed"}


QUERIES_FR_EN = {
    "kick": ("grosse caisse profonde et courte", "deep short kick drum"),
    "snare": ("caisse claire avec timbre", "snare drum with rattling snares"),
    "hihat": ("charleston court", "short closed hi-hat"),
    "clap": ("clap de main", "hand clap"),
    "cymbal": ("cymbale crash qui résonne", "ringing crash cymbal"),
    "percussion": ("percussion acoustique conga", "hand percussion conga hit"),
    "bass": ("note de basse grave", "low bass note"),
    "808": ("sous-grave 808 électronique", "electronic 808 sub bass"),
    "lead": ("lead de synthé mélodique", "melodic synth lead"),
    "pad": ("pad ambient soutenu", "sustained ambient pad"),
    "vocal": ("voix humaine isolée", "isolated human voice"),
    "fx": ("effet sonore synthétique", "synthetic sound effect"),
    "loop": ("boucle rythmique qui se répète", "repeating drum loop"),
    "multi-sound": ("plusieurs sons séparés dans un même extrait", "several separated sounds in one clip"),
    "other": ("texture ambiante abstraite", "abstract ambient texture"),
}


def cmd_selftest():
    import tempfile
    # cosine math: explicit, unit vectors
    a = np.array([1.0, 0.0]); b = np.array([1.0, 0.0]); c = np.array([0.0, 1.0])
    assert abs(cosine(a, b) - 1.0) < 1e-12
    assert abs(cosine(a, c)) < 1e-12
    assert 0.69 < cosine(a, np.array([1.0, 1.0])) < 0.72  # cos(45deg)=0.7071
    assert abs(cosine(np.array([3.0, 4.0]), np.array([3.0, 4.0])) - 1.0) < 1e-12  # not unit -> normalized
    # dedup report on a synthetic index (no model): exact PCM + near-dup cluster
    emb1 = normalize64(np.array([1.0, 0.0, 0.0]))
    emb2 = normalize64(np.array([0.999, 0.001, 0.0]))  # cosine ~1 with emb1
    emb3 = normalize64(np.array([0.0, 1.0, 0.0]))
    def b64(v):
        return base64.b64encode(np.asarray(v, dtype=np.float32).tobytes()).decode()
    idx = {"schemaVersion": INDEX_SCHEMA, "kind": "clap2-audio-index", "taxonomy": h.TAXONOMY_VERSION,
           "model": "small", "revision": "x", "model_sha256": "y", "dim": 3,
           "entries": [
               {"file": "a.wav", "sha256": "a" * 64, "pcm_sha256": "p" * 64, "emb": b64(emb1)},
               {"file": "b.wav", "sha256": "b" * 64, "pcm_sha256": "r" * 64, "emb": b64(emb2)},
               {"file": "c.wav", "sha256": "c" * 64, "pcm_sha256": "q" * 64, "emb": b64(emb3)},
               {"file": "copy.wav", "sha256": "d" * 64, "pcm_sha256": "q" * 64, "emb": None}]}
    idx["index_sha256"] = hashlib.sha256(json.dumps({k: v for k, v in idx.items() if k != "index_sha256"}, sort_keys=True).encode()).hexdigest()
    rep = dedup_report(idx, 0.98)
    assert rep["exact_pcm_groups"] == 1 and rep["near_dup_pairs"] == 1 and rep["clusters"] == 2 and rep["n"] == 4
    assert "no file is deleted" in rep["note"]
    rows, M = index_matrix(idx)
    res = search(idx, emb1, 2)
    assert res[0]["file"] == "a.wav" and abs(res[0]["cosine"] - 1.0) < 1e-6
    assert "cosine" in res[0] and "confidence" not in res[0] and "prob" not in res[0]
    # index versioning: refuse overwrite, SHA verified
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp) / "index.json"
        h.write_report_exclusive(p, json.dumps(idx))
        try:
            h.write_report_exclusive(p, json.dumps(idx)); raise AssertionError("overwrite accepted")
        except FileExistsError:
            pass
        loaded = load_index(p)
        assert loaded["index_sha256"] == idx["index_sha256"]
        bad = dict(idx); bad["n"] = 999
        (Path(tmp) / "bad.json").write_text(json.dumps(bad))
        try:
            load_index(Path(tmp) / "bad.json"); raise AssertionError("tampered index accepted")
        except AssertionError as e:
            assert "SHA" in str(e)
    return {"selftest": "PASS", "checks": "explicit cosine (unit/orthogonal/45deg/normalization), dedup report (exact PCM + near-dup, report-only), search top-k cosine-only fields, index SHA verify + refuse overwrite"}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--build-index", action="store_true")
    ap.add_argument("--search", action="store_true")
    ap.add_argument("--dedup", action="store_true")
    ap.add_argument("--dir"); ap.add_argument("--index"); ap.add_argument("--index-out")
    ap.add_argument("--model", default="small"); ap.add_argument("--model-dir")
    ap.add_argument("--cache-dir", default=None, help="defaut: $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/clap2-cache, puis ~/Models/clap2-cache")
    ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--query"); ap.add_argument("--lang", choices=["fr", "en", "auto"], default="auto")
    ap.add_argument("--top-k", type=int, default=10)
    ap.add_argument("--threshold", type=float, default=0.98)
    args = ap.parse_args()
    if getattr(args, "cache_dir", None) is None:
        args.cache_dir = str(h.default_cache_dir())

    if args.selftest:
        print(json.dumps(cmd_selftest(), indent=1))
        return
    if args.build_index:
        root = Path(args.dir).resolve(strict=True)
        out = h.safe_report_path(args.index_out, [root, Path(args.cache_dir).resolve(strict=False)])
        info = build_index(root, args.model, args.model_dir, Path(args.cache_dir), args.device, out,
                           progress=lambda i, n: print(json.dumps({"progress": i, "total": n}), file=sys.stderr, flush=True))
        print(json.dumps(info, indent=1))
        return
    if args.search:
        idx = load_index(Path(args.index).resolve(strict=True))
        check_scope(idx, args.model)
        te = TextEncoder(args.model_dir, args.model)
        emb = te.encode([args.query])[0]
        res = search(idx, emb, args.top_k)
        print(json.dumps({"schemaVersion": 1, "mode": "text-search", "query": args.query, "lang": args.lang,
                          "model": {"name": args.model, "revision": te.rev, "sha256": te.model_sha},
                          "metric": "cosine (explicit, no confidence)", "results": res}, ensure_ascii=False, indent=1))
        return
    if args.dedup:
        idx = load_index(Path(args.index).resolve(strict=True))
        print(json.dumps({"schemaVersion": 1, "mode": "dedup-report", "cos_threshold": args.threshold,
                          **dedup_report(idx, args.threshold)}, ensure_ascii=False, indent=1))
        return
    ap.error("choose --build-index / --search / --dedup / --selftest")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(json.dumps({"error_type": type(e).__name__, "detail": "local failure; see local logs"}))
        raise SystemExit(2)
