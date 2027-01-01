#!/usr/bin/env python3
"""Independent v2 boundary regressions. Temporary impulse fixtures only.
The hybrid inference engine is replaced only for the CLI tests; corpus builder
and its validation, publication and file operations are real.
"""
import contextlib
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import wave

TOOLS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("hybrid_tri", TOOLS / "hybrid_tri.py")
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def wav(path, amp=4000):
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
        x = [0] * 4410
        x[100:102] = [amp, -amp]
        w.writeframes(struct.pack("<" + "h"*len(x), *x))

class FakeEngine:
    heads_loaded = []
    def __init__(self, model_dir, model, device, cache):
        self.rev = "current-revision"
        self.model_sha = "c"*64
        self.clap = SimpleNamespace(device="cpu")
        self.head = None
    def analyze_bytes(self, data, margin):
        return {"sha256": sha(data), "family": "abstain", "structure": "abstain", "status": "ok"}
    def set_head(self, head):
        self.head = head
        self.heads_loaded.append(head["head_sha256"])

h.HybridEngine = FakeEngine

def run(lib, cache, out, *args):
    original = sys.argv
    try:
        sys.argv = ["hybrid_tri.py", "--dir", str(lib), "--cache-dir", str(cache),
                    "--out", str(out), "--device", "cpu", *args]
        with contextlib.redirect_stdout(io.StringIO()):
            h.main()
        return True
    except (ValueError, AssertionError, OSError, SystemExit):
        return False
    finally:
        sys.argv = original

def build(lib, dest):
    return subprocess.run([sys.executable, str(TOOLS / "build-qualification-corpus.py"),
                           "--library", str(lib), "--out", str(dest), "--per-family", "8"],
                          capture_output=True, text=True)

with tempfile.TemporaryDirectory(prefix="resonance-v2-audit-") as tmp:
    t = Path(tmp)
    lib = t / "lib"; lib.mkdir()
    source = lib / "fixture.wav"; wav(source)
    before = sha(source.read_bytes())
    # Library write despite advertised read-only mode.
    ok = run(lib, lib / "cache", t / "report.json")
    inside_cache = (lib / "cache" / "embeddings-small.json").exists()
    # Validly checksummed, but incompatible provenance. Fake engine records
    # actual CLI handoff, not a claim about a numerical model prediction.
    head = {"schemaVersion": 2, "provenance": {"model": "large",
            "revision": "wrong-revision", "model_sha256": "d"*64, "taxonomy": "other"},
            "family": {"W": [[0.0]], "b": [0.0]}, "structure": {"W": [[0.0]], "b": [0.0]}}
    head["head_sha256"] = sha(json.dumps(head, sort_keys=True).encode())
    hp = t / "wrong-head.json"; hp.write_text(json.dumps(head))
    accepted_head = run(lib, t / "cache", t / "head-report.json", "--head", str(hp))
    wrong_head_handoff = accepted_head and head["head_sha256"] in FakeEngine.heads_loaded
    # Same source group in train/calibration: legacy validator only sees split.
    rows = [{"id": f"Q{i}", "file": f"{i}.wav", "sha256": str(i+1)*64, "group":"same-group",
             "split":"calibration", "partition":p, "type":"kick"}
            for i,p in enumerate(("train","calibration"))]
    try:
        h.pilot.validate({"schemaVersion":1,"entries":rows})
        group_cross_partition_accepted = True
    except ValueError:
        group_cross_partition_accepted = False
    # Corpus may read a linked WAV outside the authorized source tree.
    outside = t / "outside.wav"; wav(outside, 16000)
    base = lib / "01_ONE_SHOTS/01_DRUMS/01_KICKS"; base.mkdir(parents=True)
    (base / "alias.wav").symlink_to(outside)
    dest = t / "corpus"; dest.mkdir()
    # Existing manifest symlink points at a synthetic source waveform.
    (dest / "labels.json").symlink_to(source)
    result = build(lib, dest)
    after = sha(source.read_bytes())
    copied_external = any(sha(p.read_bytes()) == sha(outside.read_bytes())
                          for p in dest.rglob("*.wav"))
    print(json.dumps({"candidate": "4abc94958cd4d30eb329505141cbc1176f11a1f5",
          "cache_cli_succeeded":ok,"cache_created_inside_library":inside_cache,
          "incompatible_head_loaded":wrong_head_handoff,
          "legacy_validator_accepts_train_calibration_group_leak":group_cross_partition_accepted,
          "corpus_builder_exit":result.returncode,"external_link_pcm_copied":copied_external,
          "source_changed_via_manifest_link":before != after,
          "original_hash_before":before,"original_hash_after":after}, indent=2))
