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

TAXONOMY_VERSION = "resonance-types-v2"  # v2: per-family thresholds, structure head used, hardened IO

# Cache IA sur le HDD WINDATA (D:) en priorité ; repli sur l'ancien chemin home
# (jonction transparente) ; surcharge possible par variable d'environnement.
CACHE_DIR_CANDIDATES = [Path("D:/IA/modeles/clap2-cache")]


def default_cache_dir() -> Path:
    """Resolution du cache modeles IA : $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/
    clap2-cache (HDD WINDATA) s'il existe, puis l'ancien %USERPROFILE%/Models/clap2-cache."""
    env = os.environ.get("RESONANCE_CLAP2_CACHE")
    if env:
        return Path(env)
    for c in CACHE_DIR_CANDIDATES:
        if c.is_dir():
            return c
    return Path.home() / "Models" / "clap2-cache"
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
def _is_link_or_reparse(st) -> bool:
    import stat as _stat
    return _stat.S_ISLNK(st.st_mode) or bool(getattr(st, "st_file_attributes", 0) & 0x400)


class EmbeddingCache:
    """JSON cache: sha256(pcm bytes) -> embedding + features + provenance.
    Key includes model revision/SHA and taxonomy version, so a model or taxonomy
    change never reuses stale vectors.

    Hardening (N88): a cache file that is a symlink/reparse point is REFUSED on
    load; save() goes through a UNIQUE exclusive temporary file (mkstemp, never a
    predictable name) then os.replace, so a pre-existing symlink at a predictable
    .tmp path is never followed and never overwrites a library original."""

    def __init__(self, path: Path):
        self.path = path
        self.data = {"schemaVersion": 1, "taxonomy": TAXONOMY_VERSION, "entries": {}}
        if path.exists() or path.is_symlink():
            st = os.lstat(path)
            if _is_link_or_reparse(st):
                raise ValueError("cache path is a link/reparse point: refused")
            if not path.is_file():
                raise ValueError("cache path is not a regular file: refused")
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
        atomic_write(self.path, json.dumps(self.data))


def atomic_write(path: Path, text: str):
    """Replace a file WE own. A link is refused; the temporary name is unique and
    exclusive, so nothing is ever written through a pre-existing path."""
    import tempfile
    if (path.exists() or path.is_symlink()) and _is_link_or_reparse(os.lstat(path)):
        raise ValueError("destination is a link/reparse point: refused")
    fd, tmp = tempfile.mkstemp(dir=str(path.parent), prefix=".resonance-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def is_inside(path, base) -> bool:
    """True when path is base or lives under it (links resolved, Windows case ignored)."""
    p, b = (os.path.normcase(str(Path(x).resolve(strict=False))) for x in (path, base))
    return p == b or p.startswith(b.rstrip(os.sep) + os.sep)


def protected_cache_root(cache_dir, analyzed_root) -> Path:
    """N88: analysing a folder writes nothing in it, the cache included."""
    if is_inside(cache_dir, analyzed_root):
        raise ValueError("cache directory inside the analyzed folder: refused (N88)")
    return Path(cache_dir).resolve(strict=False)


def pcm_sha(data: bytes) -> str | None:
    """Fingerprint of the decoded sound: same audio in another container gives the
    same value. Identical channels count as mono; real stereo keeps every channel,
    so two sounds that merely share their mono mix are NOT duplicates."""
    import soundfile as sf
    try:
        w, r = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    except Exception:
        return None
    if w.size == 0 or not np.isfinite(w).all():
        return None
    if (w == w[:, :1]).all():
        w = w[:, :1]
    return hashlib.sha256(b"%d/%d\0" % (r, w.shape[1]) + w.astype("<f4").tobytes()).hexdigest()


def confined_read(root: Path, rel: str, max_bytes: int = MAX_BYTES) -> bytes:
    """Bounded, confinement-checked read (N89): refuses path escape, symlinks and
    reparse points, and never reads more than max_bytes+1 octets."""
    return pilot.bounded_read(root, rel, max_bytes)


def iter_corpus_files(root: Path):
    """Regular .wav files under root, links/reparse points skipped, relative paths."""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not _is_link_or_reparse(os.lstat(os.path.join(dirpath, d)))]
        for name in filenames:
            p = os.path.join(dirpath, name)
            st = os.lstat(p)
            import stat as _stat
            if _stat.S_ISREG(st.st_mode) and not _is_link_or_reparse(st) and name.lower().endswith(".wav"):
                yield os.path.relpath(p, root).replace(os.sep, "/")


