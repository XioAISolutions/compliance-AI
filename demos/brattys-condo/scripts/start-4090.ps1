# Start private Grace on this computer in one step (Windows PowerShell). Run:
#   powershell -ExecutionPolicy Bypass -File demos\brattys-condo\scripts\start-4090.ps1
# Needs Node 22+ and Ollama. Downloads the model the first time (about 17 GB).
$ErrorActionPreference = "Stop"
$Model = if ($env:MODEL) { $env:MODEL } else { "qwen3.8:27b" }
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Write-Host "Install Node.js 22 or newer: https://nodejs.org"; exit 1 }
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) { Write-Host "Install Ollama: https://ollama.com/download"; exit 1 }
if (-not (Test-Path node_modules)) { npm ci --omit=dev }
$env:OLLAMA_HOST = "127.0.0.1:11434"
if (-not $env:OLLAMA_CONTEXT_LENGTH) { $env:OLLAMA_CONTEXT_LENGTH = "16384" }
try { Invoke-WebRequest -UseBasicParsing http://127.0.0.1:11434/api/tags | Out-Null } catch { Start-Process ollama -ArgumentList "serve" -WindowStyle Hidden; Start-Sleep 3 }
if (-not ((ollama list) -match "^$([regex]::Escape($Model))")) { ollama pull $Model }
Write-Host "== Checking the model reads the sample package correctly =="
node eval.mjs --model $Model
if ($LASTEXITCODE -ne 0) { Write-Host "WARNING: the model missed something. Grace still works; check the eval output before showing the AI reader." }
Write-Host "== Starting Grace at http://127.0.0.1:8790 (Ctrl+C to stop) =="
Start-Process "http://127.0.0.1:8790"
$env:MODEL = $Model
node server.mjs
