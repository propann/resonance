#!/usr/bin/env python3
"""Build a controlled, annotated qualification corpus from an AUTHORIZED COPY
of the sound library. The library is only READ; selected files are COPIED to
the output corpus directory. Nothing is moved, renamed or deleted at the source.

Hardening (audit 0ce8881, N90/N91):
- every copy gets a UNIQUE deterministic name (<sha256[:16]>_<stem>.wav) and is
  created with O_CREAT|O_EXCL: a collision never overwrites, it fails loudly;
- files are grouped by UNION-FIND over (name/source group) AND (canonical PCM
  SHA-256): identical PCM in different containers/names can never land in two
  different splits, and variants of one source share a group;
- three independent partitions: train (fit) / calibration (thresholds) / test
  (frozen). labels.json keeps split=calibration|test for compatibility with
  eval-tri-reference.mts / eval-clap2-local.py, plus a 'partition' field;
- a final validation pass re-reads every copied file, checks path uniqueness
  and manifest SHA-256, and exits non-zero on any inconsistency.

Labels come from the library's own curated organization (folder + name tokens),
cross-checked by a DSP plausibility pass; conflicts are flagged in the report
("a verifier"), never silently dropped.

No audio is ever committed to Git; the corpus stays on local disk.

    python tools/build-qualification-corpus.py --library "C:/Users/azoth/Music/AZOTHWAVE" \
        --out "C:/Users/azoth/CORPUS-QUALIF-2027-01-01" --seed 20270101
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import random
import re
import stat
from pathlib import Path

import numpy as np
import soundfile as sf

SOURCES = [
    "01_ONE_SHOTS/01_DRUMS/01_KICKS",
    "01_ONE_SHOTS/01_DRUMS/02_SNARES",
    "01_ONE_SHOTS/01_DRUMS/03_HATS",
    "01_ONE_SHOTS/01_DRUMS/04_CLAPS",
    "01_ONE_SHOTS/01_DRUMS/05_CYMBALS",
    "01_ONE_SHOTS/01_DRUMS/06_PERCS",
    "01_ONE_SHOTS/02_BASS_808",
    "01_ONE_SHOTS/03_MELODIC",
    "01_ONE_SHOTS/04_VOCALS",
    "01_ONE_SHOTS/05_FX_TEXTURES",
    "01_ONE_SHOTS/06_KITS_MULTI",
    "02_LOOPS",
]
TARGETS = {"kick": 120, "snare": 120, "hihat": 120, "clap": 120, "cymbal": 100,
           "percussion": 120, "bass": 80, "808": 80, "lead": 120, "pad": 80,
           "vocal": 120, "fx": 100, "other": 80, "loop": 120}
TYPES = {"kick", "snare", "hihat", "clap", "cymbal", "percussion", "bass", "808",
         "lead", "pad", "vocal", "fx", "loop", "multi-sound", "other", "reject"}
MAX_BYTES = 16 * 1024 * 1024


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def pcm_sha(data: bytes) -> str | None:
    """Canonical PCM fingerprint: decoded mono float32 at native rate.
    Container differences (extra chunks, bit depth) with identical audio
    produce the same fingerprint."""
    try:
        w, r = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
    except Exception:
        return None
    if w.size == 0 or not np.isfinite(w).all():
        return None
    return sha256(struct_pack(rate=r, raw=w.mean(axis=1).astype("<f4").tobytes()))


def struct_pack(rate: int, raw: bytes) -> bytes:
    return hashlib.sha256(str(rate).encode() + b"\0" + raw).digest()


def classify_name(rel_dir: str, stem: str) -> tuple[str, str]:
    low = stem.lower()
    if "01_KICKS" in rel_dir:
        return "kick", "kick"
    if "02_SNARES" in rel_dir:
        return "snare", "rimshot" if "rim" in low else "snare"
    if "03_HATS" in rel_dir:
        return "hihat", "hihat-open" if "open" in low else "hihat-closed"
    if "04_CLAPS" in rel_dir:
        return "clap", "clap"
    if "05_CYMBALS" in rel_dir:
        return "cymbal", "ride" if "ride" in low else "crash"
    if "06_PERCS" in rel_dir:
        if "tom" in low:
            return "percussion", "tom"
        if "rim" in low:
            return "percussion", "rimshot"
        return "percussion", "perc"
    if "02_BASS_808" in rel_dir:
        return ("808", "808") if "808" in low else ("bass", "bass")
    if "03_MELODIC" in rel_dir:
        if "pad" in low:
            return "pad", "pad"
        if "piano" in low:
            return "lead", "piano"
        if "string" in low or "cello" in low or "violin" in low:
            return "lead", "strings"
        return "lead", "synth"
    if "04_VOCALS" in rel_dir:
        return "vocal", "vocal"
    if "05_FX_TEXTURES" in rel_dir:
        if low.startswith("az_other") or "texture" in low or "amb" in low:
            return "other", "texture"
        return "fx", "fx"
    if "06_KITS_MULTI" in rel_dir:
        return "multi-sound", "kit"
    if "02_LOOPS" in rel_dir:
        return "loop", "loop"
    return "other", "unknown"


def name_group(rel_dir: str, stem: str) -> str:
    """Source/pack identity: folder + stem stripped of ALL trailing variant
    tokens (numeric takes, musical keys, BPM tags)."""
    s = re.sub(r"(_(\d+|[A-G](#|b)?(maj|min|m)?|\d+BPM))+$", "", stem, flags=re.IGNORECASE)
    return rel_dir + "|" + s


class UnionFind:
    def __init__(self):
        self.parent = {}

    def find(self, x):
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        self.parent[self.find(a)] = self.find(b)


def dsp_plausibility(ctype: str, mono: np.ndarray, rate: int) -> bool:
    """Flag only CLEAR contradictions with the folder label."""
    if mono.size < 64:
        return ctype == "reject"
    x = mono - mono.mean()
    if np.max(np.abs(x)) < 1 / 32768:
        return ctype == "reject"
    n = max(64, 1 << int(math.floor(math.log2(min(mono.size, 65536)))))
    spec = np.abs(np.fft.rfft(x[:n] * np.hanning(n)))
    freqs = np.fft.rfftfreq(n, 1 / rate)
    ssum = spec.sum()
    if ssum <= 0:
        return False
    centroid = float((freqs * spec).sum() / ssum)
    low = float(spec[freqs < 160].sum() / ssum)
    if ctype in ("kick", "808", "bass"):
        return not (low < 0.08 and centroid > 3000)
    if ctype in ("hihat", "cymbal"):
        return not (low > 0.5 and centroid < 1200)
    if ctype in ("snare", "clap", "percussion"):
        return not (centroid > 9000 and low < 0.02)
    return True


def exclusive_write(path: Path, data: bytes) -> bool:
    """N90: create-only write. Returns False if the file already exists with the
    same content (idempotent), raises if it exists with different content."""
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        if path.is_file() and not path.is_symlink() and sha256(path.read_bytes()) == sha256(data):
            return False
        raise ValueError(f"N90: destination already exists with different content: {path}")
    with os.fdopen(fd, "wb") as f:
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    return True


def _wav_bytes(arr: np.ndarray, rate: int, subtype: str = "PCM_16") -> bytes:
    buf = io.BytesIO()
    sf.write(buf, arr.astype("float32"), rate, format="WAV", subtype=subtype)
    return buf.getvalue()


def synth_fixtures(out: Path, rate: int = 44100) -> list[dict]:
    """Synthetic rows with KNOWN truth, generated locally."""
    rows: list[dict] = []
    g = np.random.default_rng(7)
    t2 = np.arange(int(rate * 2)) / rate
    specs = [
        ("silence", np.zeros(int(rate * 2), dtype=np.float32), "reject", None),
        ("dc", np.full(int(rate * 2), 0.5, dtype=np.float32), "reject", None),
        ("nan", np.full(int(rate), np.nan, dtype=np.float32), "reject", None),
        ("empty", np.zeros(0, dtype=np.float32), "reject", None),
        ("noise", (g.standard_normal(int(rate * 2)) * 0.2).astype(np.float32), "other", "one-shot"),
        ("click", None, "clap", "one-shot"),
        ("long_texture", (g.standard_normal(int(rate * 31)) * 0.05).astype(np.float32), "loop", "loop"),
    ]
    click = np.zeros(int(rate * 0.05), dtype=np.float32)
    click[100:140] = 0.8
    for name, arr, ctype, cat in specs:
        if name == "click":
            arr = click
        rows.append({"name": name, "data": _wav_bytes(arr, rate), "type": ctype, "category": cat})
    rows.append({"name": "corrupt", "data": b"RIFF" + b"\x00" * 64, "type": "reject", "category": None})
    good = _wav_bytes(np.zeros(8, dtype=np.float32), rate)
    rows.append({"name": "truncated", "data": good[: len(good) // 2], "type": "reject", "category": None})
    rows.append({"name": "rate384k", "data": _wav_bytes(np.zeros(int(384000), dtype=np.float32), 384000), "type": "reject", "category": None})
    for i in range(30):  # synthetic pads (varied per i)
        t = np.arange(int(rate * 2)) / rate
        f0 = 110 * (2 ** (i % 12 / 12))
        env = np.minimum(1.0, t / 0.4) * np.minimum(1.0, (2 - t) / 0.5)
        arr = sum(np.sign(np.sin(2 * np.pi * f0 * (1 + 0.003 * k) * t)) * 0.12 for k in range(3)) + 0.1 * np.sin(2 * np.pi * 2 * f0 * t)
        arr = arr + np.random.default_rng(100 + i).standard_normal(len(t)) * 0.01
        rows.append({"name": f"pad{i:02d}", "data": _wav_bytes((arr * env).astype(np.float32), rate), "type": "pad", "category": "one-shot"})
    for i in range(30):  # synthetic multi-sound kits (varied per i)
        arr = np.zeros(int(rate * 3), dtype=np.float32)
        base = 80 * (1.13 ** i)
        for k, f in enumerate([base * m for m in (1, 3.7, 15, 37, 75, 110)]):
            s0 = int(rate * 0.4 * k)
            seg = np.arange(int(rate * 0.25)) / rate
            arr[s0: s0 + len(seg)] += 0.6 * np.exp(-seg * 20) * np.sin(2 * np.pi * f * seg)
        rows.append({"name": f"multi{i:02d}", "data": _wav_bytes(arr, rate), "type": "multi-sound", "category": "multi-sound"})
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--library", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--per-family", type=int, default=120)
    ap.add_argument("--seed", type=int, default=20270101)
    ap.add_argument("--max-bytes", type=int, default=MAX_BYTES)
    args = ap.parse_args()

    lib = Path(args.library).resolve(strict=True)
    out = Path(args.out).absolute()
    out.mkdir(parents=True, exist_ok=True)
    out = out.resolve()
    if lib == out or str(out).startswith(str(lib) + "/") or str(lib).startswith(str(out) + "/"):
        raise SystemExit("output corpus must live outside the library")
    rng = random.Random(args.seed)
    targets = {t: (args.per_family if args.per_family != 120 else v) for t, v in TARGETS.items()}

    entries: list[dict] = []
    uf = UnionFind()
    report = {"library": str(lib), "seed": args.seed, "targets": targets,
              "families": {}, "duplicates_skipped": 0, "too_big_skipped": 0, "dsp_conflicts": []}
    seen_file_sha: set[str] = set()
    seen_pcm: set[str] = set()
    per_type: dict[str, int] = {}

    def add_entry(data: bytes, rel_dir: str, stem: str, ctype: str, subtype: str, category, conflict: bool, src_hint: str):
        h = sha256(data)
        if h in seen_file_sha:
            report["duplicates_skipped"] += 1
            return None
        seen_file_sha.add(h)
        pcm = pcm_sha(data)
        if pcm is not None:
            if pcm in seen_pcm:
                report["duplicates_skipped"] += 1  # identical PCM: dedup (N91)
                return None
            seen_pcm.add(pcm)
        # N90: unique deterministic destination, exclusive create
        rel_out = f"{ctype}/{h[:16]}_{stem}.wav"
        dst = out / rel_out
        dst.parent.mkdir(parents=True, exist_ok=True)
        exclusive_write(dst, data)
        ng = name_group(rel_dir, stem)
        uf.union("name|" + ng, "pcm|" + (pcm or h))  # N91: PCM twins share a group
        e = {"file": rel_out, "sha256": h, "pcm_sha256": pcm, "name_group": ng,
             "type": ctype, "subtype": subtype, "category": category, "conflict": conflict}
        entries.append(e)
        per_type[ctype] = per_type.get(ctype, 0) + 1

    for rel_dir in SOURCES:
        src = lib / rel_dir
        if not src.is_dir():
            continue
        files = [p for p in src.rglob("*") if p.is_file() and p.suffix.lower() == ".wav"]
        rng.shuffle(files)
        for p in files:
            stem = p.stem
            ctype, subtype = classify_name(rel_dir, stem)
            if per_type.get(ctype, 0) >= targets.get(ctype, args.per_family):
                continue
            if p.stat().st_size > args.max_bytes:
                report["too_big_skipped"] += 1
                continue
            data = p.read_bytes()
            h0 = sha256(data)
            if h0 in seen_file_sha:
                report["duplicates_skipped"] += 1
                continue
            category = "loop" if ctype == "loop" else ("multi-sound" if ctype == "multi-sound" else "one-shot")
            conflict = False
            try:
                w, r = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
                conflict = not dsp_plausibility(ctype, w.mean(axis=1), r)
            except Exception:
                conflict = True
            if add_entry(data, rel_dir, stem, ctype, subtype, category, conflict, str(p)) is None:
                continue
        if all(per_type.get(t, 0) >= targets.get(t, 0) for t in targets):
            break

    for fx in synth_fixtures(out):
        ctype = fx["type"]
        if per_type.get(ctype, 0) >= targets.get(ctype, 30):
            continue
        add_entry(fx["data"], "synthetic", f"synth_{fx['name']}", ctype, "synthetic", fx["category"], False, "synthetic")

    # recompute FINAL union-find roots now that all unions are done
    for e in entries:
        e["group_key"] = uf.find("name|" + e["name_group"])
    # three partitions by FINAL union-find group: 25% test, then 2/3 train + 1/3 calibration
    groups: dict[str, list[dict]] = {}
    for e in entries:
        groups.setdefault(e["group_key"], []).append(e)
    gnames = list(groups)
    rng.shuffle(gnames)
    n_test = max(1, round(len(gnames) * 0.25))
    for i, gname in enumerate(gnames):
        if i < n_test:
            split, partition = "test", "test"
        elif i < n_test + round((len(gnames) - n_test) * 2 / 3):
            split, partition = "calibration", "train"
        else:
            split, partition = "calibration", "calibration"
        for e in groups[gname]:
            e["split"] = split
            e["partition"] = partition
    for e in entries:
        if e["conflict"]:
            report["dsp_conflicts"].append({"file": e["file"], "type": e["type"]})
        f = report["families"].setdefault(e["type"], {"selected": 0, "train": 0, "calibration": 0, "test": 0, "groups": set()})
        f["selected"] += 1
        f[e["partition"]] += 1
        f["groups"].add(e["group_key"])
    for f in report["families"].values():
        f["groups"] = len(f["groups"])

    # ---- N90/N91 final validation: unique paths, SHA match on re-read,
    # PCM groups never span splits, then publish labels.json
    paths = [e["file"] for e in entries]
    assert len(paths) == len(set(paths)), "N90: duplicate output path"
    pcm_splits: dict[str, set] = {}
    for e in entries:
        p = out / e["file"]
        assert not p.is_symlink() and p.is_file(), f"missing copy {e['file']}"
        assert sha256(p.read_bytes()) == e["sha256"], f"N90: manifest SHA mismatch {e['file']}"
        if e["pcm_sha256"]:
            pcm_splits.setdefault(e["pcm_sha256"], set()).add(e["split"])
    leaks = [k for k, v in pcm_splits.items() if len(v) > 1]
    assert not leaks, f"N91: identical PCM across splits: {len(leaks)} groups"
    group_splits: dict[str, set] = {}
    for e in entries:
        group_splits.setdefault(e["group_key"], set()).add(e["split"])
    assert not [k for k, v in group_splits.items() if len(v) > 1], "group across splits"

    label_entries = []
    for i, e in enumerate(entries):
        row = {"id": f"Q{i:04d}", "file": e["file"], "sha256": e["sha256"], "group": e["group_key"],
               "split": e["split"], "partition": e["partition"], "type": e["type"], "subtype": e["subtype"]}
        if e["category"] is not None:
            row["category"] = e["category"]
        label_entries.append(row)
    (out / "labels.json").write_text(json.dumps({"schemaVersion": 1, "entries": label_entries}, ensure_ascii=False, indent=1))
    report["total_entries"] = len(entries)
    report["partitions"] = {p: sum(1 for e in entries if e["partition"] == p) for p in ("train", "calibration", "test")}
    report["pcm_dedup_groups"] = len(pcm_splits)
    (out / "corpus-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(json.dumps({"out": str(out), "total": len(entries), **report["partitions"],
                      "types": len(report["families"]), "dsp_conflicts": len(report["dsp_conflicts"]),
                      "validation": "paths-unique+sha-ok+pcm-no-split-leak+groups-no-split-leak"}, indent=1))


if __name__ == "__main__":
    main()
