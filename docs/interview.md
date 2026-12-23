# Architecture Notes & Walkthrough

Concise explanations tied directly to the AgentGuard codebase.

## Core concepts

- **Authentication vs. authorization**: `identity()` in `gateway.py` authenticates a bearer token against `app.state.keys` using `secrets.compare_digest` and returns an actor name (`atlas`, `nova`, or `rhea`). Authorization happens separately in `policy.decide(PRINCIPALS[actor], call)` and inside `resolve()`, which requires `PRINCIPALS[actor] == "reviewer"` and `r["actor"] != actor`.
- **Least privilege**: `ROLES` in `policy.py` is an explicit allowlist per role with default-deny fallback. `atlas` can only call `case.read`; `nova` can read, preview masked notes, and request escalation (not execute it); `rhea` can resolve pending reviews but cannot invoke any tool. `bridge.py` exposes only `read_case`, `preview_note`, and `request_escalation`—never an approval tool.
- **Transaction rollback**: In `resolve()`, updating `reviews`, inserting into `escalations`, and inserting the audit row into `events` share one `with db() as c:` transaction. `test_rollback` adds a `CHECK (outcome <> 'approved')` constraint on `events` and verifies that approval returns HTTP `503` while leaving `pending` intact and `escalated` empty.
- **Concurrency control**: `execute()` serializes escalation checks per case with `SELECT pg_advisory_xact_lock(%s)` plus the `one_pending` partial unique index in `schema.sql`. `resolve()` locks the review row with `FOR UPDATE` before checking status. `test_concurrent_approve` confirms two parallel submissions return one `review` and one `deny`, and two parallel approvals return one `200` and one `409`.
- **Separation of duties**: The requester (`nova`) receives HTTP `403` when attempting to approve its own review. Even if a review record were hypothetically owned by a reviewer, `if r["actor"] == actor: raise HTTPException(403, ...)` blocks self-approval.
- **Policy changes**: Each review row captures `policy.VERSION`. At approval time, `resolve()` rechecks both `r["version"] == VERSION` and `decide(PRINCIPALS.get(r["actor"]), call)[0] == "review"`, rejecting stale requests with reason `policy_changed` instead of creating an escalation (`test_no_effect[policy_changed]`).
- **Data minimization**: `Call` forbids extra fields and caps `note` at 500 characters. `event()` never records raw notes, auth headers, response bodies, or unrecognized tool strings (logged as `"unknown"`). Validation failures return a generic `"Invalid input"` body to avoid echoing submitted values.
- **ML / LLM limitations**: `agent.py` treats optional local Ollama output as untrusted data validated against a strict `Proposal` schema (`case.read` or `case.escalate`, three case IDs only). Schema validation constrains *shape*, not *intent*—a prompt-injected model could still propose reading or escalating a valid case, which is why human review and role policies remain authoritative.
- **Local prototype vs. production**: This lab proves control mechanics with local PostgreSQL trust auth on a Unix socket, static bearer keys on disk, single-process Uvicorn, heuristic regex masking, and a mutable audit table. Production would require managed IAM/OIDC with short-lived tokens, KMS/HSM-backed secrets, network isolation, tamper-evident/append-only audit shipping, connection pooling, rate limits, TLS, and operational monitoring.

## Three follow-up questions to be ready to answer

1. If you moved `events` insertion outside the `resolve()` transaction to improve write latency (for example, async fire-and-forget), what failure mode would that introduce and how would you detect or mitigate it?
2. Why does the `one_pending` partial unique index alone not prevent submitting a second escalation request after a case has already been escalated, and what role does `pg_advisory_xact_lock` play there?
3. How would you redesign the `note.preview` redaction step if the requirement shifted from "synthetic demo masking" to "high-assurance PII prevention," including how you would measure recall without overfitting a small fixture set?
