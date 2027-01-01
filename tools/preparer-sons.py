#!/usr/bin/env python3
"""Prépare des sons reçus pour le tri : tout devient un WAV que Resonance sait lire.

Les WAV ordinaires sont copiés tels quels. AIFF, MP3, FLAC, OGG et vieux WAV
compressés sont convertis en WAV 24 bits, sans changer la fréquence. Les
originaux ne sont jamais modifiés ; un fichier déjà présent n'est jamais remplacé.

    python tools/preparer-sons.py --from <dossier reçu> --to <bibliothèque d'essai/00_RECEPTION>
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as futures
import shutil
from pathlib import Path

import soundfile as sf

CONVERT = {".aif", ".aiff", ".aifc", ".mp3", ".flac", ".ogg"}
MAX_SECONDS = 600


def prepare(job: tuple[Path, Path]) -> str:
    source, target = job
    try:
        info = sf.info(str(source))
        if not info.frames:
            return "vide"
        if info.duration > MAX_SECONDS:
            return "trop long"
        plain = info.format in ("WAV", "WAVEX") and info.subtype in ("PCM_U8", "PCM_16", "PCM_24", "FLOAT")
        # Même nom avec deux extensions : chacun garde sa place.
        target = target if source.suffix.lower() == ".wav" else target.with_name(f"{target.stem}{'_' + source.suffix[1:] if target.exists() else ''}.wav")
        if target.exists():
            return "déjà là"
        target.parent.mkdir(parents=True, exist_ok=True)
        if plain:
            shutil.copy2(source, target)
            return "copié"
        data, rate = sf.read(str(source), always_2d=True)
        sf.write(str(target), data, rate, subtype="PCM_24")
        return "converti"
    except (OSError, RuntimeError) as error:
        return f"illisible ({type(error).__name__})"


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="source", required=True)
    ap.add_argument("--to", required=True)
    args = ap.parse_args()
    source, target = Path(args.source).resolve(strict=True), Path(args.to).resolve()
    if target == source or source in target.parents or target in source.parents:
        raise SystemExit("Les deux dossiers doivent être séparés.")
    files = sorted(p for p in source.rglob("*") if p.is_file() and not p.is_symlink() and p.suffix.lower() in CONVERT | {".wav"})
    with futures.ThreadPoolExecutor(8) as pool:
        counts = collections.Counter(pool.map(prepare, [(p, target / p.relative_to(source)) for p in files]))
    for what, n in counts.most_common():
        print(f"{n:6}  {what}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
