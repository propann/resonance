#!/usr/bin/env python3
"""Build a controlled, annotated qualification corpus from an AUTHORIZED COPY
of the sound library. The library is only READ; selected files are COPIED to
the output corpus directory. Nothing is moved, renamed or deleted at the source.

Labels come from the library's own curated organization (folder + name tokens),
cross-checked by a DSP plausibility pass; conflicts are flagged in the report
(and listed as "a verifier"), never silently dropped.

Split rule: groups are derived from the source/pack identity (path + stem with
trailing numeric variant stripped). A group belongs to exactly one split, so no
duplicate and no variant of the same source can appear in both splits.
SHA-256 duplicates are refused, exactly like tools/eval-tri-reference.mts.

Synthetic fixtures (silence, DC, corrupt header, truncated, white noise, one
very short hit, one >30 s texture) are generated locally with known truth.

Output: <out>/labels.json (schemaVersion 1, compatible with
eval-tri-reference.mts and eval-clap2-local.py) + <out>/corpus-report.json.
No audio is ever committed to Git; the corpus stays on local disk.

    python tools/build-qualification-corpus.py --library "C:/Users/azoth/Music/AZOTHWAVE" \
        --out "C:/Users/azoth/CORPUS-QUALIF-2027-01-01" --per-family 120 --seed 20270101
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import re
import wave
from pathlib import Path

import numpy as np
import soundfile as sf

# (relative source dir) scanned for the library layout; the type comes from
# folder + name tokens (classify_name). Extra scan roots for rare types.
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
    "01_ONE_SHOTS",   # fallback scan for rare name tokens (pad, strings...)
]
TARGETS = {"kick": 120, "snare": 120, "hihat": 120, "clap": 120, "cymbal": 100,
           "percussion": 120, "bass": 80, "808": 80, "lead": 120, "pad": 80,
           "vocal": 120, "fx": 100, "other": 80, "loop": 120}
TYPES = {"kick", "snare", "hihat", "clap", "cymbal", "percussion", "bass", "808",
         "lead", "pad", "vocal", "fx", "loop", "multi-sound", "other", "reject"}
MAX_BYTES = 16 * 1024 * 1024


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def classify_name(rel_dir: str, stem: str) -> tuple[str, str]:
    """Folder + name tokens -> (type, subtype). Name tokens refine, never replace,
    the folder label; anything unknown falls back to the folder type."""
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
        if "rim" in low or "rimshot" in low:
            return "percussion", "rimshot"
        return "percussion", "perc"
    if "02_BASS_808" in rel_dir:
        return ("808", "808") if "808" in low else ("bass", "bass")
    if "03_MELODIC" in rel_dir or rel_dir == "01_ONE_SHOTS":
        if "pad" in low:
            return "pad", "pad"
        if "piano" in low:
            return "lead", "piano"
        if "string" in low or "cello" in low or "violin" in low:
            return "lead", "strings"
        if rel_dir == "01_ONE_SHOTS":
            return "other", "unknown"  # generic fallback scan: only named tokens kept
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


def group_of(rel_dir: str, stem: str) -> str:
    """Source/pack identity: folder + stem stripped of ALL trailing variant
    tokens (numeric takes, musical keys, BPM tags), so no variant of the same
    source can appear in both splits (leak check enforced by both validators)."""
    s = re.sub(r"(_(\d+|[A-G](#|b)?(maj|min|m)?|\d+BPM))+$", "", stem, flags=re.IGNORECASE)
    return rel_dir + "|" + s


def dsp_plausibility(ctype: str, mono: np.ndarray, rate: int) -> bool:
    """Flag only CLEAR contradictions with the folder label (e.g. a 'kick' that
    is pure high-frequency hiss with no low band). Used to mark corpus rows for
    human review, never as a prediction and never to drop a file."""
    if mono.size < 64:
        return ctype == "reject"
    dur = mono.size / rate
    x = mono - mono.mean()
    if np.max(np.abs(x)) < 1 / 32768:
        return ctype == "reject"
    n = 1 << int(math.floor(math.log2(min(mono.size, 65536))))
    n = max(n, 64)
    spec = np.abs(np.fft.rfft(x[:n] * np.hanning(n)))
    freqs = np.fft.rfftfreq(n, 1 / rate)
    if spec.sum() <= 0:
        return False
    centroid = float((freqs * spec).sum() / spec.sum())
    low = float(spec[freqs < 160].sum() / spec.sum())
    if ctype in ("kick", "808", "bass"):
        return not (low < 0.08 and centroid > 3000)   # no low band at all + bright
    if ctype in ("hihat", "cymbal"):
        return not (low > 0.5 and centroid < 1200)      # pure low thump labelled hat
    if ctype in ("snare", "clap", "percussion"):
        return not (centroid > 9000 and low < 0.02)  # only ultrasonic hiss
    return True


def _wav_bytes(arr: np.ndarray, rate: int, subtype: str = "PCM_16") -> bytes:
    import io
    buf = io.BytesIO()
    sf.write(buf, arr.astype("float32"), rate, format="WAV", subtype=subtype)
    return buf.getvalue()


def synth_fixtures(out: Path, rng: random.Random, rate: int = 44100) -> list[dict]:
    """Synthetic rows with KNOWN truth, generated locally (never copied, never
    from a third-party sample): invalid files (reject), noise (other), a very
    short hit, a >30 s texture (loop), pads and multi-sound kits."""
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
        data = _wav_bytes(arr, rate)
        rows.append({"name": name, "data": data, "type": ctype, "category": cat})
    rows.append({"name": "corrupt", "data": b"RIFF" + b"\x00" * 64, "type": "reject", "category": None})
    good = _wav_bytes(np.zeros(8, dtype=np.float32), rate)
    rows.append({"name": "truncated", "data": good[: len(good) // 2], "type": "reject", "category": None})
    rows.append({"name": "rate384k", "data": _wav_bytes(np.zeros(int(384000), dtype=np.float32), 384000), "type": "reject", "category": None})
    # synthetic pads: detuned saw chord, slow attack, 2 s
    for i in range(30):
        t = np.arange(int(rate * 2)) / rate
        f0 = 110 * (2 ** (i % 12 / 12))
        env = np.minimum(1.0, t / 0.4) * np.minimum(1.0, (2 - t) / 0.5)
        arr = sum(np.sign(np.sin(2 * np.pi * f0 * (1 + 0.003 * k) * t)) * 0.12 for k in range(3)) + 0.1 * np.sin(2 * np.pi * 2 * f0 * t)
        arr = arr + np.random.default_rng(100 + i).standard_normal(len(t)) * 0.01
        rows.append({"name": f"pad{i:02d}", "data": _wav_bytes((arr * env).astype(np.float32), rate), "type": "pad", "category": "one-shot"})
    # synthetic multi-sound: 6 distinct separated hits in one clip (varied per i)
    for i in range(30):
        arr = np.zeros(int(rate * 3), dtype=np.float32)
        base = 80 * (1.13 ** i)
        for k, f in enumerate([base * m for m in (1, 3.7, 15, 37, 75, 110)]):
            s = int(rate * 0.4 * k)
            seg = np.arange(int(rate * 0.25)) / rate
            arr[s : s + len(seg)] += 0.6 * np.exp(-seg * 20) * np.sin(2 * np.pi * f * seg)
        rows.append({"name": f"multi{i:02d}", "data": _wav_bytes(arr, rate), "type": "multi-sound", "category": "multi-sound"})
    for r in rows:
        p = out / r["type"] / f"synth_{r['name']}.wav"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(r["data"])
        r["path"] = f"{r['type']}/synth_{r['name']}.wav"
        r["sha256"] = sha256(r["data"])
        r["group"] = f"synth|{r['name']}"
    return rows


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--library", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--per-family", type=int, default=120, help="default target per type; TARGETS overrides per type")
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
    report = {"library": str(lib), "seed": args.seed, "targets": targets,
              "families": {}, "duplicates_skipped": 0, "too_big_skipped": 0, "dsp_conflicts": []}
    seen_sha: set[str] = set()
    per_type: dict[str, int] = {}

    for rel_dir in SOURCES:
        if rel_dir == "01_ONE_SHOTS":
            continue  # known subfolders already scanned; no generic fallback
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
            h = sha256(data)
            if h in seen_sha:
                report["duplicates_skipped"] += 1
                continue
            seen_sha.add(h)
            rel_out = f"{ctype}/{stem}.wav"
            dst = out / rel_out
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes(data)  # copy; the source is never modified
            category = "loop" if ctype == "loop" else ("multi-sound" if ctype == "multi-sound" else "one-shot")
            conflict = False
            try:
                import io
                w, r = sf.read(io.BytesIO(data), dtype="float32", always_2d=True)
                conflict = not dsp_plausibility(ctype, w.mean(axis=1), r)
            except Exception:
                conflict = True
            entries.append({"file": rel_out, "sha256": h, "group": group_of(rel_dir, stem),
                            "type": ctype, "subtype": subtype, "category": category, "conflict": conflict})
            per_type[ctype] = per_type.get(ctype, 0) + 1
        if all(per_type.get(t, 0) >= targets.get(t, 0) for t in targets):
            break

    # synthetic fixtures fill the types the library cannot supply in quantity
    # (reject, multi-sound, pad). Truth is known by construction.
    for fx in synth_fixtures(out, rng):
        ctype = fx["type"]
        if per_type.get(ctype, 0) >= targets.get(ctype, 30):
            continue
        if fx["sha256"] in seen_sha:
            continue
        seen_sha.add(fx["sha256"])
        entries.append({"file": fx["path"], "sha256": fx["sha256"], "group": fx["group"],
                        "type": ctype, "subtype": "synthetic", "category": fx["category"], "conflict": False})
        per_type[ctype] = per_type.get(ctype, 0) + 1

    # group-level split: a group lives in exactly one split
    groups: dict[str, list[dict]] = {}
    for e in entries:
        groups.setdefault(e["group"], []).append(e)
    gnames = list(groups)
    rng.shuffle(gnames)
    for i, gname in enumerate(gnames):
        split = "calibration" if i % 2 == 0 else "test"
        for e in groups[gname]:
            e["split"] = split
    for e in entries:
        if e["conflict"]:
            report["dsp_conflicts"].append({"file": e["file"], "type": e["type"]})
        f = report["families"].setdefault(e["type"], {"selected": 0, "calibration": 0, "test": 0, "groups": set()})
        f["selected"] += 1
        f[e["split"]] += 1
        f["groups"].add(e["group"])
    for f in report["families"].values():
        f["groups"] = len(f["groups"])

    label_entries = []
    for i, e in enumerate(entries):
        row = {"id": f"Q{i:04d}", "file": e["file"], "sha256": e["sha256"], "group": e["group"],
               "split": e["split"], "type": e["type"], "subtype": e["subtype"]}
        if e["category"] is not None:  # node validator requires the key to be absent, not null
            row["category"] = e["category"]
        label_entries.append(row)
    labels = {"schemaVersion": 1, "entries": label_entries}
    (out / "labels.json").write_text(json.dumps(labels, ensure_ascii=False, indent=1))
    report["total_entries"] = len(entries)
    report["by_split"] = {s: sum(1 for e in entries if e["split"] == s) for s in ("calibration", "test")}
    (out / "corpus-report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1))
    print(json.dumps({"out": str(out), "total": len(entries), **report["by_split"],
                      "types": len(report["families"]), "dsp_conflicts": len(report["dsp_conflicts"]),
                      "per_type": {t: report["families"].get(t, {}).get("selected", 0) for t in sorted(set(targets) | {"reject", "multi-sound"})}}, indent=1))


if __name__ == "__main__":
    main()
