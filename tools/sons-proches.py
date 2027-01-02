#!/usr/bin/env python3
"""L'IA écoute les sons seuls et note, pour chacun, ceux qui lui ressemblent le plus.

Les sons ne sont jamais modifiés. Le résultat, `_MANIFEST/sons-proches.json`,
est lu par l'application (bouton « Sons proches »). L'écoute est gardée dans
`--cache` : relancer n'écoute que les sons nouveaux ou changés.

    python tools/sons-proches.py --lib <bibliothèque> --model-dir <CLAP2 small> --cache <dossier> --part 0/5
    python tools/sons-proches.py --lib <bibliothèque> --model-dir <CLAP2 small> --cache <dossier> --assemble
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import sys
from concurrent import futures
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import hybrid_tri as h

# `07_A_VERIFIER` reste dehors : on ne propose pas des sons douteux.
FOLDERS = ["01_DRUMS", "02_BASS_808", "03_MELODIC", "04_VOCALS", "05_FX_TEXTURES"]
NEIGHBOURS = 24
TWIN = 0.9995  # au-dessus : la copie du même son
EMPTY = 0xFFFFFFFF


def sounds(lib: Path) -> list[tuple[str, str]]:
    """Chemin et empreinte : un son déplacé ou renommé n'est pas réécouté."""
    found = []
    for folder in FOLDERS:
        for base, _, names in os.walk(lib / "01_ONE_SHOTS" / folder):
            for name in names:
                if name.lower().endswith(".wav"):
                    found.append((Path(base) / name).relative_to(lib).as_posix())
    found.sort()
    with futures.ThreadPoolExecutor(8) as pool:
        return list(zip(found, pool.map(lambda rel: hashlib.sha256((lib / rel).read_bytes()).hexdigest(), found)))


def heard(cache: Path) -> tuple[list[str], np.ndarray]:
    parts = [np.load(f, allow_pickle=False) for f in sorted(cache.glob("ecoute-*.npz"))]
    if not parts:
        return [], np.zeros((0, 512), np.float32)
    return [str(k) for p in parts for k in p["keys"]], np.concatenate([p["vectors"] for p in parts])


def listen(lib: Path, rows: list[tuple[str, str]], clap, save) -> None:
    import torch

    def prepare(row):
        rel, key = row
        try:
            status, content = clap.inspect(h.confined_read(lib, rel))
            if status != "ok":
                return None
            mono, rate, _ = content
            return key, clap.transform((torch.from_numpy(mono[None, :]), rate))
        except (OSError, ValueError, RuntimeError):
            return None

    with futures.ThreadPoolExecutor(6) as pool:
        for start in range(0, len(rows), 512):
            batch, kept, out = [], [], []

            def flush():
                if batch:
                    with torch.inference_mode():
                        stacked = {k: torch.stack([b[1][k] for b in batch]).to(clap.device) for k in batch[0][1]}
                        out.append(clap.model.encode_audio(stacked, normalize=True).cpu().numpy().astype(np.float32))
                    kept.extend(b[0] for b in batch)
                    batch.clear()

            for item in pool.map(prepare, rows[start:start + 512]):
                if item is None:
                    continue
                if batch and any(item[1][k].shape != batch[0][1][k].shape for k in item[1]):
                    flush()
                batch.append(item)
                if len(batch) == 64:
                    flush()
            flush()
            if out:
                save(start, kept, np.concatenate(out))
            print(f"{min(start + 512, len(rows))}/{len(rows)}", flush=True)


def neighbours(vectors: np.ndarray, device: str) -> np.ndarray:
    import torch
    unit = torch.nn.functional.normalize(torch.from_numpy(vectors).to(device), dim=1)
    rows = []
    for start in range(0, len(unit), 2048):
        score = unit[start:start + 2048] @ unit.T
        score[score > TWIN] = -1
        best = score.topk(min(NEIGHBOURS, len(unit)), dim=1)
        # Lui-même ou son double : case vide, que l'application saute.
        rows.append(np.where(best.values.cpu().numpy() < 0, EMPTY, best.indices.cpu().numpy()))
    return np.concatenate(rows).astype("<u4")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--lib", required=True)
    ap.add_argument("--model-dir", required=True)
    ap.add_argument("--cache", required=True)
    ap.add_argument("--part", help="0/5 : première part sur cinq, à lancer en parallèle")
    ap.add_argument("--assemble", action="store_true")
    ap.add_argument("--device", default="cuda:0")
    args = ap.parse_args()
    lib, cache = Path(args.lib).resolve(strict=True), Path(args.cache)
    cache.mkdir(parents=True, exist_ok=True)
    wanted = sounds(lib)
    known, vectors = heard(cache)
    if args.part:
        number, total = map(int, args.part.split("/"))
        done = set(known)
        missing = sorted({key: rel for rel, key in wanted if key not in done}.items())
        todo = [(rel, key) for key, rel in missing[number::total]]
        clap = h.pilot.LocalClap(args.model_dir, "small", args.device)
        tag = f"{os.getpid()}"

        def save(start, keys, out):
            target = cache / f"ecoute-{tag}-{start:06d}.npz"
            temporary = target.with_suffix(".tmp.npy")
            with open(temporary, "wb") as f:
                np.savez(f, keys=np.array(keys), vectors=out)
            temporary.replace(target)

        listen(lib, todo, clap, save)
        return 0
    if not args.assemble:
        ap.error("--part ou --assemble")
    row = {k: i for i, k in enumerate(known)}
    present = [(rel, key) for rel, key in wanted if key in row]
    if not present:
        raise SystemExit("Aucun son écouté : lancer d'abord --part 0/1.")
    near = neighbours(vectors[[row[key] for _, key in present]], args.device)
    data = {"version": 1, "voisins": near.shape[1], "sons": [rel for rel, _ in present],
            "proches": base64.b64encode(near.tobytes()).decode()}
    target = lib / "_MANIFEST" / "sons-proches.json"
    temporary = target.with_suffix(".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    temporary.replace(target)
    print(json.dumps({"sons": len(wanted), "ecoutes": len(present), "fichier": str(target)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
