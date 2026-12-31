#!/usr/bin/env bash
set -euo pipefail
umask 077
export AG_DATA=$(mktemp -d)
unset AG_DATABASE_URL
initdb -D "$AG_DATA/pg" -A trust --encoding=UTF8 --locale=C >/dev/null
pg_ctl -D "$AG_DATA/pg" -o "-c listen_addresses='' -k '$AG_DATA'" -l "$AG_DATA/pg.log" -w start
trap 'pg_ctl -D "$AG_DATA/pg" -m fast -w stop' EXIT
uvicorn public_demo:app --host 0.0.0.0 --port 7860 --workers 1 --no-access-log --limit-concurrency 48