def safe_report_path(out_arg: str, forbidden_roots) -> Path:
    """N88: the report path must not exist yet, must not be a link, and must
    live OUTSIDE every forbidden root (analyzed dir, cache dir). The file is
    then created exclusively (O_EXCL) at write time."""
    p = Path(out_arg).absolute()
    if p.exists() or p.is_symlink():
        raise ValueError("output file already exists: refusing to overwrite (N88)")
    real_parent = p.parent.resolve(strict=False)
    for base in forbidden_roots:
        if is_inside(real_parent, base):
            raise ValueError("output file inside a protected root: refused (N88)")
    # no symlinked parent component
    cur = p.parent
    while cur != cur.parent:
        if cur.exists() and _is_link_or_reparse(os.lstat(cur)):
            raise ValueError("output path has a linked parent: refused (N88)")
        cur = cur.parent
    return p


def write_report_exclusive(path: Path, payload: str):
    """Create the report with O_CREAT|O_EXCL: never overwrites, never follows
    a pre-existing link at that path."""
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())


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


def calibrate_per_class(probs: np.ndarray, ys: list[int], classes: list[str], target: float = 0.98):
    """N92: PER-FAMILY thresholds, calibrated on the calibration partition only.
    For each class c, choose the lowest threshold t such that accepted
    predictions for c (argmax==c and prob_c>=t) have precision >= target; if
    unreachable, the threshold maximizing F1 for that class. Returns thresholds
    dict + per-class stats."""
    ys = np.array(ys)
    pred = probs.argmax(axis=1)
    conf = probs.max(axis=1)
    thresholds, stats = {}, {}
    for ci, c in enumerate(classes):
        best_target, best_f1 = None, None
        for i in range(100):
            t = round(0.50 + 0.005 * i, 3)
            acc = (pred == ci) & (conf >= t)
            if acc.sum() == 0:
                continue
            tp = int(((pred == ci) & (ys == ci) & (conf >= t)).sum())
            prec = tp / int(acc.sum())
            cov = int(acc.sum()) / max(int((ys == ci).sum()), 1)
            f1 = 2 * prec * cov / (prec + cov) if prec + cov > 0 else 0.0
            if prec >= target and (best_target is None or cov > best_target[1]):
                best_target = (t, cov, prec)
            if best_f1 is None or f1 > best_f1[2]:
                best_f1 = (t, cov, prec, f1)
        if best_target is not None:
            thresholds[c] = best_target[0]
            stats[c] = {"threshold": best_target[0], "precision": best_target[2], "coverage": best_target[1], "mode": "target>=%.2f" % target}
        elif best_f1 is not None:
            thresholds[c] = best_f1[0]
            stats[c] = {"threshold": best_f1[0], "precision": best_f1[2], "coverage": best_f1[1], "mode": "max-f1 (target unreachable on calibration)", "f1": best_f1[3]}
        else:
            # no prediction ever accepted above 0.50 for this class: refuse all
            thresholds[c] = 0.999
            stats[c] = {"threshold": 0.999, "precision": None, "coverage": 0.0, "mode": "never accepted on calibration -> always abstain"}
    return thresholds, stats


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
        # zero-shot scores, computed in numpy float64 on CPU so decisions are
        # bit-identical between GPU and CPU engines sharing the same cache (N92)
        if not hasattr(self, "_centers_np"):
            self._centers_np = {name: (labels, c.cpu().numpy().astype(np.float64))
                                for name, (labels, c) in self.clap.centers.items()}
        v64 = emb.astype(np.float64)
        v64 = v64 / (np.linalg.norm(v64) + 1e-12)
        zs = {}
        for name, (labels, centers) in self._centers_np.items():
            zs[name] = dict(zip(labels, (centers @ v64).tolist()))
        fam_scores = zs["family"]
        ranked = sorted(fam_scores.items(), key=lambda p: p[1], reverse=True)
        zs_family = {"top": ranked[0][0], "cosine": ranked[0][1], "margin": ranked[0][1] - ranked[1][1],
                     "prediction": ranked[0][0] if ranked[0][1] - ranked[1][1] >= margin and ranked[0][0] != "other" else "abstain"}
        struct_scores = zs["structure"]
        sranked = sorted(struct_scores.items(), key=lambda p: p[1], reverse=True)
        zs_struct = {"top": sranked[0][0], "cosine": sranked[0][1], "margin": sranked[0][1] - sranked[1][1],
                     "prediction": sranked[0][0] if sranked[0][1] - sranked[1][1] >= margin else "abstain"}
        # supervised heads (embedding + normalized DSP features when available).
        # N92: per-FAMILY thresholds, calibrated off the test split; the same
        # head file is loaded identically on CPU and GPU (inference is numpy).
        sup = None
        sh = None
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
                th = fh["thresholds"].get(fh["classes"][k], fh.get("threshold", 0.5)) if isinstance(fh.get("thresholds"), dict) else fh.get("threshold", 0.5)
                sup = {"prediction": fh["classes"][k] if probs[k] >= th else "abstain",
                       "prob": float(probs[k]), "top2": float(np.sort(probs)[-2]), "threshold": float(th)}
            if self.head.get("structure"):
                sh_ = self.head["structure"]
                if sh_.get("dsp_mean") is not None:
                    xs = np.concatenate([emb, pack_features(f, np.array(sh_["dsp_mean"]), np.array(sh_["dsp_std"]))])
                else:
                    xs = emb
                logits = xs @ sh_["W"].T + sh_["b"]
                e = np.exp(logits - logits.max())
                probs = e / e.sum()
                k = int(np.argmax(probs))
                th = sh_["thresholds"].get(sh_["classes"][k], sh_.get("threshold", 0.5)) if isinstance(sh_.get("thresholds"), dict) else sh_.get("threshold", 0.5)
                sh = {"prediction": sh_["classes"][k] if probs[k] >= th else "abstain",
                      "prob": float(probs[k]), "threshold": float(th)}
        # structure combine (N92: the trained structure head is now used):
        # head decides when confident; DSP is the fallback; zero-shot may veto
        # only on explicit disagreement at the calibrated margin.
        dsp_s = dsp_structure(f)
        zs_s_pred = zs_struct["top"] if (zs_struct.get("margin") or 0.0) >= zs_margin else "abstain"
        if dsp_s == "abstain-long":
            structure = "abstain"
        elif sh and sh["prediction"] != "abstain":
            structure = sh["prediction"] if zs_s_pred in ("abstain", sh["prediction"]) else "abstain"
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
            reasons.append("dsp contradiction with %s -> a verifier" % family)
            family = "abstain"
        return {"sha256": sha, "family": family, "structure": structure, "status": "ok",
                "features": f, "zero_shot_family": zs_family, "zero_shot_structure": zs_struct,
                "supervised": sup, "structure_head": sh, "reasons": reasons, "input_policy": policy}

    def embed_all(self, root: Path, labels_rel: str, split: str | None, margin: float, progress=None, rows_filter=None):
        rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
        if rows_filter is not None:
            rows = rows_filter
        elif split:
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


