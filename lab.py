"""Disposable loopback gateway for synthetic regression and timing runs."""

import os
import socket
import subprocess
import sys
import tempfile
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

import httpx
import psycopg
from psycopg.conninfo import make_conninfo

import runtime


@contextmanager
def lab():
    schema = "lab_" + uuid.uuid4().hex
    with (
        tempfile.TemporaryDirectory() as tmp,
        psycopg.connect(runtime.DSN, autocommit=True) as db,
        socket.socket() as listener,
    ):
        listener.bind(("127.0.0.1", 0))
        base = f"http://127.0.0.1:{listener.getsockname()[1]}"
        env = dict(
            os.environ,
            AG_DATA=tmp,
            AG_DATABASE_URL=make_conninfo(
                runtime.DSN, options="-c search_path=" + schema
            ),
        )
        db.execute("CREATE SCHEMA " + schema)
        try:
            with patch.object(runtime, "KEYFILE", Path(tmp) / "keys.json"):
                runtime.setup()
                credentials = runtime.keys()
            fd = listener.fileno()
            proc = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "gateway:app",
                    "--fd",
                    str(fd),
                    "--no-access-log",
                    "--log-level",
                    "error",
                ],
                cwd=runtime.ROOT,
                pass_fds=(fd,),
                env=env,
            )
            try:
                with httpx.Client(base_url=base, trust_env=False, timeout=5) as client:
                    for _ in range(100):
                        if proc.poll() is not None:
                            raise RuntimeError("Lab gateway failed to start")
                        try:
                            if client.get("/api/health").is_success:
                                break
                        except httpx.ConnectError:
                            pass
                        time.sleep(0.1)
                    else:
                        raise RuntimeError("Lab gateway readiness timed out")
                    yield client, credentials
            finally:
                proc.terminate()
                proc.wait(timeout=10)
        finally:
            db.execute("DROP SCHEMA " + schema + " CASCADE")
