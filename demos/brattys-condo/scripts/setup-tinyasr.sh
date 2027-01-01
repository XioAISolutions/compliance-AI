#!/bin/sh
# Build only TinyASR's native CPU library and install its English model.
set -eu
umask 077

if [ "$#" -ne 1 ]; then
    printf 'Usage: sh %s INSTALL_DIRECTORY\n' "$0" >&2
    exit 2
fi

scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
install_dir=$1
mkdir -p "$install_dir"
install_dir=$(CDPATH='' cd -- "$install_dir" && pwd)
if [ -e "$install_dir/tinyasr-transcribe" ]; then
    printf 'TinyASR is already installed at %s\n' "$install_dir" >&2
    exit 1
fi

build_dir=$(mktemp -d "$install_dir/.build.XXXXXX")
trap 'rm -rf "$build_dir"' EXIT
cd "$build_dir"

source_revision=82df8aaa266baacd80f54f80459028dd24e55b31
model_revision=688bb321efd4609a4ff1378647faba0a6ce4e48e
vad_license_revision=446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4
python3 - "$source_revision" <<'PY'
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import sys
from urllib.request import urlopen

revision = sys.argv[1]
repo = "dkaraush/tinyasr"
with urlopen(f"https://api.github.com/repos/{repo}/git/trees/{revision}?recursive=1", timeout=20) as response:
    tree = json.load(response)["tree"]
files = [entry["path"] for entry in tree if entry["type"] == "blob" and (
    entry["path"] in ("Cargo.toml", "LICENSE", "README.md") or entry["path"].startswith(("src/", "include/"))
)]

def download(name):
    path = Path(name)
    path.parent.mkdir(parents=True, exist_ok=True)
    with urlopen(f"https://raw.githubusercontent.com/{repo}/{revision}/{name}", timeout=20) as response:
        path.write_bytes(response.read())

with ThreadPoolExecutor(max_workers=4) as pool:
    list(pool.map(download, files))
PY

model_url="https://huggingface.co/TelegramMessenger/TinyASR/resolve/$model_revision"
curl -fsSL --retry 1 --max-time 90 "$model_url/models/en-ru-uk.tzf.gz" -o en-ru-uk.tzf.gz
curl -fsSL --retry 1 --max-time 50 "$model_url/models/silero_vad.onnx.gz" -o silero_vad.onnx.gz
curl -fsSL --retry 1 --max-time 25 "$model_url/LICENSE" -o LICENSE-models
curl -fsSL --retry 1 --max-time 25 "https://raw.githubusercontent.com/snakers4/silero-vad/$vad_license_revision/LICENSE" -o LICENSE-silero-vad
python3 - <<'PY'
from hashlib import sha256
from pathlib import Path

expected = {
    "en-ru-uk.tzf.gz": "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
    "silero_vad.onnx.gz": "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
}
for name, digest in expected.items():
    with Path(name).open("rb") as model:
        actual = sha256()
        for chunk in iter(lambda: model.read(1024 * 1024), b""):
            actual.update(chunk)
    if actual.hexdigest() != digest:
        raise SystemExit(f"Checksum mismatch: {name}")
PY
gzip -d en-ru-uk.tzf.gz silero_vad.onnx.gz

nice -n 15 cargo build --offline --release --features c-api -j 2
nice -n 15 "${CC:-cc}" -O2 -I include "$scripts_dir/tinyasr-decode.c" target/release/libtinyasr.a \
    -lpthread -ldl -lm -o tinyasr-decode

install -m 600 en-ru-uk.tzf silero_vad.onnx LICENSE-models LICENSE-silero-vad "$install_dir/"
install -m 600 LICENSE "$install_dir/LICENSE-tinyasr"
install -m 700 tinyasr-decode "$install_dir/tinyasr-decode"
cat > "$install_dir/THIRD-PARTY" <<EOF
TinyASR source (Apache-2.0): https://github.com/dkaraush/tinyasr/tree/$source_revision
TinyASR quantized English model (Apache-2.0): $model_url/models/en-ru-uk.tzf.gz
Silero VAD runtime model (MIT): $model_url/models/silero_vad.onnx.gz
Silero VAD license: https://github.com/snakers4/silero-vad/blob/$vad_license_revision/LICENSE
TinyASR training data attribution: https://huggingface.co/datasets/espnet/yodas3
EOF
install -m 700 "$scripts_dir/tinyasr-transcribe.py" "$install_dir/tinyasr-transcribe"
printf 'TinyASR installed at %s/tinyasr-transcribe\n' "$install_dir"