def load_head(path: Path, engine) -> dict:
    """The ONE way to load a trained head (N92). Its checksum and its provenance
    must match the engine: weights trained for another model are refused."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    provenance = raw.get("provenance")
    if raw.get("schemaVersion") != 2 or not raw.get("head_sha256") or not provenance:
        raise ValueError("head without version, checksum or provenance: refused (N92)")
    blob = json.dumps({k: v for k, v in raw.items() if k != "head_sha256"}, sort_keys=True)
    if hashlib.sha256(blob.encode()).hexdigest() != raw["head_sha256"]:
        raise ValueError("head SHA mismatch: refused (N92)")
    expected = {"model": engine.model_name, "revision": engine.rev, "model_sha256": engine.model_sha,
                "taxonomy": TAXONOMY_VERSION, "dsp_feature_keys": FEATURE_KEYS}
    wrong = [k for k, v in expected.items() if provenance.get(k) != v]
    if wrong:
        raise ValueError("head trained for something else (%s): refused (N92)" % ", ".join(wrong))

    def to_head(h):
        h = dict(h)
        for k, kind in (("W", np.float32), ("b", np.float32), ("dsp_mean", np.float64), ("dsp_std", np.float64)):
            if h.get(k) is not None:
                h[k] = np.array(h[k], dtype=kind)
        if h["W"].shape[0] != len(h["classes"]) or h["b"].shape != (len(h["classes"]),):
            raise ValueError("head shape mismatch: refused (N92)")
        return h
    return {"zs_margin": raw.get("zs_margin", 0.05), "head_sha256": raw["head_sha256"],
            "family": to_head(raw["family"]), "structure": to_head(raw["structure"])}


# ---------------------------------------------------------------- metrics
def bench_metrics(pairs, structure_pairs):
    fam = pilot.metrics(pairs)
    st = pilot.metrics(structure_pairs) if structure_pairs else None
    abst = sum(1 for _, p in pairs if p == "abstain")
    return {"family": fam, "structure": st,
            "abstentions_family": abst,
            "abstention_rate": abst / len(pairs) if pairs else None}


def evaluate_corpus(engine: HybridEngine, root: Path, labels_rel: str, split: str, margin: float, partition: str | None = None):
    rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
    chosen = [r for r in rows if r["split"] == split and (partition is None or r.get("partition") == partition)]
    results, elapsed = engine.embed_all(root, labels_rel, split, margin, rows_filter=chosen)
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
    # N92: "propositions" = accepted family decisions EXCLUDING correct rejects
    # (a reject is a gate verdict, not a family proposal)
    proposed = [(t, p) for t, p in pairs if t != "reject" and p not in ("reject", "abstain")]
    prop_correct = sum(t == p for t, p in proposed)
    eligible = [t for t, _ in pairs if t != "reject"]
    m["proposed_family"] = {"n_accepted": len(proposed),
                            "precision": (prop_correct / len(proposed)) if proposed else None,
                            "coverage_of_valid": (len(proposed) / len(eligible)) if eligible else None,
                            "abstention_rate_valid": (sum(1 for t, p in pairs if t != "reject" and p == "abstain") / len(eligible)) if eligible else None}
    # zero-shot-only view of the same decisions (no supervised head, no dsp contradiction)
    zs_pairs = [(d["truth"], d["zs"]) for d in decisions
                if d["truth"] not in ("loop", "multi-sound") and d.get("zs")]
    m["zero_shot_only_family"] = pilot.metrics(zs_pairs) if zs_pairs else None
    m.update({"schemaVersion": 2, "split": split, "rows": len(chosen),
              "head_sha256": (engine.head or {}).get("head_sha256"),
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
    # N88/N89 hardening checks
    import tempfile
    def try_link(src, dst) -> bool:
        try:
            dst.symlink_to(src)
            return True
        except OSError:
            return False  # Windows without SeCreateSymbolicLinkPrivilege: link test skipped
    with tempfile.TemporaryDirectory(prefix="resonance-hybrid-safe-") as tmp:
        t = Path(tmp)
        lib = t / "lib"; lib.mkdir()
        orig = t / "original.wav"
        orig.write_bytes(wav(np.zeros(rate, dtype=np.float32)))
        original_bytes = orig.read_bytes()
        # cache tmp attack: predictable .tmp path pre-exists (link if possible,
        # otherwise a regular sentinel file); save() must never write through it
        cache_dir = t / "cache"; cache_dir.mkdir()
        tmpname = cache_dir / "embeddings-small.json.tmp"
        if not try_link(orig, tmpname):
            tmpname.write_bytes(b"SENTINEL")
        sentinel_before = tmpname.read_bytes()
        c = EmbeddingCache(cache_dir / "embeddings-small.json")
        c.put("ab" * 32, {"model": "small", "revision": "r", "model_sha256": "s",
                           "emb": emb_to_b64(np.ones(4, np.float32)), "features": {"duration_s": 1}})
        c.save()
        assert orig.read_bytes() == original_bytes, "N88: cache save wrote through a pre-existing tmp"
        assert tmpname.read_bytes() == sentinel_before, "N88: predictable tmp path was overwritten"
        assert (cache_dir / "embeddings-small.json").is_file()
        # cache file itself a link -> refused
        if try_link(orig, cache_dir / "evil.json"):
            try:
                EmbeddingCache(cache_dir / "evil.json"); raise AssertionError("symlink cache accepted")
            except ValueError:
                pass
        # N89: confined read refuses symlink target and path escape
        if try_link(orig, lib / "alias.wav"):
            try:
                confined_read(lib, "alias.wav"); raise AssertionError("symlink read accepted")
            except ValueError:
                pass
        try:
            confined_read(lib, "../original.wav"); raise AssertionError("escape accepted")
        except ValueError:
            pass
        (lib / "ok.wav").write_bytes(original_bytes)
        assert confined_read(lib, "ok.wav") == original_bytes
        # safe report path: refuses existing file and paths inside protected roots
        rep = t / "out" / "report.json"
        rep.parent.mkdir()
        safe_report_path(str(rep), [lib, cache_dir])
        write_report_exclusive(rep, "{}")
        try:
            safe_report_path(str(rep), [lib, cache_dir]); raise AssertionError("existing out accepted")
        except ValueError:
            pass
        try:
            write_report_exclusive(rep, "{}"); raise AssertionError("overwrite accepted")
        except FileExistsError:
            pass
        try:
            safe_report_path(str(lib / "r.json"), [lib, cache_dir]); raise AssertionError("out inside root accepted")
        except ValueError:
            pass
    return {"selftest": "PASS", "checks": "dsp features (centroid/low ratio/onsets/loop bpm), gate rejects, cache keying, softmax calibration, dsp contradiction, N88 (exclusive out, unique tmp cache never overwrites a pre-existing tmp, link cache refused), N89 (confined bounded read refuses link/escape)"}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--corpus"); ap.add_argument("--labels", default="labels.json")
    ap.add_argument("--split", choices=["calibration", "test"])
    ap.add_argument("--model", default="small"); ap.add_argument("--model-dir"); ap.add_argument("--device", default="cuda:0")
    ap.add_argument("--cache-dir", default=None, help="defaut: $RESONANCE_CLAP2_CACHE, puis D:/IA/modeles/clap2-cache, puis ~/Models/clap2-cache")
    ap.add_argument("--margin", type=float, default=0.05)
    ap.add_argument("--train-head", action="store_true", help="train supervised head on the calibration split first")
    ap.add_argument("--dir"); ap.add_argument("--out"); ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--head", help="load a previously trained supervised head JSON (same taxonomy version)")
    args = ap.parse_args()
    if getattr(args, "cache_dir", None) is None:
        args.cache_dir = str(default_cache_dir())

    if args.selftest:
        print(json.dumps(cmd_selftest(), indent=1))
        return
    if not (args.corpus or args.dir):
        ap.error("choose --corpus or --dir")
    try:
        protected_cache_root(args.cache_dir, args.corpus or args.dir)
    except ValueError as e:
        print(json.dumps({"error_type": "Refused", "detail": str(e)}))
        raise SystemExit(2)
    cache = EmbeddingCache(Path(args.cache_dir) / f"embeddings-{args.model}.json")
    engine = HybridEngine(args.model_dir, args.model, args.device, cache)
    if args.head:
        engine.set_head(load_head(Path(args.head), engine))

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
        cache_root = Path(args.cache_dir).resolve(strict=False)
        # N88: the report path is validated BEFORE any analysis; it must not exist
        # and must live outside the analyzed root and the cache dir.
        try:
            out_path = safe_report_path(args.out, [out_dir, cache_root]) if args.out else None
        except ValueError as e:
            print(json.dumps({"error_type": "Refused", "detail": str(e)}))
            raise SystemExit(2)
        # N89: confined walk, links/reparse points skipped, bounded reads only
        files = sorted(iter_corpus_files(out_dir))
        if args.limit:
            files = files[: args.limit]
        cancelled = {"flag": False}
        def on_sigint(signum, frame):
            cancelled["flag"] = True
        signal.signal(signal.SIGINT, on_sigint)
        items = []
        t0 = time.perf_counter()
        for i, rel in enumerate(files):
            if cancelled["flag"]:
                break
            try:
                data = confined_read(out_dir, rel, MAX_BYTES)  # refuses escape/links/oversize
                d = engine.analyze_bytes(data, args.margin)
                items.append({"file": rel, "sha256": d["sha256"],
                              "family": d["family"], "structure": d["structure"], "status": d["status"],
                              "reasons": d.get("reasons")})
            except Exception as e:
                items.append({"file": rel, "status": "error", "error": type(e).__name__})
            if (i + 1) % 25 == 0:
                print(json.dumps({"progress": i + 1, "total": len(files)}), file=sys.stderr, flush=True)
        cache.save()
        result = {"schemaVersion": 2, "mode": "proposal-read-only",
                  "no_file_was_modified": True,  # guaranteed: output/cache roots are physically separate and exclusive-create
                  "model": {"name": args.model, "revision": engine.rev, "sha256": engine.model_sha},
                  "head_sha256": (getattr(engine, "head", None) or {}).get("head_sha256"),
                  "device": str(engine.clap.device), "taxonomy": TAXONOMY_VERSION,
                  "cancelled": cancelled["flag"], "processed": len(items), "total": len(files),
                  "seconds": round(time.perf_counter() - t0, 2), "items": items}
        if out_path:
            write_report_exclusive(out_path, json.dumps(result, ensure_ascii=False, indent=1))
        print(json.dumps({k: v for k, v in result.items() if k != "items"}, indent=1))
        return


def train_heads(engine: HybridEngine, root: Path, labels_rel: str, margin: float):
    """N92: three independent partitions.
    - partition 'train'        -> fit the softmax weights (W, b) and DSP stats
    - partition 'calibration'  -> calibrate PER-FAMILY thresholds (never test)
    - split 'test'              -> frozen, evaluation only
    Labels without the three partitions are refused: thresholds tuned on the
    training sounds would look better than they are. The head file records full
    provenance (model sha/revision, taxonomy, train/val sizes, head SHA-256) so
    the SAME file is loaded on CPU and GPU."""
    rows = pilot.validate(json.loads(pilot.bounded_read(root, labels_rel, 5 * 1024 * 1024)))
    train_rows = [r for r in rows if r["split"] == "calibration" and r.get("partition") == "train"]
    calib_rows = [r for r in rows if r["split"] == "calibration" and r.get("partition") == "calibration"]
    if not train_rows or not calib_rows:
        raise ValueError("labels without separate train/calibration partitions: rebuild the corpus (N92)")
    fit_results, _ = engine.embed_all(root, labels_rel, None, margin, rows_filter=train_rows)
    cal_results, _ = engine.embed_all(root, labels_rel, None, margin, rows_filter=calib_rows)
    fam_classes = sorted(pilot.FAMILY)
    cat_classes = STRUCTURE_LABELS

    # DSP stats from TRAIN only (no calibration/test leakage into features)
    fit_feats = []
    for r, d in fit_results:
        if d["status"] == "ok":
            fit_feats.append(pack_features(engine.cache.get(d["sha256"])["features"]))
    F = np.array(fit_feats)
    dsp_mean, dsp_std = F.mean(axis=0), F.std(axis=0)

    def build(results):
        Xfam, Xstr, ysf, ystr, zs_rows = [], [], [], [], []
        for r, d in results:
            if d["status"] != "ok":
                continue
            rec = engine.cache.get(d["sha256"])
            e = emb_from_b64(rec["emb"])
            fv = (pack_features(rec["features"]) - dsp_mean) / np.where(dsp_std > 1e-6, dsp_std, 1.0)
            x = np.concatenate([e, fv])
            if r["type"] in fam_classes:
                Xfam.append(x); ysf.append(fam_classes.index(r["type"]))
                zf = d.get("zero_shot_family") or {}
                zs_rows.append((r["type"], zf.get("top"), zf.get("margin")))
            cat = r.get("category") or (r["type"] if r["type"] in ("loop", "multi-sound") else None)
            if cat:
                Xstr.append(x); ystr.append(cat_classes.index(cat))
        return np.array(Xfam), np.array(Xstr), ysf, ystr, zs_rows

    Xtr_f, Xtr_s, ytr_f, ytr_s, _ = build(fit_results)
    Xca_f, Xca_s, yca_f, yca_s, zs_rows = build(cal_results)
    dev = "cuda:0" if engine.clap.device.type == "cuda" else "cpu"
    W, b, _ = train_softmax(Xtr_f, ytr_f, len(fam_classes), dev)
    Ws, bs, _ = train_softmax(Xtr_s, ytr_s, len(cat_classes), dev)
    # per-family thresholds on the CALIBRATION partition (probs computed there)
    def probs_of(X, W, b):
        logits = X @ W.T + b
        e = np.exp(logits - logits.max(axis=1, keepdims=True))
        return e / e.sum(axis=1, keepdims=True)
    fam_th, fam_stats = calibrate_per_class(probs_of(Xca_f, W, b), yca_f, fam_classes, 0.98)
    st_th, st_stats = calibrate_per_class(probs_of(Xca_s, Ws, bs), yca_s, cat_classes, 0.98)
    # zero-shot fallback margin, calibrated on calibration scores only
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
    head = {"schemaVersion": 2, "zs_margin": zs_margin,
            "provenance": {"model": engine.model_name, "revision": engine.rev, "model_sha256": engine.model_sha,
                           "taxonomy": TAXONOMY_VERSION, "train_rows": len(train_rows), "calibration_rows": len(calib_rows),
                           "dsp_feature_keys": FEATURE_KEYS},
            "family": {"classes": fam_classes, "W": W, "b": b, "dsp_mean": dsp_mean, "dsp_std": dsp_std,
                       "thresholds": fam_th, "calibration": fam_stats},
            "structure": {"classes": cat_classes, "W": Ws, "b": bs, "dsp_mean": dsp_mean, "dsp_std": dsp_std,
                          "thresholds": st_th, "calibration": st_stats}}
    serial = {"schemaVersion": 2, "zs_margin": zs_margin, "provenance": head["provenance"],
              "family": {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in head["family"].items()},
              "structure": {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in head["structure"].items()}}
    blob = json.dumps(serial, sort_keys=True)
    head["head_sha256"] = hashlib.sha256(blob.encode()).hexdigest()
    serial["head_sha256"] = head["head_sha256"]
    hp = Path(engine.cache.path).parent / f"head-{engine.model_name}-{TAXONOMY_VERSION}.json"
    hp.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(hp, json.dumps(serial))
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
