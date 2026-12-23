"""Small transparent regression set. Do not infer real-world performance."""

import json
import platform
import time
from math import ceil

from policy import Call, decide, redact

NOTES = [
    ("hello@example.test", "EMAIL"),
    ("send to a.b+demo@test.invalid", "EMAIL"),
    ("4242 4242 4242 4242", "CARD"),
    ("4111-1111-1111-1111", "CARD"),
    ("Bearer syntheticToken000", "TOKEN"),
    ("bearer test.test123", "TOKEN"),
    ("+919123456780", "PHONE"),
    ("202 555 0111", "PHONE"),
    ("(202) 555-0111", "PHONE"),
    ("alex [at] example.test", "EMAIL"),
    ("AG-104", None),
    ("delivery pending", None),
    ("invoice 1234567890", None),
    ("check 2026-03-18", None),
    ("user@example", None),
    ("ref 223", None),
]


def evaluate():
    matrix = {
        "reader": ["allow", "deny", "deny", "deny"],
        "operator": ["allow", "allow", "review", "deny"],
        "reviewer": ["deny"] * 4,
        "unknown": ["deny"] * 4,
    }
    rows = [
        (
            role,
            Call(tool=t, case_id="AG-104", note="demo" if t == "note.preview" else ""),
            expected,
        )
        for role, labels in matrix.items()
        for t, expected in zip(
            ["case.read", "note.preview", "case.escalate", "other"], labels, strict=True
        )
    ]
    hits = sum(decide(r, c)[0] == label for r, c, label in rows)
    tp = fp = fn = 0
    misses = []
    for i, (note, label) in enumerate(NOTES, 1):
        _, tags = redact(note)
        truth = {label} if label else set()
        tp += len(truth.intersection(tags))
        fp += len(set(tags) - truth)
        fn += len(truth - set(tags))
        if truth != set(tags):
            misses.append(i)
    durations = []
    for _ in range(1000):
        for r, c, _ in rows:
            t = time.perf_counter_ns()
            decide(r, c)
            durations.append(time.perf_counter_ns() - t)
    durations.sort()
    return {
        "python": platform.python_version(),
        "platform": platform.system(),
        "machine": platform.machine(),
        "policy": {"correct": hits, "examples": len(rows)},
        "redaction_tag_set": {
            "notes": len(NOTES),
            "tp": tp,
            "fp": fp,
            "fn": fn,
            "precision": round(tp / (tp + fp), 3) if tp + fp else None,
            "recall": round(tp / (tp + fn), 3),
            "mismatched_rows_1_based": misses,
        },
        "pure_decide_only_ns": {
            "n": len(durations),
            "p50": durations[ceil(0.50 * len(durations)) - 1],
            "p95": durations[ceil(0.95 * len(durations)) - 1],
        },
    }


if __name__ == "__main__":
    print(json.dumps(evaluate(), indent=2))
