#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
export NEXT_TELEMETRY_DISABLED=1
uv sync --frozen
source .venv/bin/activate
python runtime.py
if [[ -z "${AG_DATABASE_URL:-}" ]]; then
  data="${AG_DATA:-$PWD/.local}"
  if [[ ! -f "$data/pg/PG_VERSION" ]]; then
    initdb -D "$data/pg" -A trust --encoding=UTF8 --locale=C >/dev/null
  fi
  if ! pg_ctl -D "$data/pg" status >/dev/null; then
    pg_ctl -D "$data/pg" -o "-c listen_addresses='' -k '$data'" -l "$data/pg.log" -w start
  fi
fi
if [[ "${1:-}" = setup ]]; then exit 0; fi
if [[ ! -f web/out/index.html || "${1:-}" = build ]]; then
  (cd web; npm ci; npm run build)
fi
echo 'Open http://127.0.0.1:8765 • use ./key.sh nova to copy your local operator key'
exec python -m uvicorn gateway:app --host 127.0.0.1 --port 8765 --no-access-log
