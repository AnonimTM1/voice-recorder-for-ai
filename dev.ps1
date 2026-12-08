# Ses Ýazgy — backend (FastAPI :8000) + frontend (Vite :5173) bilelikde başlat.
# Ulanyş: .\dev.ps1          (diňe şu kompýuter: http://localhost:5173)
#         .\dev.ps1 -Lan     (ýerli tor: telefon/başga kompýuter http://<IP>:5173 bilen görüp biler)
# Bellik: -Lan diňe görmek üçin; mikrofon HTTP üstünde diňe localhost-da işleýär. Programmada giriş (parol) ýok,
#         diňe ynamdar öý/ofis toruňda ulanyň. Backend (8000) hemişe diňe 127.0.0.1-de galýar (Vite proxy arkaly elýeterli).
param([switch]$Lan)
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
if ($Lan) {
  $env:SES_LAN = "1"
  $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|VirtualBox|VMware|Loopback' }
  foreach ($ip in $ips) { Write-Host "Ýerli tor: http://$($ip.IPAddress):5173" -ForegroundColor Cyan }
  $cat = (Get-NetConnectionProfile -ErrorAction SilentlyContinue | ForEach-Object { "$($_.InterfaceAlias)=$($_.NetworkCategory)" }) -join ", "
  Write-Host "Tor profili: $cat" -ForegroundColor Cyan
  Write-Host "Başga enjamdan açylmasa, Windows Firewall 5173 portuny saklaýandyr (administrator PowerShell):" -ForegroundColor Yellow
  Write-Host '  1) Öý/ofis toruňyz «Public» bolsa «Private» edip belläň (maslahat berilýär):' -ForegroundColor Yellow
  Write-Host '     Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private   (Wi-Fi bolsa "Wi-Fi")' -ForegroundColor Yellow
  Write-Host '  2) Soňra diňe Private torlar üçin portu açyň:' -ForegroundColor Yellow
  Write-Host '     New-NetFirewallRule -DisplayName "Ses Yazgy 5173" -Direction Inbound -Protocol TCP -LocalPort 5173 -Action Allow -Profile Private' -ForegroundColor Yellow
}
try {
  Push-Location (Join-Path $root "frontend")
  npm run dev
} finally {
  Pop-Location
  if ($backend -and -not $backend.HasExited) { Stop-Process -Id $backend.Id -Force }
}
