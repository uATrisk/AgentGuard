#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
unset AG_DATABASE_URL AG_DATA
export NEXT_TELEMETRY_DISABLED=1

echo "==> Setup local prerequisites"
./demo.sh setup

echo "==> Ruff lint"
.venv/bin/ruff check *.py tests

echo "==> Pytest suite"
.venv/bin/pytest -q

echo "==> Static demo regression tests"
node --test space/simulation.test.cjs

echo "==> Web install, build, and strict typecheck"
(cd web && npm ci && npm run build && npm run typecheck)

echo "==> Next.js Space export and role workflows"
preview=$(mktemp -d)
trap 'rm -rf "$preview"' EXIT
.venv/bin/python build_glass.py "$preview/demo"
.venv/bin/python glass_check.py "$preview/demo/out"

echo "==> Playwright browser verification"
if [[ -n "${AG_BROWSER+x}" ]]; then
  .venv/bin/python browser_check.py
else
  AG_BROWSER=chrome .venv/bin/python browser_check.py
fi

echo "==> Isolated MCP stdio and scripted CLI verification"
.venv/bin/python - <<'PY'
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

import httpx
import psycopg
from psycopg.conninfo import make_conninfo

import runtime

with tempfile.TemporaryDirectory() as temp, psycopg.connect(runtime.DSN, autocommit=True) as db:
    runtime.KEYFILE = Path(temp) / "keys.json"
    runtime.setup()
    schema = "verify_" + uuid.uuid4().hex
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    base = runtime.loopback_base(f"http://127.0.0.1:{port}")
    child_env = {
        **os.environ,
        "AG_DATA": temp,
        "AG_URL": base,
        "AG_DATABASE_URL": make_conninfo(runtime.DSN, options="-c search_path=" + schema),
    }
    db.execute("CREATE SCHEMA " + schema)
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "gateway:app", "--host", "127.0.0.1", "--port", str(port), "--no-access-log"],
        env=child_env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    try:
        ready = False
        for _ in range(80):
            if proc.poll() is not None:
                raise RuntimeError(f"Temporary gateway exited early: {proc.stderr.read().decode()}")
            try:
                if httpx.get(base + "/api/health", trust_env=False, timeout=2).is_success:
                    ready = True
                    break
            except httpx.ConnectError:
                time.sleep(0.1)
        if not ready:
            raise RuntimeError("Temporary gateway failed to become healthy")

        mcp_out = subprocess.check_output(
            [sys.executable, "mcp_smoke.py"], env=child_env, text=True
        )
        print(mcp_out.strip())
        if "read_case allow" not in mcp_out or "request_escalation deny" not in mcp_out:
            raise RuntimeError(f"Unexpected MCP smoke output: {mcp_out!r}")

        cli_out = subprocess.check_output(
            [sys.executable, "agent.py", "--execute"], env=child_env, text=True
        )
        print(cli_out.strip())
        json_start = cli_out.find("{\n")
        payload = json.loads(cli_out[json_start:]) if json_start != -1 else {}
        if payload.get("outcome") != "allow":
            raise RuntimeError(f"Unexpected scripted CLI outcome: {cli_out!r}")
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)
        db.execute("DROP SCHEMA " + schema + " CASCADE")
PY

echo "==> Original regression evaluation (16 notes)"
.venv/bin/python evaluate.py

echo "==> Extended synthetic redaction evaluation (30 notes)"
.venv/bin/python -c 'import json, sys; sys.path.insert(0, "tests"); from test_redaction import score_extended; print(json.dumps(score_extended(), indent=2))'

echo "==> verify.sh completed successfully"
