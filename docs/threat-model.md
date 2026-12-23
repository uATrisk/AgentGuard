# Threat Model

AgentGuard is a local security gateway demonstrating server-side authorization, separate human approval, deterministic policy evaluation, and transactional audit logging for synthetic dispute tools.

## Data flow

```mermaid
flowchart LR
  UI["Next.js static UI (in-memory bearer)"] -->|"POST /api/calls, /api/reviews"| GW["FastAPI gateway.py"]
  MCP["MCP host -> bridge.py (AG_AGENT_KEY)"] -->|"POST /api/calls"| GW
  CLI["agent.py -> optional Ollama :11434"] -->|"typed Proposal -> POST /api/calls"| GW
  GW --> POL["policy.py (strict Pydantic + role allowlist + redact)"]
  GW --> DB[("PostgreSQL 16 (events, reviews, escalations)")]
  REV["Reviewer (separate bearer)"] -->|"POST /api/reviews/{uuid}/approve|reject"| GW
```

## Assets

- **Escalation state (`escalations`)**: fictional dispute escalation rows that must only be created after separate reviewer approval.
- **Pending review queue (`reviews`)**: time-bounded requests tied to original requester, case, and policy version.
- **Audit trail (`events`)**: decision log linking requests and resolutions by UUID without storing raw notes, credentials, or tool responses.
- **Local lab keys (`.local/keys.json`)**: three 256-bit random bearer tokens (`atlas`, `nova`, `rhea`) generated with `0600` permissions.

## Trust assumptions

- The PostgreSQL instance, FastAPI server process, and local OS account running the lab are trusted.
- Browser input, MCP arguments, case notes, and optional local model output are untrusted data.
- Because the same OS user owns all three generated keys in `.local/keys.json`, this models *server-side credential separation*, not organizational isolation or host hardening.
- No payment system, external API, shell executor, filesystem tool, arbitrary SQL interface, or MCP approval tool exists.

## Risks, mitigations, and verification

| Risk | Implemented mitigation | Code & test evidence | Residual risk |
|---|---|---|---|
| **Role confusion / privilege escalation** | Bearer token maps to actor via constant-time `secrets.compare_digest` in `identity()`. Role comes only from server-side `PRINCIPALS`; extra JSON fields (`role`, etc.) are rejected with HTTP 422 and no value echo. | [gateway.py](../gateway.py), [policy.py](../policy.py), `test_boundary`, `test_matrix`, `test_unknown_case_and_long_note_return_422` | Static bearer keys have no SSO, MFA, rotation, or expiration. |
| **Approval replay / double execution** | `reviews.id` is locked `FOR UPDATE`, status must be `pending`, resolved once (`409` on replay), and `escalations` enforces `PRIMARY KEY (case_id)` + `UNIQUE (request_id)`. | [gateway.py](../gateway.py), [schema.sql](../schema.sql), `test_concurrent_approve`, `test_no_effect` | No global idempotency key for repeated `note.preview` or `case.read` calls. |
| **Stale permissions / policy drift** | Each review stores `policy.VERSION`; resolution rechecks `r["version"] == VERSION` and re-runs `decide(PRINCIPALS[r["actor"]], call)` inside the locked transaction, rejecting if changed. | [gateway.py](../gateway.py), `test_no_effect[policy_changed]` | Policy is defined in Python code rather than signed external bundles. |
| **Concurrent submission / race conditions** | Case state transitions acquire `pg_advisory_xact_lock(int(case_id[3:]))` and `one_pending` partial unique index prevents two pending reviews on the same case. | [gateway.py](../gateway.py), [schema.sql](../schema.sql), `test_concurrent_approve`, `test_second_pending_request_for_different_case` | Advisory lock ID assumes `AG-NNN` numeric case ID format. |
| **Untrusted model output** | `agent.py` validates Ollama JSON strictly against `Proposal` (`extra="forbid"`, only `case.read` or `case.escalate`, only 3 case IDs). No approval tool or role field is exposed. Gateway re-validates independently. | [agent.py](../agent.py), `test_model_boundary` | No general prompt-injection classifier; a model can still pick the wrong allowed case or tool within scope. |
| **Sensitive data in logs / responses** | `events` stores only metadata (`actor`, known `tool` or `unknown`, `case_id`, `outcome`, `reason`, `tags`, `request_id`, `elapsed_us`). Raw notes, auth headers, and unrecognized tool names are never written. Validation errors return generic `"Invalid input"`. | [gateway.py](../gateway.py), `test_privacy`, `test_no_raw_note_or_auth_header_in_audit_fields` | Regex masking is heuristic (see [evaluation.md](evaluation.md)); obfuscated formats can slip through `note.preview`. |
| **Cross-origin credential leak in CLI/MCP** | `runtime.loopback_base()` rejects non-`http`, non-loopback hosts, embedded credentials, paths, queries, fragments, and invalid ports before `bridge.py` or `agent.py` sends any bearer token. | [runtime.py](../runtime.py), [bridge.py](../bridge.py), `test_loopback_base_rejects_unsafe_urls` | Process environment variables remain readable by the same OS user. |
| **Audit write failure / partial commit** | Review update, escalation insert, and event insert execute in one PostgreSQL transaction; any database error rolls back all three and returns HTTP `503`. | [gateway.py](../gateway.py), `test_rollback` | Audit table is not cryptographically append-only or externally replicated; a DB superuser can modify rows. |
| **Local host access** | PostgreSQL listens only on a private Unix socket inside `.local` (`0700`); keys file is `0600`; UI keeps bearer token in JS memory only (`Cache-Control: no-store`, `X-Frame-Options: DENY`). | [demo.sh](../demo.sh), [runtime.py](../runtime.py), [gateway.py](../gateway.py) | Local trust auth relies on directory permissions. Any process running as the same OS user can read `.local/keys.json`. |
| **Availability / abuse** | FastAPI connects with `connect_timeout=4`; frontend enforces 6s request timeouts and `AbortController` cancellation on refresh; note length is capped at 500 chars. | [gateway.py](../gateway.py), [page.tsx](../web/app/page.tsx), `test_unknown_case_and_long_note_return_422` | No rate limiting, connection pooling, circuit breaker, or HA failover. |

## Explicit non-claims

- No production IAM, OIDC/SAML, key vault, or MFA.
- No general prompt-injection detection or comprehensive DLP.
- No immutable or tamper-evident audit storage (WORM / hash chain / SIEM shipping).
- No rate limiting or DDoS protection.
- No claim of external security audit, penetration test, or regulatory compliance.
