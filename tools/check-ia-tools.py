#!/usr/bin/env python3
"""Contrôles des outils IA (N88 à N97) sur de petits sons fabriqués.
Seul le modèle est simulé ; fichiers, index, corpus et découpe sont les vrais.

    python tools/check-ia-tools.py
"""
import contextlib
import hashlib
import importlib.util
import io
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import time
import tracemalloc
import wave
from pathlib import Path
from types import SimpleNamespace

import numpy as np

TOOLS = Path(__file__).resolve().parent
sys.path.insert(0, str(TOOLS))
import clap2_search as cs
import hybrid_tri as h
import propose_api as api


def sha(data):
    return hashlib.sha256(data).hexdigest()


def wav(path, samples, extra=b""):
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setparams((1, 2, 44100, 0, "NONE", "not compressed"))
        w.writeframes(struct.pack("<%dh" % len(samples), *samples))
    data = bytearray(buf.getvalue() + extra)
    struct.pack_into("<I", data, 4, len(data) - 8)
    path.write_bytes(data)


def hit(amp):
    return [int(amp * math.exp(-i / 400) * math.sin(i / 9)) for i in range(4410)]


def link(src, dst):
    try:
        dst.symlink_to(src)
        return True
    except OSError:
        return False  # Windows sans droit de créer des liens


class FakeEngine:
    """Une empreinte par contenu ; la note « loop » vient du nom du test, pas du son."""
    loops = set()

    def __init__(self, model_dir, model, device, cache):
        self.model_name, self.cache, self.head = model, cache, None
        self.rev, self.model_sha = cs.model_spec.MODELS[model][1], cs.model_spec.MODEL_INTEGRITY[model][1]
        self.clap = SimpleNamespace(device="cpu")

    def set_head(self, head):
        self.head = head

    def analyze_bytes(self, data, margin):
        digest = sha(data)
        seed = np.random.default_rng(int(digest[:8], 16)).normal(size=8)
        self.cache.put(digest, {"emb": h.emb_to_b64(seed)})
        loop = digest in self.loops
        return {"sha256": digest, "status": "ok", "family": "kick", "structure": "loop" if loop else "one-shot", "features": {}}


h.HybridEngine = FakeEngine
cs.TextEncoder = lambda *a: SimpleNamespace(encode=lambda texts: np.ones((1, 8)), rev="", model_sha="")


def cli(module, *args):
    """Lance le vrai programme ; rend sa réponse, ou None s'il a refusé."""
    before, out = sys.argv, io.StringIO()
    try:
        sys.argv = ["outil", *map(str, args)]
        with contextlib.redirect_stdout(out):
            module.main()
        return json.loads(out.getvalue())
    except (SystemExit, ValueError, AssertionError, OSError):
        return None
    finally:
        sys.argv = before


def check(name, ok):
    print(("OK     " if ok else "ÉCHEC  ") + name)
    failures.extend([] if ok else [name])


