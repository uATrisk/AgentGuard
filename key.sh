#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
case "${1:-}" in nova|atlas|rhea) ;; *) echo 'Usage: ./key.sh nova|atlas|rhea'; exit 1;; esac
key=$(.venv/bin/python -c 'from runtime import keys; import sys; print(keys()[sys.argv[1]])' "$1")
if command -v pbcopy >/dev/null; then printf "%s" "$key" | pbcopy; echo "Copied $1 key. Paste in the local dashboard."; else printf "%s\n" "$key"; fi
