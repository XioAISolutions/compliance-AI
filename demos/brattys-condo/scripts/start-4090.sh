#!/usr/bin/env bash
# Start private Grace on this computer in one step (Linux). Run from anywhere:
#   bash demos/brattys-condo/scripts/start-4090.sh
# Needs Node 22+ and Ollama. Downloads the model the first time (about 17 GB).
set -euo pipefail
MODEL="${MODEL:-qwen3.8:27b}"
cd "$(dirname "$0")/.."
command -v node >/dev/null || { echo "Install Node.js 22 or newer: https://nodejs.org"; exit 1; }
command -v ollama >/dev/null || { echo "Install Ollama: https://ollama.com/download"; exit 1; }
[ -d node_modules ] || npm ci --omit=dev
export OLLAMA_HOST=127.0.0.1:11434 OLLAMA_CONTEXT_LENGTH="${OLLAMA_CONTEXT_LENGTH:-16384}"
curl -s -o /dev/null http://127.0.0.1:11434/api/tags || { (ollama serve >/tmp/ollama.log 2>&1 &); sleep 3; }
ollama list | grep -q "^${MODEL}" || ollama pull "$MODEL"
echo "== Checking the model reads the sample package correctly =="
node eval.mjs --model "$MODEL" || echo "WARNING: the model missed something. Grace still works; check the eval output before showing the AI reader."
echo "== Starting Grace at http://127.0.0.1:8790 (Ctrl+C to stop) =="
( sleep 2; xdg-open http://127.0.0.1:8790 >/dev/null 2>&1 || true ) &
MODEL="$MODEL" exec node server.mjs
