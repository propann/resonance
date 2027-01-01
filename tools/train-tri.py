#!/usr/bin/env python3
"""Apprentissage de la tête « famille » du tri IA. Lecture seule sur la bibliothèque.

La vérité vient du mot du FABRICANT dans le nom d'origine (`audit-rangement.mts`),
jamais du dossier : les dossiers viennent de l'ancien tri, erreurs comprises.

L'examen se fait en cinq parts, par collection : un son n'est jamais jugé par un
modèle qui a entendu sa collection, ni un quasi-doublon. Une famille trop peu sûre
reçoit un seuil impossible : ses sons partent toujours en « À vérifier ».

    npx tsx tools/audit-rangement.mts <bibliothèque> --out verite.json
    python tools/train-tri.py --library <bibliothèque> --truth verite.json \
        --model-dir <modèle CLAP2 small> --structure-head <tête existante> \
        --work <dossier de travail> --out <nouvelle tête.json>
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as futures
import hashlib
import io
import json
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hybrid_tri as h

MERGE = {"808": "bass", "pad": "lead"}  # même dossier : inutile de les départager
PER_FAMILY, PER_COLLECTION = 700, 70
FOLDS, SEEDS, EMB_SCALE = 5, 3, 22.0
TARGET, FLOOR = 0.90, 0.85  # précision visée ; en dessous du plancher, la famille s'abstient


def choose(truth: list[dict]) -> list[tuple[str, str, str]]:
    """Sélection équilibrée : aucune collection ne domine une famille."""
    by = collections.defaultdict(list)
    for t in truth:
        by[MERGE.get(t["type"], t["type"])].append(t)
    rnd, out = random.Random(20270101), []
    for family in sorted(by):
        rows = sorted(by[family], key=lambda t: t["fichier"])
        rnd.shuffle(rows)
        per, kept = collections.Counter(), 0
        for t in rows:
            if kept < PER_FAMILY and per[t["collection"]] < PER_COLLECTION:
                per[t["collection"]] += 1
                kept += 1
                out.append((t["fichier"], family, t["collection"]))
    return out


def beginning(data: bytes, seconds: int = 29) -> bytes:
    import soundfile as sf
    rate = sf.info(io.BytesIO(data)).samplerate
    wave, _ = sf.read(io.BytesIO(data), frames=seconds * rate, always_2d=True, dtype="float32")
    out = io.BytesIO()
    sf.write(out, wave, rate, format="WAV", subtype="PCM_24")
    return out.getvalue()


def listen(library: Path, rows, clap, log):
    import torch

    def prepare(row):
        try:
            data = h.confined_read(library, row[0])
            status, content = clap.inspect(data)
            if status == "abstain":  # plus de 30 s : le début suffit pour une opinion
                status, content = clap.inspect(beginning(data))
            if status != "ok":
                return None
            mono, rate, _ = content
            return row, h.pcm_sha(data), h.pack_features(h.dsp_features(mono, rate)), clap.transform((torch.from_numpy(mono[None, :]), rate))
        except (OSError, ValueError, RuntimeError):
            return None

    emb, dsp, kept, batch = [], [], [], []

    def flush():
        if not batch:
            return
        with torch.inference_mode():
            stacked = {k: torch.stack([b[3][k] for b in batch]).to(clap.device) for k in batch[0][3]}
            emb.append(clap.model.encode_audio(stacked, normalize=True).cpu().numpy())
        for row, sha, features, _ in batch:
            dsp.append(features)
            kept.append((*row, sha))
        batch.clear()

    with futures.ThreadPoolExecutor(8) as pool:
        for start in range(0, len(rows), 256):
            for item in pool.map(prepare, rows[start:start + 256]):
                if item is None:
                    continue
                if batch and any(item[3][k].shape != batch[0][3][k].shape for k in item[3]):
                    flush()
                batch.append(item)
                if len(batch) == 32:
                    flush()
            log(f"{min(start + 256, len(rows))}/{len(rows)} sons écoutés")
    flush()
    return np.concatenate(emb), np.array(dsp, dtype=np.float32), np.array(kept)


def groups_of(emb: np.ndarray, collection: np.ndarray, pcm: np.ndarray):
    """Collections réunies si elles partagent un son ; quasi-doublons d'une autre retirés."""
    n, parent = len(emb), list(range(len(emb)))

    def find(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a
    for key in (collection, pcm):
        first = {}
        for i, k in enumerate(key):
            parent[find(i)] = find(first.setdefault(k, i))
    unit = emb / np.linalg.norm(emb, axis=1, keepdims=True)
    keep = np.ones(n, bool)
    for start in range(0, n, 1000):
        for a, b in zip(*np.where(unit[start:start + 1000] @ unit.T > 0.997)):
            a += start
            if a > b and keep[b] and find(a) != find(b):
                keep[a] = False
    return np.array([find(i) for i in range(n)]), keep


def split(group: np.ndarray, y: np.ndarray, k: int) -> np.ndarray:
    """Groupes entiers, familles équilibrées entre les parts."""
    total, load, part = np.bincount(y, minlength=k), np.zeros((FOLDS, k)), {}
    for g in sorted(set(group), key=lambda g: (-(group == g).sum(), g)):
        mine = np.bincount(y[group == g], minlength=k)
        cost = [(((load[j] + mine) / total) ** 2).sum() - ((load[j] / total) ** 2).sum() for j in range(FOLDS)]
        part[g] = int(np.argmin(cost))
        load[part[g]] += mine
    return np.array([part[g] for g in group])


def fit(emb, dsp, y, k, device):
    """Tête linéaire, moyenne de plusieurs départs ; rendue au format de hybrid_tri."""
    import torch
    mean, std = dsp.mean(0).astype(np.float64), dsp.std(0).astype(np.float64)
    norm = (dsp - mean) / np.where(std > 1e-6, std, 1.0)
    x = torch.tensor(np.concatenate([emb * EMB_SCALE, norm], 1), dtype=torch.float32, device=device)
    t = torch.tensor(y, device=device)
    count = torch.bincount(t, minlength=k).float()
    # Une famille absente ou rarissime ne doit pas écraser les autres.
    weight = torch.where(count > 0, 1 / count.clamp(min=50), 0)
    weight = weight / weight.sum() * k
    W, b = 0.0, 0.0
    for seed in range(SEEDS):
        torch.manual_seed(seed)
        net, drop = torch.nn.Linear(x.shape[1], k).to(device), torch.nn.Dropout(0.3)
        opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.3)
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, 40)
        for _ in range(40):
            order = torch.randperm(len(x), device=device)
            for i in range(0, len(x), 128):
                idx = order[i:i + 128]
                opt.zero_grad()
                torch.nn.functional.cross_entropy(net(drop(x[idx])), t[idx], weight=weight, label_smoothing=0.05).backward()
                opt.step()
            sched.step()
        W, b = W + net.weight.detach().cpu().numpy() / SEEDS, b + net.bias.detach().cpu().numpy() / SEEDS
    W = W.copy()
    W[:, :emb.shape[1]] *= EMB_SCALE
    return {"W": W, "b": b, "dsp_mean": mean, "dsp_std": std}


