#!/usr/bin/env bash
# Ses Ýazgy — backend (:8000) + frontend (:5173) bilelikde başlat. Ulanyş: ./dev.sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
if ! command -v node >/dev/null 2>&1; then
  NODE_DIR="$(ls -d "$ROOT"/.tools/node-* 2>/dev/null | head -n1)"
  [ -n "$NODE_DIR" ] && export PATH="$NODE_DIR:$NODE_DIR/bin:$PATH" || { echo "Node.js tapylmady"; exit 1; }
fi
if [ -x "$ROOT/backend/.venv/Scripts/python.exe" ]; then PY="$ROOT/backend/.venv/Scripts/python.exe"; else PY="$ROOT/backend/.venv/bin/python"; fi
if [ ! -x "$PY" ]; then
  python3 -m venv "$ROOT/backend/.venv" 2>/dev/null || python -m venv "$ROOT/backend/.venv"
  if [ -x "$ROOT/backend/.venv/Scripts/python.exe" ]; then PY="$ROOT/backend/.venv/Scripts/python.exe"; else PY="$ROOT/backend/.venv/bin/python"; fi
  "$PY" -m pip install -r "$ROOT/backend/requirements.txt"
fi
[ -d "$ROOT/frontend/node_modules" ] || (cd "$ROOT/frontend" && npm install)
(cd "$ROOT/backend" && "$PY" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload) &
BACK=$!
trap 'kill $BACK 2>/dev/null' EXIT INT TERM
echo "Backend:  http://127.0.0.1:8000   Frontend: http://localhost:5173"
# ./dev.sh --lan : ýerli torda (telefon/başga kompýuter) diňe görmek üçin; backend 127.0.0.1-de galýar
if [ "$1" = "--lan" ]; then
  export SES_LAN=1
  for ip in $(hostname -I 2>/dev/null); do echo "Ýerli tor: http://$ip:5173"; done
fi
cd "$ROOT/frontend" && npm run dev
