#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
python_bin="${PYTHON_BIN:-python3}"
if [[ -x .venv/bin/python ]]; then
  python_bin=.venv/bin/python
elif ! "$python_bin" -c 'import uvicorn, fastapi; from pydantic import field_validator' 2>/dev/null; then
  python3 -m venv .venv
  .venv/bin/python -m pip install -r backend/requirements.txt
  python_bin=.venv/bin/python
fi
if [[ ! -x web/node_modules/.bin/next ]]; then (cd web && npm install); fi
"$python_bin" -m uvicorn backend.main:app --host 127.0.0.1 --port 8004 &
api=$!
trap 'kill "$api" 2>/dev/null || true' EXIT
for ((attempt=0; attempt<40; attempt++)); do
  kill -0 "$api" || exit 1
  if curl -fs http://127.0.0.1:8004/health >/dev/null; then break; fi
  sleep .25
done
cd web
SUPPORT_API_URL=http://127.0.0.1:8004 ./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3001
