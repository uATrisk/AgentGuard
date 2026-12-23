#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p .local
if [[ ! -s .local/db.password ]]; then openssl rand -hex 32 > .local/db.password; fi
export AG_DB_PASSWORD=$(cat .local/db.password)
exec docker compose "$@"
