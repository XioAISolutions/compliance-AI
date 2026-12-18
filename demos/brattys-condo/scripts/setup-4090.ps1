# One-time setup on the RTX 4090 machine (Windows PowerShell). Needs internet
# ONCE to download Node, Ollama and the model; after that it runs unplugged.
$ErrorActionPreference = "Stop"
$Model = if ($env:MODEL) { $env:MODEL } else { "qwen3.8:27b" }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Install Node.js 22 or newer first: https://nodejs.org" }
if ([int](node -p "process.versions.node.split('.')[0]") -lt 22) { throw "Node 22 or newer is required" }
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { throw "Install Ollama first: https://ollama.com/download" }
try { nvidia-smi --query-gpu=name,memory.total --format=csv,noheader } catch { Write-Warning "nvidia-smi not found" }

# Keep Ollama on this machine only, with room for the model on a 24 GB card.
[Environment]::SetEnvironmentVariable("OLLAMA_HOST", "127.0.0.1:11434", "User")
[Environment]::SetEnvironmentVariable("OLLAMA_CONTEXT_LENGTH", "16384", "User")
$env:OLLAMA_HOST = "127.0.0.1:11434"; $env:OLLAMA_CONTEXT_LENGTH = "16384"
Write-Host "If Ollama was already running, quit it from the system tray and start it again so these settings apply."
ollama pull $Model

Set-Location (Join-Path $PSScriptRoot "..")
Write-Host "`n== Checking the demo with the built-in reader =="; node eval.mjs
Write-Host "`n== Checking the demo with $Model on this GPU =="; node eval.mjs --model $Model
if ($LASTEXITCODE -ne 0) { Write-Warning "The model run missed something. Do not show the AI button until this passes." }
Write-Host "`nStart the demo with:  `$env:MODEL='$Model'; node server.mjs   then open http://127.0.0.1:8790"