failures = []
with tempfile.TemporaryDirectory(prefix="resonance-ia-") as tmp:
    t = Path(tmp).resolve()
    lib = t / "sons"
    wav(lib / "a.wav", hit(9000))
    wav(lib / "b.wav", hit(20000))
    wav(lib / "copie.wav", hit(9000), b"JUNK" + struct.pack("<II", 4, 7))
    wav(lib / "boucle.wav", (hit(15000) + [0] * 17640) * 4)
    FakeEngine.loops = {sha((lib / "boucle.wav").read_bytes())}
    originals = {p: p.read_bytes() for p in lib.iterdir()}
    base = ["--dir", lib, "--device", "cpu"]

    # N88, N89 : aucune écriture dans les sons, aucun lien suivi
    check("N88 cache dans les sons refusé", cli(h, *base, "--cache-dir", lib / "cache") is None and not (lib / "cache").exists())
    check("N88 rapport sur un son refusé", cli(h, *base, "--cache-dir", t / "c", "--out", lib / "a.wav") is None)
    outside = t / "dehors.wav"
    wav(outside, hit(500))
    if link(outside, lib / "lien.wav"):
        check("N89 lien ignoré", "lien.wav" not in list(h.iter_corpus_files(lib)))
        (lib / "lien.wav").unlink()

    # N92 : tête d'un autre modèle
    head = {"schemaVersion": 2, "provenance": {"model": "large"}, "family": {}, "structure": {}}
    head["head_sha256"] = sha(json.dumps(head, sort_keys=True).encode())
    (t / "tete.json").write_text(json.dumps(head))
    check("N92 tête étrangère refusée", cli(h, *base, "--cache-dir", t / "c", "--head", t / "tete.json") is None)
    rows = [{"id": p, "file": p + ".wav", "sha256": s * 64, "group": "g", "split": "calibration", "partition": p, "type": "kick"}
            for p, s in (("train", "1"), ("calibration", "2"))]
    try:
        h.pilot.validate({"schemaVersion": 1, "entries": rows})
        check("N92 groupe partagé refusé", False)
    except ValueError:
        check("N92 groupe partagé refusé", True)

    # N93, N96, N97 : proposition complète, puis son modifié après l'index
    index = t / "index.json"
    cs.build_index(lib, "small", "", t / "c", "cpu", index)
    args = [*base, "--cache-dir", t / "c", "--index", index, "--query", "kick"]
    ok = cli(api, *args, "--out", t / "p1.json")
    first = json.loads((t / "p1.json").read_text(encoding="utf-8"))
    check("N93 index à jour accepté", ok is not None and first["index"]["reindexed"] == 0)
    check("N94 copie exacte trouvée", first["dedup"]["exact_pcm_groups"] == 1)
    files = [p["file"] for p in first["kit"]["pads"] if p["status"] == "proposed"]
    check("N96 aucun doublon dans le kit", files.count("a.wav") + files.count("copie.wav") == 1 and len(set(files)) == len(files))
    check("N102 aucune boucle dans un kit de batterie", len(files) > 0 and "boucle.wav" not in files)
    cut = first["slices"][0]
    starts = [r["startFrame"] for r in cut.get("regions", [])]
    check("N97 bornes exactes de la boucle (%s)" % (cut.get("reason") or starts), len(starts) == 4 and all(abs(s - i * 22050) < 441 for i, s in enumerate(starts)))
    wav(lib / "b.wav", hit(3000))
    originals[lib / "b.wav"] = (lib / "b.wav").read_bytes()
    cli(api, *args, "--out", t / "p2.json")
    second = json.loads((t / "p2.json").read_text(encoding="utf-8"))
    row = next(i for i in second["items"] if i["file"] == "b.wav")
    expected = cs.cosine(np.random.default_rng(int(sha(originals[lib / "b.wav"])[:8], 16)).normal(size=8).astype(np.float32), np.ones(8))
    check("N93 son modifié ré-analysé", second["index"]["reindexed"] == 1 and abs(row["query_cosine"] - expected) < 1e-5)
    foreign = json.loads(index.read_text())
    foreign["model"] = "large"
    del foreign["index_sha256"]
    foreign["index_sha256"] = sha(json.dumps(foreign, sort_keys=True).encode())
    index.write_text(json.dumps(foreign))
    check("N93 index étranger refusé", cli(api, *args) is None)
    check("sons intacts", {p: p.read_bytes() for p in lib.iterdir()} == originals)

    # N90, N91 : corpus avec noms et contenus en double
    kicks = t / "biblio/01_ONE_SHOTS/01_DRUMS/01_KICKS"
    wav(kicks / "A/même.wav", hit(4000))
    wav(kicks / "B/même.wav", hit(16000))
    for i, name in enumerate(["alpha", "bravo", "charlie"]):
        wav(kicks / (name + ".wav"), hit(4000), b"JUNK" + struct.pack("<II", 4, i))
    link(outside, kicks / "lien.wav")
    before = {p: p.read_bytes() for p in kicks.rglob("*.wav")}

    def build(out):
        return subprocess.run([sys.executable, str(TOOLS / "build-qualification-corpus.py"), "--library", str(t / "biblio"),
                               "--out", str(out), "--per-family", "8"], capture_output=True).returncode
    inside = t / "biblio/corpus"
    check("N90 corpus dans les sons refusé", build(inside) != 0 and not inside.exists())
    dest = t / "corpus"
    check("N90 corpus construit", build(dest) == 0)
    labels = h.pilot.validate(json.loads((dest / "labels.json").read_bytes()))
    kept = [r for r in labels if r["type"] == "kick"]
    check("N90 empreintes exactes", all(sha((dest / r["file"]).read_bytes()) == r["sha256"] for r in labels))
    check("N91 un seul exemplaire par son, lien ignoré", len(kept) == 2)
    check("N90 dossier déjà rempli refusé", build(dest) != 0)
    check("N90 sources intactes", {p: p.read_bytes() for p in kicks.rglob("*.wav")} == before)


