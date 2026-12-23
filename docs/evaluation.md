# Evaluation Report

All measurements below were collected locally on the machine described below using synthetic fixtures only. No real personal data, remote models, or hosted APIs were used.

## Environment

- **OS / Architecture**: macOS (`Darwin`), `arm64`
- **Python**: `3.12.14` (via `uv 0.12.17` with frozen `uv.lock`)
- **Node.js / npm**: `v24.20.0` / `11.19.0`
- **PostgreSQL**: `16.15` (Homebrew, private local Unix socket cluster under `.local/pg`)
- **Browser check**: Chromium via Playwright (`AG_BROWSER=chrome`)
- **Optional infrastructure**: Docker daemon unavailable (Compose config validated statically only); Ollama unavailable on `127.0.0.1:11434` (no live model inference run).

## Commands

```bash
./verify.sh
.venv/bin/python evaluate.py
.venv/bin/python -c 'import json, sys; sys.path.insert(0, "tests"); from test_redaction import score_extended; print(json.dumps(score_extended(), indent=2))'
```

## Policy matrix (`evaluate.py`)

4 roles (`reader`, `operator`, `reviewer`, `unknown`) × 4 tools (`case.read`, `note.preview`, `case.escalate`, `other`) = **16** deterministic decision checks:

- **Correct**: `16 / 16`

## Original redaction regression set (`evaluate.py`, 16 notes, immutable)

`evaluate.py` and [baseline.json](baseline.json) are kept unchanged. One narrowly scoped rule was added to `policy.py` for parenthesized North American phone numbers (`\(\d{3}\)[ -]?\d{3}[ -]?\d{4}` with surrounding digit guards).

| Metric | Baseline (`baseline.json`) | Current (`evaluate.py`) |
|---|---:|---:|
| Notes | 16 | 16 |
| True positives (TP) | 8 | 9 |
| False positives (FP) | 1 | 1 |
| False negatives (FN) | 2 | 1 |
| Precision (`TP / (TP + FP)`) | 0.889 (8/9) | 0.900 (9/10) |
| Recall (`TP / (TP + FN)`) | 0.800 (8/10) | 0.900 (9/10) |
| Mismatched rows (1-based) | `9, 10, 13` | `10, 13` |

### Analysis of rows 9, 10, and 13

- **Row 9 (`"(202) 555-0111"`, expected `PHONE`)**: Previously missed (FN) because `PHONE` did not allow parentheses around the 3-digit area code. Fixed by the narrow parenthesized format rule. Verified with positive (`(202) 555-0111`, `(415)555-0199`, `(202) 555 0111`) and negative (`(20) 555-0111`, `(202) 555-011`, `(202) 555-01112`) tests in [test_redaction.py](../tests/test_redaction.py).
- **Row 10 (`"alex [at] example.test"`, expected `EMAIL`)**: Intentionally left as a **false negative (FN)**. Obfuscated written-out separators (`[at]`, `(at)`, `[dot]`) represent an open-ended evasion space; overfitting to one literal token would overstate recall on a 16-row set.
- **Row 13 (`"invoice 1234567890"`, expected `None`)**: Intentionally left as a **false positive (FP)**. A bare 10-digit string is format-ambiguous with a 10-digit phone number. Suppressing matches based on an adjacent word like `"invoice"` is fragile and could leak real phone numbers written near reference labels.

## Independent extended synthetic set (`tests/fixtures/redaction_extended.json`, 30 notes)

This separate fixed set covers plain and mixed formats, multiple occurrences, punctuation boundaries, parenthesized/tight/dashed/dotted phones, short negatives, empty input, case identifiers, and ambiguous numeric IDs.

| Class | TP | FP | FN |
|---|---:|---:|---:|
| `TOKEN` | 4 | 0 | 0 |
| `EMAIL` | 4 | 0 | 1 |
| `CARD` | 6 | 0 | 0 |
| `PHONE` | 6 | 2 | 1 |
| **Micro total** | **20** | **2** | **2** |

- **Micro precision**: `20 / 22 = 0.909`
- **Micro recall**: `20 / 22 = 0.909`
- **Expected substrings actually masked**: `24 / 26`

### Known failure categories (extended set)

| ID | Category | Expected | Predicted | Unmasked substring |
|---|---|---|---|---|
| `ext-04` | `email_obfuscated_at` | `EMAIL` | none | `jordan [at] example.test` |
| `ext-15` | `phone_dotted_format` | `PHONE` | none | `202.555.0133` |
| `ext-26` | `plain_text_numeric_id_ambiguous` | none | `PHONE` | — (over-redacted `9876543210`) |
| `ext-30` | `plain_text_long_order_number_ambiguous` | none | `PHONE` | — (over-redacted `440011223344`) |

Additional observed edge case: `TOKEN` allows `.` so JWT-like values match; consequently, a trailing sentence period immediately after a bearer token (e.g. `Bearer example_fake_token_99.`) is consumed into `[TOKEN]`.

### Sample limitations

- Both datasets are small (16 and 30 synthetic notes), authored locally, and cover English dispute-style snippets only.
- Do not interpret these scores as real-world PII detection accuracy or compliance coverage.

## Timing measurements (distinct scopes)

Do not compare these three timings directly as overhead ratios—each measures a different boundary:

| Measurement | Boundary | Samples | p50 | p95 (nearest-rank) | Min / Max | Failures |
|---|---|---:|---:|---:|---|---:|
| Pure `policy.decide()` (`evaluate.py`) | In-process Python function call only (no validation, DB, or HTTP) | 16,000 | `208 ns` | `250 ns` | — | 0 |
| Audit `events.elapsed_us` | Inside `POST /api/calls` handler up to `INSERT INTO events` (excludes commit & network) | 110 (10 warmup + 100 measured) | `1,844 µs` | `2,827 µs` | — | 0 |
| Local end-to-end HTTP read latency | Sequential `POST /api/calls` (`case.read`) over loopback with reused `httpx.Client` and isolated PostgreSQL schema, `time.perf_counter_ns()` | 100 (after 10 warmup) | `3.068 ms` | `4.36 ms` | `2.383 ms` / `4.687 ms` | 0 |

These numbers represent local loopback sequential read latency on this Mac only. They do **not** estimate concurrent throughput, write latency, multi-host network overhead, or production performance. No live LLM inference timing was collected.
