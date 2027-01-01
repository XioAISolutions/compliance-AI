#!/usr/bin/env bash
# One-time setup on the RTX 4090 machine (Linux). Needs internet ONCE to
# download Node, Ollama and the model; after that the demo runs unplugged.
set -euo pipefail
MODEL="${MODEL:-qwen3.8:27b}"

command -v node >/dev/null || { echo "Install Node.js 22 or newer first: https://nodejs.org"; exit 1; }
node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 22 ? 0 : 1)' || { echo "Node 22 or newer is required"; exit 1; }
command -v ollama >/dev/null || { echo "Install Ollama first: https://ollama.com/download"; exit 1; }
nvidia-smi --query-gpu=name,memory.total --format=csv,noheader || echo "warning: nvidia-smi not found"

# Keep Ollama on this machine only, with room for the model on a 24 GB card.
export OLLAMA_HOST=127.0.0.1:11434
export OLLAMA_CONTEXT_LENGTH="${OLLAMA_CONTEXT_LENGTH:-16384}"
pgrep -x ollama >/dev/null || (ollama serve >/tmp/ollama.log 2>&1 &) ; sleep 2
ollama pull "$MODEL"

cd "$(dirname "$0")/.."
echo; echo "== Checking the demo with the built-in reader =="; node eval.mjs
echo; echo "== Checking the demo with $MODEL on this GPU =="; node eval.mjs --model "$MODEL" || echo "The model run missed something. Do not show the AI button until this passes."
echo; echo "Start the demo with:  MODEL=$MODEL node server.mjs   then open http://127.0.0.1:8790"
