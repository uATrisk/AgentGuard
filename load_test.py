"""Bounded synthetic HTTP load against a fresh private loopback lab."""

import argparse
import json
import math
import os
import platform
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import httpx
import psycopg

import runtime
from lab import lab


def summarize(samples, elapsed):
    times = sorted(t for t, _ in samples)
    errors = Counter(e for _, e in samples if e)
    n = len(samples)
    return {
        "requests": n,
        "elapsed_seconds": round(elapsed, 5),
        "p50_ms": round(times[math.ceil(n * 0.5) - 1], 3),
        "p95_ms": round(times[math.ceil(n * 0.95) - 1], 3),
        "requests_per_second": round(n / elapsed, 2),
        "successful_per_second": round((n - errors.total()) / elapsed, 2),
        "errors": errors.total(),
        "error_types": dict(errors),
    }


def read(client, token):
    start = time.perf_counter_ns()
    error = None
    try:
        response = client.post(
            "/api/calls",
            headers={"Authorization": "Bearer " + token},
            json={"tool": "case.read", "case_id": "AG-205"},
        )
        if response.status_code != 200:
            error = f"HTTP {response.status_code}"
        elif response.json().get("outcome") != "allow":
            error = "unexpected outcome"
    except (httpx.HTTPError, ValueError) as exc:
        error = type(exc).__name__
    return (time.perf_counter_ns() - start) / 1e6, error


def run(count, workers):
    if not 1 <= workers <= 16 or not 1 <= count <= 1000:
        raise ValueError("Use 1–16 workers and 1–1000 requests")
    with psycopg.connect(runtime.DSN) as db:
        postgres = db.execute("SHOW server_version").fetchone()[0]
    with lab() as (client, keys), ThreadPoolExecutor(workers) as pool:
        start = time.perf_counter()
        samples = list(pool.map(lambda _: read(client, keys["atlas"]), range(count)))
        elapsed = time.perf_counter() - start
    return {
        "machine": {
            "os": platform.platform(),
            "arch": platform.machine(),
            "logical_cpus": os.cpu_count(),
            "python": platform.python_version(),
            "postgres": postgres,
        },
        "scenario": "loopback atlas case.read AG-205, one uvicorn process, after health check",
        "workers": workers,
        **summarize(samples, elapsed),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--requests", type=int, default=100)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    try:
        report = run(args.requests, args.workers)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(report, indent=2))
    raise SystemExit(int(report["errors"] > 0))
