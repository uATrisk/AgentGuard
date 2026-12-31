#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
python_cmd=(.venv/bin/python)
if [[ "${1:-}" == --docker ]]; then
  shift
  python_cmd=(./containers.sh exec -T gateway python)
fi
case "${1:-}" in nova|atlas|rhea) ;; *) echo 'Usage: ./key.sh [--docker] nova|atlas|rhea'; exit 1;; esac
key=$("${python_cmd[@]}" -c 'from runtime import keys; import sys; print(keys()[sys.argv[1]])' "$1")
if command -v pbcopy >/dev/null; then printf "%s" "$key" | pbcopy; echo "Copied $1 key. Paste in the local dashboard."; else printf "%s\n" "$key"; fi
