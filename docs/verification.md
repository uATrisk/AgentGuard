# AgentGuard verification

The full local verification run completed successfully on 24 December 2026, local time. The isolated build used macOS arm64, Python 3.12.14, PostgreSQL 16.15, Node 24.20.0, npm 11.19.0 and Google Chrome. Tests used temporary PostgreSQL schemas and generated credentials.

To repeat the run from the project root, use `AG_BROWSER=chrome ./verify.sh`. Set `AG_DOCS_DIR="$PWD/docs"` on the command to refresh the synthetic browser screenshots.

| Check | Observed result |
|---|---|
| Ruff | Passed |
| pytest | 47 passed. One Starlette warning about the httpx TestClient integration. |
| npm ci, Next.js production build and TypeScript | Passed |
| Playwright in Chrome | Passed at 1360 × 860 and 390 × 850. Also checked the empty case index at 820 and 1024 pixels, case-specific activity, and the mobile case picker. Checked individual case links within the activity feed, sign-in, access guide, case selection, sidebar, denied calls, note preview, pending requests, keyboard details, cancellation without a POST, focus restoration, stale review handling, rejection, approval, exact-reference lookup, blocked-call filtering, mobile navigation and sign-out. |
| MCP over stdio | Tool discovery and both test calls passed. The reader could read a case and could not escalate it. |
| Scripted CLI | A read of AG-205 was allowed by the isolated gateway. The fixture used no model. |
| Original evaluation | All 16 policy decisions matched. Across 16 synthetic notes, nine tag detections were correct, one was a false positive and one was missed. |
| Extended evaluation | Across 30 synthetic notes, 20 true positives, two false positives and two misses. 24 of 26 marked substrings were masked. |
| Compose syntax | `AG_DB_PASSWORD=dummy docker compose config -q` passed. |

## Limits

Docker runtime, live Ollama model execution and hosted GitHub Actions were not run. The [evaluation report](evaluation.md) records separate timing measurements. The redaction scores are regression results on small synthetic sets. Use only fictional data.

## Interface evidence

[Sign-in](login.png) · [Mobile sign-in](signin-mobile.png) · [Operator](operator.png) · [Reviewer](queue.png) · [Approvals](approvals.png) · [Resolved case](overview.png) · [Mobile overview](mobile.png)
