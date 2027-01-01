"""Pinned official CLAP2 weights-only model acquisition and verification."""
import hashlib
from pathlib import Path
import re

def require(condition, message):
    if not condition: raise ValueError(message)

def sha256(data: bytes):
    return hashlib.sha256(data).hexdigest()

MODELS = {
    "small": ("laion/clap2-small-audioxl-s1B", "c36ea6e8f98edc0e2ae847c6cf534f72655337d0"),
    "medium": ("laion/clap2-medium-audioxl-s1B", "e4cfb5be492691f1da7104b0d02b9de1596782db"),
    "large": ("laion/clap2-large-audioxl-s1B", "38a427312cb449e7e07ded2f79c3ccbec3d5c727"),
}
# Verified public Hub model metadata (01/01/2027) and local Small download.
# Weight SHA is the LFS content hash, config hash is the Git blob object ID.
MODEL_INTEGRITY = {
    "small": (415615468, "5cf19eefa2d65686851b5f0ae81d22b5918ff6eb9479fa35f762669cca1eab5c", "af578b9bd4d5e42e7e80d46a373339bd8df4b2e4"),
    "medium": (611094332, "126db589ed577759336e83de7517d369102da85a4d15a74d1040989a46f52225", "591deaf89dd73b74b9493fae59b3505844ddeeef"),
    "large": (1360323428, "a4d87ec550268146248d37ffdfc13ecf069afab4e16da7f652a7873f62aed09e", "b1f16c16ebc8c4281f90e5eccad70fd4cc32ff51"),
}
TOKENIZER_SHA = {
    "open_clip_tiktoken/r50k_base.json": "0172ba9f641bb36aa5741bc3263a03f157e8d4bf84daf216b7491074edf5026f",
    "open_clip_tiktoken/r50k_base.tiktoken": "306cd27f03c1a714eca7108e03d66b7dc042abe8c258b44c199a7ed9838dd930",
}
def git_blob_id(data: bytes):
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()

def verify_model(root: Path, model: str):
    revision=MODELS[model][1]
    declared=root.name if re.fullmatch(r"[a-f0-9]{40}",root.name) else (root/"REVISION").read_text().strip()
    require(declared==revision, "model revision mismatch")
    weights=root/"open_clip_model.safetensors"
    config=root/"open_clip_config.json"
    n, expected, config_blob=MODEL_INTEGRITY[model]
    require(weights.stat().st_size==n, "weights size mismatch")
    with weights.open("rb") as f: digest=hashlib.file_digest(f,"sha256").hexdigest()
    require(digest==expected, "weights SHA mismatch")
    config_data=config.read_bytes()
    require(git_blob_id(config_data)==config_blob, "model config revision mismatch")
    for path, digest in TOKENIZER_SHA.items():
        require(sha256((root/path).read_bytes())==digest, "tokenizer SHA mismatch")
    return {"repository":MODELS[model][0],"revision":revision,"weights_sha256":expected,"config_sha256":sha256(config_data)}
