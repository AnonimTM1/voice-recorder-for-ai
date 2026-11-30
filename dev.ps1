# Ses Ýazgy — backend (FastAPI :8000) + frontend (Vite :5173) bilelikde başlat.
# Ulanyş: .\dev.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Node: ulgamda bar bolsa şony, ýogsa .tools/ içindäki portable nusgany ulan
$nodeDir = Get-ChildItem -Path (Join-Path $root ".tools") -Directory -Filter "node-*" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  if ($nodeDir) { $env:PATH = "$($nodeDir.FullName);$env:PATH" } else { throw "Node.js tapylmady. nodejs.org-dan guruň ýa-da .tools/ içine açyň." }
}

$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
  Write-Host "Python venv döredilýär..." -ForegroundColor Yellow
  python -m venv (Join-Path $root "backend\.venv")
  & $py -m pip install -r (Join-Path $root "backend\requirements.txt")
}
if (-not (Test-Path (Join-Path $root "frontend\node_modules"))) {
  Push-Location (Join-Path $root "frontend"); npm install; Pop-Location
}

$backend = Start-Process -PassThru -NoNewWindow -WorkingDirectory (Join-Path $root "backend") $py -ArgumentList "-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8000","--reload"
Write-Host "Backend:  http://127.0.0.1:8000  (API dokumentasiýasy: /docs)" -ForegroundColor Green
Write-Host "Frontend: http://localhost:5173" -ForegroundColor Green
try {
  Push-Location (Join-Path $root "frontend")
  npm run dev
} finally {
  Pop-Location
  if ($backend -and -not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
}
