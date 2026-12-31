"""Dump the measurement fixtures used by tools/check-measure-port.ts.

Reads real OP-1 drum kits with the firmware workshop's own study tool
(Az-OP-1-firmware-, tools/op1drumstudy.py) and writes, for the first slices
of each kit, the raw mono audio (big-endian f32) plus the Python measurements,
into tools/.convention-check/. The TypeScript side then measures the same
audio and the two must agree — this is the port's proof, not part of any
build.

    python tools/dump-convention-fixtures.py <chemin/vers/kit.aif> [autre.aif ...]
    npx tsx tools/check-measure-port.ts

Lecture seule sur les kits ; écrit seulement dans tools/.convention-check/.
"""
from __future__ import annotations

import array
import json
import struct
import sys
from pathlib import Path

LABO_WEB = Path(r"C:\Users\azoth\PROJETS\OP1\labo-web")
sys.path.insert(0, str(LABO_WEB))

from tools import op1drumstudy as d  # noqa: E402  (l'atelier firmware est la référence)

OUT = Path(__file__).resolve().parent / ".convention-check"


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    OUT.mkdir(exist_ok=True)
    report = []
    for kit_index, kit_path in enumerate(argv):
        patch = d.read_patch(Path(kit_path))
        if patch is None:
            print(f"ignoré (pas un kit de batterie) : {kit_path}")
            continue
        slots = []
        for slice_index, slot in enumerate(patch.distinct()[:8]):
            feats = d.pad_features(patch, slot)
            width = max(1, patch.channels) * max(1, patch.bits // 8)
            data = patch.audio[slot.start * width:min(len(patch.audio), slot.end * width)]
            count = len(data) // 2
            mono = array.array("h", struct.unpack(f">{count}h", data[: count * 2]))
            if patch.channels > 1:
                mono = mono[:: patch.channels]
            raw = array.array("f", [v / 32768.0 for v in mono])
            if sys.byteorder == "little":
                raw.byteswap()  # le f32 écrit est gros-boutiste, comme le SSND
            (OUT / f"slice-{kit_index}-{slice_index}.f32").write_bytes(raw.tobytes())
            slots.append({"pad": slot.pad + 1, "python": feats, "samples": len(mono)})
        report.append({"file": Path(kit_path).name, "rate": patch.rate, "slots": slots})
        print(f"{Path(kit_path).name} : {len(slots)} tranches")
    (OUT / "python-measurements.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"dumpé dans {OUT} — lancer : npx tsx tools/check-measure-port.ts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