# N94 : une ligne sans empreinte ne décale pas les autres
def entry(name, vector, pcm):
    return {"file": name, "sha256": name, "pcm_sha256": pcm, "emb": vector and h.emb_to_b64(np.array(vector, np.float32))}


found = cs.dedup_report({"entries": [entry("vide", None, "a"), entry("x", [1, 0], "b"), entry("y", [1, 0], "c"), entry("z", [0, 1], "a")]}, 0.98)
check("N94 deux groupes distincts", found["clusters"] == 2 and [p[:2] for p in found["near_sample"]] == [("x", "y")])

# N95 : même réponse qu'un calcul direct, mémoire bornée, arrêt possible
rng = np.random.default_rng(1)
centres = rng.normal(size=(900, 32))
vectors = np.array([cs.normalize64(centres[i % 900] + rng.normal(size=32) * 0.05) for i in range(5000)], dtype=np.float32)
direct = np.triu(vectors @ vectors.T >= 0.98 - 1e-6, 1)
got = sum(len(a) for a, _, _ in cs.similar_rows(vectors, 0.98))
check("N95 mêmes voisins que le calcul complet (%d)" % got, got == int(direct.sum()) > 0)
del direct
big = np.tile(vectors, (4, 1))
tracemalloc.start()
began = time.perf_counter()
for _ in cs.similar_rows(big, 2.0):
    pass
seconds, peak = time.perf_counter() - began, tracemalloc.get_traced_memory()[1]
check("N95 mémoire bornée : %d Mo pour 20 000 sons, %.1f s" % (peak / 1e6, seconds), peak < 60e6)
check("N95 arrêt immédiat", not list(cs.similar_rows(big, 0.98, lambda: True)))
# Apprentissage : aucune fuite entre ce qui est appris et ce qui est examiné
spec = importlib.util.spec_from_file_location("train_tri", TOOLS / "train-tri.py")
train = importlib.util.module_from_spec(spec)
spec.loader.exec_module(train)
rng = np.random.default_rng(3)
emb = rng.normal(size=(60, 32)).astype(np.float32)
coll = np.array(["c%d" % (i // 3) for i in range(60)])
pcm = np.array(["p%d" % i for i in range(60)])
pcm[59] = pcm[0]  # même son dans deux collections
emb[30] = emb[3]  # quasi-doublon d'une autre collection
group, keep = train.groups_of(emb, coll, pcm)
check("Tri : collections au son commun réunies", group[59] == group[0] and group[57] == group[1])
check("Tri : quasi-doublon étranger retiré", not keep[30] and keep[3] and keep.sum() == 59)
part = train.split(group, np.arange(60) % 3, 3)
check("Tri : un groupe reste entier", all(len(set(part[group == g])) == 1 for g in set(group)) and len(set(part)) == train.FOLDS)
check("Tri : famille peu sûre, seuil impossible", train.threshold(np.linspace(0, 1, 50), np.arange(50) % 2 == 0, 0.9) > 1)
rows = train.choose([{"fichier": "%d.wav" % i, "type": "808", "collection": "X"} for i in range(500)])
check("Tri : une collection ne domine pas", len(rows) == train.PER_COLLECTION and rows[0][1] == "bass")
# Réseau v7 : même réponse relu sans torch, et refus d'un réseau d'un autre modèle
import reseau_tri
y = np.arange(60) % 3
dsp = rng.normal(size=(60, len(reseau_tri.h.FEATURE_KEYS))).astype(np.float32)
with tempfile.TemporaryDirectory() as tmp:
    made, other = reseau_tri.learn(emb, dsp, y, ["a", "b", "c"], "cpu"), Path(tmp) / "autre.npz"
    np.savez(Path(tmp) / "r.npz", **made)
    np.savez(other, **{**made, "provenance": np.array("{}")})
    proba = reseau_tri.probabilities(reseau_tri.load(Path(tmp) / "r.npz"), emb, dsp)
    check("Réseau : apprend et se relit", np.allclose(proba.sum(1), 1) and (proba.argmax(1) == y).mean() > 0.9)
    try:
        reseau_tri.load(other)
        check("Réseau : autre modèle refusé", False)
    except ValueError:
        check("Réseau : autre modèle refusé", True)
print("Tout est bon." if not failures else "%d contrôle(s) en échec." % len(failures))
sys.exit(bool(failures))
