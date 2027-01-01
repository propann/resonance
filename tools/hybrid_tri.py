#!/usr/bin/env python3
"""Hybrid sound triage engine (DSP + local CLAP2), READ-ONLY by contract.

The file name is never a proof: every decision is computed from the decoded
signal (DSP gate + features) and the CLAP2 embedding. A supervised head on the
embeddings is trained on the calibration split only; thresholds are calibrated
off the test split. Uncertain cases land in "abstain" (= a verifier), never in
a forced label.

Guarantees:
- never moves, renames, deletes or rewrites any file; analysis reads bytes only;
- cache keyed by SHA-256 of the PCM bytes + model revision + model SHA-256 +
  taxonomy version, so a sound is never re-analyzed after a model change;
- no network, no cloud, no telemetry (HF_HUB_OFFLINE is set by the pilot);
- CPU fallback: --device cpu works with the same code path.

Modes:
  --selftest                     synthetic checks, no model loaded
  --corpus R --labels L --split S --model M --model-dir D --device cuda:0
                                benchmark on an authorized copy (labels.json)
  --dir D --out suggestions.json proposal mode over a folder (no labels)
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import io
import json
import math
import os
import signal
import sys
import time
from pathlib import Path

import numpy as np

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
_spec = importlib.util.spec_from_file_location("eval_clap2_local", TOOLS / "eval-clap2-local.py")
pilot = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pilot)  # sets HF_HUB_OFFLINE=1 before any HF import
import clap2_model_spec as model_spec

TAXONOMY_VERSION = "resonance-types-v1"
STRUCTURE_LABELS = ["one-shot", "loop", "multi-sound"]
MAX_BYTES = 64 * 1024 * 1024
LIBRARY_ESTIMATE = 106181  # files in the authorized library at qualification time


# ---------------------------------------------------------------- DSP layer
def dsp_features(mono: np.ndarray, rate: int) -> dict:
    """All features in physical units. No name is used anywhere."""
    x = mono.astype(np.float64)
    x = x - x.mean() if x.size else x
    dur = x.size / rate
    peak = float(np.max(np.abs(x))) if x.size else 0.0
    rms = float(np.sqrt(np.mean(x * x))) if x.size else 0.0
    clip = float(np.mean(np.abs(x) >= 0.99)) if x.size else 0.0
    win = min(1024, max(64, 1 << int(math.floor(math.log2(max(rate // 20, 64))))))
    hop = max(64, win // 2)
    n = max(64, min(x.size, 65536))
    nfft = 1 << int(math.floor(math.log2(n)))
    spec = np.abs(np.fft.rfft(x[:nfft] * np.hanning(nfft)))
    freqs = np.fft.rfftfreq(nfft, 1 / rate)
    ssum = float(spec.sum())
    centroid = float((freqs * spec).sum() / ssum) if ssum > 0 else 0.0
    spread = float(np.sqrt(((freqs - centroid) ** 2 * spec).sum() / ssum)) if ssum > 0 else 0.0
    cum = np.cumsum(spec) / ssum if ssum > 0 else np.zeros_like(spec)
    rolloff = float(freqs[int(np.searchsorted(cum, 0.85))]) if ssum > 0 else 0.0
    flatness = float(np.exp(np.mean(np.log(spec + 1e-12))) / (ssum / len(spec) + 1e-12)) if ssum > 0 else 1.0
    low = float(spec[freqs < 160].sum() / ssum) if ssum > 0 else 0.0
    high = float(spec[freqs > 4000].sum() / ssum) if ssum > 0 else 0.0
    # frame energies / onsets
    if x.size > win:
        frames = np.lib.stride_tricks.sliding_window_view(x, win)[::hop]
        S = np.abs(np.fft.rfft(frames * np.hanning(win), axis=1))
        fr = np.sqrt(np.mean(frames * frames, axis=1))
        flux = np.sum(np.maximum(np.diff(S, axis=0), 0.0), axis=1)
        thresh = flux.mean() + 2.0 * flux.std() if flux.size else 0.0
        peaks = []
        for i in range(1, flux.size - 1):
            if flux[i] >= thresh and flux[i] >= flux[i - 1] and flux[i] > flux[i + 1]:
                t = i * hop / rate
                if not peaks or t - peaks[-1] > 0.05:
                    peaks.append(t)
        onset_count = int(len(peaks))
        # loop periodicity from the onset flux autocorrelation (30..240 BPM)
        loop_score = 0.0
        bpm = None
        if flux.size > 8 and len(peaks) >= 4:
            z = flux - flux.mean()
            ac = np.correlate(z, z, "full")[len(z) - 1:]
            if ac[0] > 0:
                ac = ac / ac[0]
            lo = max(1, int((60 / 240) * rate / hop))
            hi = min(len(ac) - 1, int((60 / 30) * rate / hop))
            if hi > lo:
                k = int(np.argmax(ac[lo:hi + 1])) + lo
                loop_score = float(ac[k])
                period = k * hop / rate
                bpm = 60.0 / period if period > 0 else None
        # decay: time from peak frame RMS to -40 dB
        if fr.size:
            fdb = 20 * np.log10(fr / (fr.max() + 1e-12) + 1e-12)
            idx = np.where(fdb <= -40)[0]
            decay = float((idx[0] - int(np.argmax(fr))) * hop / rate) if idx.size and idx[0] > int(np.argmax(fr)) else 0.0
        else:
            decay = 0.0
        # silence ratio
        sil = float(np.mean(fr < 1e-5)) if fr.size else 1.0
    else:
        onset_count, loop_score, bpm, decay, sil = 0, 0.0, None, 0.0, 1.0
    zcr = float(np.mean(np.abs(np.diff(np.sign(x)))) / 2) if x.size > 1 else 0.0
    return {"duration_s": round(dur, 4), "peak": round(peak, 5), "rms": round(rms, 6),
            "clip_ratio": round(clip, 6), "silence_ratio": round(sil, 4), "zcr": round(zcr, 5),
            "centroid_hz": round(centroid, 1), "spread_hz": round(spread, 1), "rolloff85_hz": round(rolloff, 1),
            "flatness": round(flatness, 5), "low_ratio": round(low, 4), "high_ratio": round(high, 4),
            "onset_count": onset_count, "loop_score": round(max(0.0, min(1.0, loop_score)), 4),
            "bpm": round(bpm, 1) if bpm else None, "decay_s": round(max(0.0, decay), 4)}


def dsp_structure(f: dict) -> str:
    """Loop vs one-shot vs multi-sound from the signal only."""
    if f["duration_s"] > 30:
        return "abstain-long"
    if f["onset_count"] >= 4 and f["duration_s"] >= 1.0 and f["loop_score"] >= 0.55:
        return "loop"
    if f["onset_count"] >= 4 and f["loop_score"] < 0.4 and f["duration_s"] < 12:
        return "multi-sound"
    return "one-shot"


FEATURE_KEYS = ["duration_s", "peak", "rms", "clip_ratio", "silence_ratio", "zcr",
                "centroid_hz", "spread_hz", "rolloff85_hz", "flatness", "low_ratio",
                "high_ratio", "onset_count", "loop_score", "decay_s"]


def pack_features(f: dict, mean=None, std=None) -> np.ndarray:
    """DSP features as a normalized vector (log for heavy-tailed magnitudes)."""
    v = []
    for k in FEATURE_KEYS:
        x = float(f.get(k) or 0.0)
        if k in ("duration_s", "centroid_hz", "spread_hz", "rolloff85_hz", "onset_count", "decay_s", "rms"):
            x = math.log1p(max(x, 0.0))
        v.append(x)
    v = np.array(v, dtype=np.float64)
    if mean is not None:
        v = (v - mean) / np.where(std > 1e-6, std, 1.0)
    return v.astype(np.float32)


def dsp_contradiction(family: str, f: dict) -> bool:
    """Hard acoustic contradiction with the predicted family -> a verifier."""
    if family in ("kick", "808", "bass"):
        return f["low_ratio"] < 0.08 and f["centroid_hz"] > 3000
    if family in ("hihat", "cymbal"):
        return f["low_ratio"] > 0.5 and f["centroid_hz"] < 1200
    if family in ("snare", "clap", "percussion"):
        return f["centroid_hz"] > 9000 and f["low_ratio"] < 0.02
    return False


# ---------------------------------------------------------------- cache
class EmbeddingCache:
    """JSON cache: sha256(pcm bytes) -> embedding + features + provenance.
    Key includes model revision/SHA and taxonomy version, so a model or taxonomy
    change never reuses stale vectors."""

    def __init__(self, path: Path):
        self.path = path
        self.data = {"schemaVersion": 1, "taxonomy": TAXONOMY_VERSION, "entries": {}}
        if path.is_file():
            loaded = json.loads(path.read_text())
            if loaded.get("schemaVersion") == 1 and loaded.get("taxonomy") == TAXONOMY_VERSION:
                self.data = loaded

    def key_ok(self, sha: str, model: str, rev: str, model_sha: str) -> bool:
        e = self.data["entries"].get(sha)
        return bool(e and e.get("model") == model and e.get("revision") == rev
                    and e.get("model_sha256") == model_sha and e.get("taxonomy") == TAXONOMY_VERSION)

    def get(self, sha: str):
        return self.data["entries"].get(sha)

    def put(self, sha: str, record: dict):
        record["taxonomy"] = TAXONOMY_VERSION
        self.data["entries"][sha] = record

    def save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data))
        os.replace(tmp, self.path)


def emb_to_b64(arr: np.ndarray) -> str:
    return base64.b64encode(np.asarray(arr, dtype=np.float32).tobytes()).decode("ascii")


def emb_from_b64(s: str) -> np.ndarray:
    return np.frombuffer(base64.b64decode(s), dtype=np.float32)


# ---------------------------------------------------------------- supervised head
def train_softmax(embs: np.ndarray, ys: list[int], n_classes: int, device: str, iters: int = 1200, lr: float = 0.05, weight_decay: float = 1e-3):
    import torch
    X = torch.tensor(embs, dtype=torch.float32, device=device)
    y = torch.tensor(ys, dtype=torch.long, device=device)
    d = X.shape[1]
    # class-balanced cross-entropy so rare families are not swamped
    counts = torch.bincount(y, minlength=n_classes).float()
    weight = (1.0 / counts.clamp(min=1.0))
    weight = weight / weight.sum() * n_classes
    W = torch.zeros(n_classes, d, device=device, requires_grad=True)
    b = torch.zeros(n_classes, device=device, requires_grad=True)
    opt = torch.optim.Adam([W, b], lr=lr, weight_decay=weight_decay)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=iters)
    for _ in range(iters):
        opt.zero_grad()
        logits = X @ W.T + b
        loss = torch.nn.functional.cross_entropy(logits, y, weight=weight)
        loss.backward()
        opt.step()
        sched.step()
    with torch.inference_mode():
        probs = torch.softmax(X @ W.T + b, dim=1).cpu().numpy()
    return W.detach().cpu().numpy(), b.detach().cpu().numpy(), probs


def calibrate_threshold(probs: np.ndarray, ys: list[int], target: float = 0.98):
    """On CALIBRATION data only: pick the lowest threshold whose accepted
    precision >= target (max coverage); if unreachable, the threshold that
    maximizes F1. Never touches the test split."""
    ys = np.array(ys)
    pred = probs.argmax(axis=1)
    conf = probs.max(axis=1)
    best_target, best_f1 = None, None
    for i in range(100):
        t = round(0.50 + 0.005 * i, 3)
        acc = conf >= t
        if acc.sum() == 0:
            continue
        prec = float((pred[acc] == ys[acc]).mean())
        cov = float(acc.mean())
        f1 = 2 * prec * cov / (prec + cov) if prec + cov > 0 else 0.0
        if prec >= target and (best_target is None or cov > best_target[1]):
            best_target = (t, cov, prec)
        if best_f1 is None or f1 > best_f1[2]:
            best_f1 = (t, cov, prec, f1)
    if best_target is not None:
        t, cov, prec = best_target
        return {"threshold": t, "precision": prec, "coverage": cov, "mode": "target>=%.2f" % target}
    t, cov, prec, f1 = best_f1
    return {"threshold": t, "precision": prec, "coverage": cov, "mode": "max-f1 (target unreachable on calibration)", "f1": f1}


# ---------------------------------------------------------------- engine
class HybridEngine:
    def __init__(self, model_dir: str, model: str, device: str, cache: EmbeddingCache):
        self.clap = pilot.LocalClap(model_dir, model, device)
        self.model_name = model
        self.cache = cache
        self.rev = model_spec.MODELS[model][1]
        self.model_sha = model_spec.MODEL_INTEGRITY[model][1]
        self.head = None  # (classes, W, b, threshold, structure_head)

    def set_head(self, head):
        self.head = head

    def analyze_bytes(self, data: bytes, margin: float) -> dict:
        """Full pipeline for one file. Returns decision + explanation. Never mutates."""
        sha = pilot.sha256(data)
        cached = self.cache.get(sha) if self.cache.key_ok(sha, self.model_name, self.rev, self.model_sha) else None
        status, content = self.clap.inspect(data)
        if status == "reject":
            return {"sha256": sha, "family": "reject", "structure": "reject", "status": "reject",
                    "reason": "invalid_pcm (silence/DC/corrupt/out-of-range)", "features": None}
        if status == "abstain":
            return {"sha256": sha, "family": "abstain", "structure": "abstain", "status": "long",
                    "reason": "duration_over_30s", "features": None}
        mono, rate, policy = content
        f = dsp_features(mono, rate)
        rec = cached
        if rec is None or rec.get("features") is None:
            t0 = time.perf_counter()
            import torch
            with torch.inference_mode():
                transformed = self.clap.transform((torch.from_numpy(mono[None, :]), rate))
                batch = {k: v[None].to(self.clap.device) for k, v in transformed.items()}
                emb = self.clap.model.encode_audio(batch, normalize=True)[0].cpu().numpy()
            enc_s = time.perf_counter() - t0
            rec = {"model": self.model_name, "revision": self.rev, "model_sha256": self.model_sha,
                   "emb": emb_to_b64(emb), "features": f, "encode_seconds": round(enc_s, 4),
                   "input_policy": policy}
            self.cache.put(sha, rec)
        emb = emb_from_b64(rec["emb"])
        # zero-shot scores
        import torch
        with torch.inference_mode():
            v = torch.tensor(emb, device=self.clap.device)
            zs = {}
            for name, (labels, centers) in self.clap.centers.items():
                zs[name] = dict(zip(labels, (centers @ v).cpu().tolist()))
        fam_scores = zs["family"]
        ranked = sorted(fam_scores.items(), key=lambda p: p[1], reverse=True)
        zs_family = {"top": ranked[0][0], "cosine": ranked[0][1], "margin": ranked[0][1] - ranked[1][1],
                     "prediction": ranked[0][0] if ranked[0][1] - ranked[1][1] >= margin and ranked[0][0] != "other" else "abstain"}
        struct_scores = zs["structure"]
        sranked = sorted(struct_scores.items(), key=lambda p: p[1], reverse=True)
        zs_struct = {"top": sranked[0][0], "cosine": sranked[0][1], "margin": sranked[0][1] - sranked[1][1],
                     "prediction": sranked[0][0] if sranked[0][1] - sranked[1][1] >= margin else "abstain"}
        # supervised family head (embedding + normalized DSP features when available)
        sup = None
        zs_margin = margin
        if self.head:
            if self.head.get("zs_margin") is not None:
                zs_margin = self.head["zs_margin"]
            if self.head.get("family"):
                fh = self.head["family"]
                if fh.get("dsp_mean") is not None:
                    x = np.concatenate([emb, pack_features(f, np.array(fh["dsp_mean"]), np.array(fh["dsp_std"]))])
                else:
                    x = emb
                logits = x @ fh["W"].T + fh["b"]
                e = np.exp(logits - logits.max())
                probs = e / e.sum()
                k = int(np.argmax(probs))
                sup = {"prediction": fh["classes"][k] if probs[k] >= fh["threshold"] else "abstain",
                       "prob": float(probs[k]), "top2": float(np.sort(probs)[-2]), "threshold": fh["threshold"]}
        # structure combine: DSP decides; zero-shot may veto only on explicit
        # disagreement at the calibrated margin (its own abstention is not a veto)
        dsp_s = dsp_structure(f)
        zs_s_pred = zs_struct["top"] if (zs_struct.get("margin") or 0.0) >= zs_margin else "abstain"
        if dsp_s == "abstain-long":
            structure = "abstain"
        elif zs_s_pred in ("abstain", dsp_s):
            structure = dsp_s
        else:
            structure = "abstain"
        # family combine
        reasons = []
        if sup is not None:
            # supervised head is the decision-maker when a calibrated head is loaded;
            # its abstention is final (goes to "a verifier"), never rescued by zero-shot
            family = sup["prediction"]
            if family == "abstain":
                reasons.append("abstain: head p=%.3f < threshold %.3f" % (sup["prob"], sup["threshold"]))
            else:
                reasons.append("supervised head p=%.3f (threshold %.3f)" % (sup["prob"], sup["threshold"]))
                if zs_family.get("top") not in (family, "other") and (zs_family.get("margin") or 0) >= zs_margin:
                    reasons.append("zero-shot disagrees (%s) -> head calibrated wins" % zs_family["top"])
        elif zs_family["margin"] >= zs_margin and zs_family["top"] != "other":
            family = zs_family["top"]
            reasons.append("zero-shot margin %.3f >= calibrated %.3f (no head loaded)" % (zs_family["margin"], zs_margin))
        else:
            family = "abstain"
            reasons.append("abstain: zero-shot margin %.3f < %.3f" % (zs_family["margin"], zs_margin))
        if family not in ("abstain", "reject") and dsp_contradiction(family, f):
            family = "abstain"
            reasons.append("dsp contradiction with %s -> a verifier" % family)
        return {"sha256": sha, "family": family, "structure": structure, "status": "ok",
                "features": f, "zero_shot_family": zs_family, "zero_shot_structure": zs_struct,
                "supervised": sup, "reasons": reasons, "input_policy": policy}

    def embed_all(self, root: Path, labels_rel: str, split: str | None, margin: float, progress=None):
        rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
        if split:
            rows = [r for r in rows if r["split"] == split]
        out = []
        t0 = time.perf_counter()
        for i, r in enumerate(rows):
            data = pilot.bounded_read(root, r["file"], MAX_BYTES)
            assert pilot.sha256(data) == r["sha256"], "SHA mismatch " + r["id"]
            out.append((r, self.analyze_bytes(data, margin)))
            if progress and (i + 1) % 25 == 0:
                progress(i + 1, len(rows))
        return out, time.perf_counter() - t0


# ---------------------------------------------------------------- metrics
def bench_metrics(pairs, structure_pairs):
    fam = pilot.metrics(pairs)
    st = pilot.metrics(structure_pairs) if structure_pairs else None
    abst = sum(1 for _, p in pairs if p == "abstain")
    return {"family": fam, "structure": st,
            "abstentions_family": abst,
            "abstention_rate": abst / len(pairs) if pairs else None}


def evaluate_corpus(engine: HybridEngine, root: Path, labels_rel: str, split: str, margin: float):
    rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
    chosen = [r for r in rows if r["split"] == split]
    results, elapsed = engine.embed_all(root, labels_rel, split, margin)
    zs_margin = (engine.head or {}).get("zs_margin", margin)
    pairs, spairs, decisions = [], [], []
    for r, d in results:
        fam = d["family"]
        if r["type"] not in ("loop", "multi-sound"):
            pairs.append((r["type"], fam))
        struct_truth = r.get("category") or (r["type"] if r["type"] in ("loop", "multi-sound") else None)
        if struct_truth:
            spairs.append((struct_truth, d["structure"]))
        zfp = d.get("zero_shot_family")
        zs_pred = None
        if isinstance(zfp, dict) and zfp.get("top"):
            zs_pred = zfp["top"] if (zfp.get("margin") or 0.0) >= zs_margin and zfp["top"] != "other" else "abstain"
        decisions.append({"id": r["id"], "truth": r["type"], "family": fam, "structure": d["structure"],
                          "status": d["status"], "reasons": d.get("reasons"),
                          "zs": zs_pred,
                          "sup": (d.get("supervised") or {}).get("prediction")})
    m = bench_metrics(pairs, spairs)
    # zero-shot-only view of the same decisions (no supervised head, no dsp contradiction)
    zs_pairs = [(d["truth"], d["zs"]) for d in decisions
                if d["truth"] not in ("loop", "multi-sound") and d.get("zs")]
    m["zero_shot_only_family"] = pilot.metrics(zs_pairs) if zs_pairs else None
    m.update({"schemaVersion": 1, "split": split, "rows": len(chosen),
              "model": {"name": engine.model_name, "revision": engine.rev, "sha256": engine.model_sha},
              "device": str(engine.clap.device), "margin": margin,
              "inference_seconds": round(elapsed, 2),
              "files_per_second": round(len(chosen) / max(elapsed, 1e-9), 2),
              "est_seconds_for_%d_files" % LIBRARY_ESTIMATE: round(LIBRARY_ESTIMATE / max(len(chosen) / max(elapsed, 1e-9), 1e-9), 1),
              "peak_cuda_allocated_bytes": (engine.clap.torch.cuda.max_memory_allocated(engine.clap.device)
                                            if engine.clap.device.type == "cuda" else None),
              "decisions": decisions})
    return m


# ---------------------------------------------------------------- CLI
def cmd_selftest():
    import soundfile as sf
    rate = 44100
    def wav(arr):
        b = io.BytesIO()
        sf.write(b, arr.astype("float32"), rate, format="WAV", subtype="PCM_16")
        return b.getvalue()
    t = np.arange(rate * 2) / rate
    low = 0.5 * np.sin(2 * np.pi * 100 * t)
    f = dsp_features(low, rate)
    assert abs(f["centroid_hz"] - 100) < 30 and f["low_ratio"] > 0.9, f
    high = 0.3 * np.sin(2 * np.pi * 8000 * t)
    f2 = dsp_features(high, rate)
    assert f2["centroid_hz"] > 7000 and f2["high_ratio"] > 0.9, f2
    # synthetic loop: clicks every 0.5 s (120 BPM), 4 s
    loop = np.zeros(rate * 4)
    for k in range(8):
        s = int(k * 0.5 * rate)
        loop[s:s+200] += 0.9 * np.exp(-np.arange(200) / 30)
    fl = dsp_features(loop, rate)
    assert fl["loop_score"] > 0.5 and fl["onset_count"] >= 6 and fl["bpm"] and abs(fl["bpm"] - 120) < 3, fl
    assert dsp_structure(fl) == "loop"
    one = np.zeros(rate)
    one[:400] = 0.9 * np.exp(-np.arange(400) / 40)
    assert dsp_structure(dsp_features(one, rate)) == "one-shot"
    # gate without a model instance
    import types
    gate = pilot.LocalClap.__new__(pilot.LocalClap)
    gate.np, gate.sf = np, sf
    assert gate.inspect(wav(np.zeros(rate)))[0] == "reject"
    assert gate.inspect(wav(np.full(rate, 0.5)))[0] == "reject"
    assert gate.inspect(b"RIFFxxxx")[0] == "reject"
    assert gate.inspect(wav(0.4 * np.sin(2 * np.pi * 440 * t)))[0] == "ok"
    # cache roundtrip
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        c = EmbeddingCache(Path(tmp) / "c.json")
        c.put("ab" * 32, {"model": "small", "revision": "r", "model_sha256": "s", "emb": emb_to_b64(np.ones(4, np.float32)), "features": {"duration_s": 1}})
        c.save()
        c2 = EmbeddingCache(Path(tmp) / "c.json")
        assert c2.key_ok("ab" * 32, "small", "r", "s")
        assert not c2.key_ok("ab" * 32, "large", "r", "s")
        assert emb_from_b64(c2.get("ab" * 32)["emb"]).tolist() == [1.0] * 4
    # softmax head + threshold calibration
    rng = np.random.default_rng(0)
    X = np.vstack([rng.normal(loc, 0.1, (30, 16)) for loc in (0, 3)]).astype(np.float32)
    ys = [0] * 30 + [1] * 30
    W, b, probs = train_softmax(X, ys, 2, "cpu", iters=200)
    cal = calibrate_threshold(probs, ys, 0.98)
    assert cal["precision"] >= 0.98 and cal["coverage"] > 0.9, cal
    assert dsp_contradiction("kick", {"low_ratio": 0.01, "centroid_hz": 5000})
    assert not dsp_contradiction("kick", {"low_ratio": 0.8, "centroid_hz": 300})
    return {"selftest": "PASS", "checks": "dsp features (centroid/low ratio/onsets/loop bpm), gate rejects, cache keying, softmax calibration, dsp contradiction"}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--corpus"); ap.add_argument("--labels", default="labels.json")
    ap.add_argument("--split", choices=["calibration", "test"])
    ap.add_argument("--model", default="small"); ap.add_argument("--model-dir"); ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--cache-dir", default=str(Path.home() / "Models" / "clap2-cache"))
    ap.add_argument("--margin", type=float, default=0.05)
    ap.add_argument("--train-head", action="store_true", help="train supervised head on the calibration split first")
    ap.add_argument("--dir"); ap.add_argument("--out"); ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--head", help="load a previously trained supervised head JSON (same taxonomy version)")
    args = ap.parse_args()

    if args.selftest:
        print(json.dumps(cmd_selftest(), indent=1))
        return
    cache = EmbeddingCache(Path(args.cache_dir) / f"embeddings-{args.model}.json")
    engine = HybridEngine(args.model_dir, args.model, args.device, cache)
    if args.head:
        raw = json.loads(Path(args.head).read_text())
        assert raw.get("family", {}).get("calibration"), "head without calibration record refused"
        def to_head(h):
            h = dict(h)
            h["W"] = np.array(h["W"], dtype=np.float32)
            h["b"] = np.array(h["b"], dtype=np.float32)
            for k in ("dsp_mean", "dsp_std"):
                if h.get(k) is not None:
                    h[k] = np.array(h[k], dtype=np.float64)
            return h
        engine.set_head({"zs_margin": raw.get("zs_margin", 0.05),
                         "family": to_head(raw["family"]), "structure": to_head(raw["structure"])})

    if args.corpus:
        root = Path(args.corpus).resolve(strict=True)
        if args.train_head:
            train_heads(engine, root, args.labels, args.margin)
        result = evaluate_corpus(engine, root, args.labels, args.split, args.margin)
        cache.save()
        print(json.dumps(result, ensure_ascii=False, indent=1, allow_nan=False))
        return

    if args.dir:
        out_dir = Path(args.dir).resolve(strict=True)
        files = sorted(p for p in out_dir.rglob("*.wav") if p.is_file())
        if args.limit:
            files = files[: args.limit]
        cancelled = {"flag": False}
        def on_sigint(signum, frame):
            cancelled["flag"] = True
        signal.signal(signal.SIGINT, on_sigint)
        items = []
        t0 = time.perf_counter()
        for i, p in enumerate(files):
            if cancelled["flag"]:
                break
            try:
                data = p.read_bytes()[: MAX_BYTES + 1]
                d = engine.analyze_bytes(data, args.margin)
                items.append({"file": str(p.relative_to(out_dir)), "sha256": d["sha256"],
                              "family": d["family"], "structure": d["structure"], "status": d["status"],
                              "reasons": d.get("reasons")})
            except Exception as e:
                items.append({"file": str(p.relative_to(out_dir)), "status": "error", "error": type(e).__name__})
            if (i + 1) % 25 == 0:
                print(json.dumps({"progress": i + 1, "total": len(files)}), file=sys.stderr, flush=True)
        cache.save()
        result = {"schemaVersion": 1, "mode": "proposal-read-only", "no_file_was_modified": True,
                  "model": {"name": args.model, "revision": engine.rev, "sha256": engine.model_sha},
                  "device": str(engine.clap.device), "taxonomy": TAXONOMY_VERSION,
                  "cancelled": cancelled["flag"], "processed": len(items), "total": len(files),
                  "seconds": round(time.perf_counter() - t0, 2), "items": items}
        if args.out:
            Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=1))
        print(json.dumps({k: v for k, v in result.items() if k != "items"}, indent=1))
        return
    ap.error("choose --corpus or --dir")


def train_heads(engine: HybridEngine, root: Path, labels_rel: str, margin: float):
    """Fit softmax heads on the CALIBRATION split only, calibrate thresholds there."""
    rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
    results, _ = engine.embed_all(root, labels_rel, "calibration", margin)
    fam_classes = sorted(pilot.FAMILY)
    cat_classes = STRUCTURE_LABELS
    feats, zs_rows = [], []
    for r, d in results:
        if d["status"] != "ok":
            continue  # rejects/long files carry no embedding; the DSP gate handles them
        rec = engine.cache.get(d["sha256"])
        feats.append(pack_features(rec["features"]))
        if r["type"] in fam_classes:
            zf = d.get("zero_shot_family") or {}
            zs_rows.append((r["type"], zf.get("top"), zf.get("margin")))
    F = np.array(feats)
    dsp_mean = F.mean(axis=0)
    dsp_std = F.std(axis=0)
    # aligned matrices: embedding + standardized DSP features
    Xfam, Xstr = [], []
    ysf, ystr = [], []
    idx_fam = 0
    for r, d in results:
        if d["status"] != "ok":
            continue
        rec = engine.cache.get(d["sha256"])
        e = emb_from_b64(rec["emb"])
        fv = (pack_features(rec["features"]) - dsp_mean) / np.where(dsp_std > 1e-6, dsp_std, 1.0)
        if r["type"] in fam_classes:
            Xfam.append(np.concatenate([e, fv])); ysf.append(fam_classes.index(r["type"]))
        cat = r.get("category") or (r["type"] if r["type"] in ("loop", "multi-sound") else None)
        if cat:
            Xstr.append(np.concatenate([e, fv])); ystr.append(cat_classes.index(cat))
    dev = "cuda:0" if engine.clap.device.type == "cuda" else "cpu"
    W, b, probs = train_softmax(np.array(Xfam), ysf, len(fam_classes), dev)
    cal = calibrate_threshold(probs, ysf, 0.98)
    Ws, bs, probss = train_softmax(np.array(Xstr), ystr, len(cat_classes), dev)
    cals = calibrate_threshold(probss, ystr, 0.98)
    # calibrate the zero-shot fallback margin on calibration scores only
    zs_margin = 0.05
    best = None
    for i in range(41):
        mg = round(0.005 * i, 4)
        pairs = [(t, top if (m is not None and m >= mg and top != "other") else "abstain") for t, top, m in zs_rows]
        acc = [(t, p) for t, p in pairs if p != "abstain"]
        if not acc:
            continue
        prec = sum(t == p for t, p in acc) / len(acc)
        cov = len(acc) / len(pairs)
        if prec >= 0.98 and (best is None or cov > best[1]):
            best = (mg, cov, prec)
    if best is not None:
        zs_margin = best[0]
    head = {"zs_margin": zs_margin,
            "family": {"classes": fam_classes, "W": W, "b": b, "dsp_mean": dsp_mean, "dsp_std": dsp_std,
                       "threshold": cal["threshold"], "calibration": cal},
            "structure": {"classes": cat_classes, "W": Ws, "b": bs, "dsp_mean": dsp_mean, "dsp_std": dsp_std,
                          "threshold": cals["threshold"], "calibration": cals}}
    # persist head next to the cache (weights stay out of Git)
    hp = Path(engine.cache.path).parent / f"head-{engine.model_name}-{TAXONOMY_VERSION}.json"
    serial = {"zs_margin": zs_margin,
              "family": {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in head["family"].items()},
              "structure": {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in head["structure"].items()}}
    hp.write_text(json.dumps(serial))
    engine.set_head(head)
    return head


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as e:
        print(json.dumps({"error_type": type(e).__name__, "detail": "local failure; see local logs"}))
        raise SystemExit(2)