def probabilities(head, emb, dsp):
    norm = (dsp - head["dsp_mean"]) / np.where(head["dsp_std"] > 1e-6, head["dsp_std"], 1.0)
    z = np.concatenate([emb, norm], 1) @ head["W"].T + head["b"]
    z = np.exp(z - z.max(1, keepdims=True))
    return z / z.sum(1, keepdims=True)


def threshold(conf: np.ndarray, good: np.ndarray, target: float) -> float:
    """Le seuil le plus bas qui tient la précision visée sur au moins 20 sons ; sinon impossible."""
    order = np.argsort(-conf)
    running = np.cumsum(good[order]) / np.arange(1, len(order) + 1)
    valid = np.where((running >= target) & (np.arange(1, len(order) + 1) >= 20))[0]
    return float(conf[order][valid[-1]]) if len(valid) else 1.01


def examine(proba, y, part, classes):
    """Seuils appris sur quatre parts, précision lue sur la cinquième."""
    pred, conf = proba.argmax(1), proba.max(1)
    good, accepted = pred == y, np.zeros(len(y), bool)
    for fold in range(FOLDS):
        for c in range(len(classes)):
            other = (part != fold) & (pred == c)
            accepted |= (part == fold) & (pred == c) & (conf >= threshold(conf[other], good[other], TARGET))
    families = {}
    for c, name in enumerate(classes):
        mine = accepted & (pred == c)
        families[name] = {"sons": int((y == c).sum()), "reconnus": round(float(good[y == c].mean()), 3),
                          "proposes": int(mine.sum()), "precision_proposes": round(float(good[mine].mean()), 3) if mine.any() else None}
        families[name]["abstention"] = not mine.any() or families[name]["precision_proposes"] < FLOOR
    safe = accepted & ~np.array([families[classes[c]]["abstention"] for c in pred])
    return {"justes": round(float(good.mean()), 3), "proposes": round(float(safe.mean()), 3),
            "precision_proposes": round(float(good[safe].mean()), 3) if safe.any() else None, "familles": families}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ("--library", "--truth", "--model-dir", "--structure-head", "--work", "--out"):
        ap.add_argument(name, required=True)
    ap.add_argument("--device", default="cuda:0")
    args = ap.parse_args()
    library = Path(args.library).resolve(strict=True)
    work = h.protected_cache_root(args.work, library)
    out = h.safe_report_path(args.out, [library])
    log = lambda text: print(text, file=sys.stderr, flush=True)

    truth_bytes = Path(args.truth).read_bytes()
    rows = choose(json.loads(truth_bytes)["verite"])
    truth_sha = hashlib.sha256(truth_bytes).hexdigest()
    store = work / f"ecoute-{truth_sha[:12]}.npz"
    if store.exists():
        saved = np.load(store)
        emb, dsp, kept = saved["emb"], saved["dsp"], saved["kept"]
    else:
        clap = h.pilot.LocalClap(args.model_dir, "small", args.device)
        emb, dsp, kept = listen(library, rows, clap, log)
        work.mkdir(parents=True, exist_ok=True)
        np.savez(store, emb=emb, dsp=dsp, kept=kept)

    group, keep = groups_of(emb, kept[:, 2], kept[:, 3])
    emb, dsp, group, family = emb[keep], dsp[keep], group[keep], kept[keep, 1]
    classes = sorted({str(f) for f in family})
    y = np.array([classes.index(f) for f in family])
    part = split(group, y, len(classes))
    proba = np.zeros((len(y), len(classes)))
    for fold in range(FOLDS):
        seen = part != fold
        proba[~seen] = probabilities(fit(emb[seen], dsp[seen], y[seen], len(classes), args.device), emb[~seen], dsp[~seen])
    exam = examine(proba, y, part, classes)

    pred, conf = proba.argmax(1), proba.max(1)
    limits = {name: 1.01 if exam["familles"][name]["abstention"] else round(threshold(conf[pred == c], (pred == y)[pred == c], TARGET), 4)
              for c, name in enumerate(classes)}
    head = fit(emb, dsp, y, len(classes), args.device)
    old = json.loads(Path(args.structure_head).read_text(encoding="utf-8"))
    raw = {"schemaVersion": 2, "zs_margin": old.get("zs_margin", 0.05),
           "family": {"classes": classes, "thresholds": limits, **{k: v.tolist() for k, v in head.items()}},
           "structure": old["structure"],
           "provenance": {"model": "small", "revision": h.model_spec.MODELS["small"][1], "model_sha256": h.model_spec.MODEL_INTEGRITY["small"][1],
                          "taxonomy": h.TAXONOMY_VERSION, "dsp_feature_keys": h.FEATURE_KEYS,
                          "truth": "mot du fabricant", "truth_sha256": truth_sha, "sounds": len(y),
                          "collections": len(set(group)), "near_duplicates_removed": int((~keep).sum()), "exam": exam}}
    raw["head_sha256"] = hashlib.sha256(json.dumps(raw, sort_keys=True).encode()).hexdigest()
    h.write_report_exclusive(out, json.dumps(raw))
    print(json.dumps(raw["provenance"], ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
