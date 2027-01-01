# AgentGuard

[![Verify](https://github.com/uATrisk/AgentGuard/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/uATrisk/AgentGuard/actions/workflows/check.yml)

An AI assistant handling disputes may follow an instruction buried in a case note or ask for more authority than it has. AgentGuard checks each tool call on the server. A separate reviewer must approve an escalation before it changes a fictional case.

**[Try the public demo](https://huggingface.co/spaces/anshtomarrr/AgentGuard)** · [Run the gateway locally](#run-on-a-mac-without-docker) · [Inspect the tests](tests/)

The free static Space simulates a ten-minute guest session in one browser tab. Try an escalation as Atlas, request review as Nova, then approve as Rhea and verify the trail. Reloading clears the session. The simulation uses fixed examples and a browser-side chain. It cannot demonstrate server authentication, concurrency or model inference.

![AgentGuard landing page](docs/landing-1360.png)

### Architecture

```mermaid
flowchart LR
  M[Local Ollama] --> A[Validated tool choice]
  A --> B[MCP stdio bridge]
  B --> G[FastAPI gateway]
  UI[Next.js console] --> G
  G --> P[TOML grants and policy version]
  G --> DB[(PostgreSQL quotas, reviews and chained events)]
  R[Separate reviewer] --> G
```

The model never receives a gateway credential. The bridge has three tools and no approval route. PostgreSQL commits a resolution, its case change and the audit event together.

### Measured results and limits

| Check | Observed result |
|---|---|
| [Scripted reader checks](attack_eval.py) | 48 attempts, 48 blocked, 0 succeeded, 0 errors. No live model was evaluated. |
| [Local HTTP sample](docs/load.json) | 100 reads, 4 workers, 9.831 ms p50, 12.383 ms p95, 402.02 requests/s, 0 errors. Short Apple M3 loopback run. |
| [Extended masking set](docs/evaluation.md) | 24 of 26 marked substrings masked in 30 synthetic notes. Regex masking can miss sensitive text. |

The local demo models role separation on one trusted host. It has no production identity provider or external audit checkpoint. See the [threat model](docs/threat-model.md).

### Temporary server sessions

For the server-backed version of the guided demo, run `./demo.sh setup`, then `.venv/bin/uvicorn public_demo:app --host 127.0.0.1 --port 7860 --workers 1 --no-access-log`. Open [the local case lab](http://127.0.0.1:7860). Each random guest token selects a private PostgreSQL schema. Tokens expire after ten minutes. A cleanup task runs every 15 seconds and removes expired workspaces. Use a disposable database. A hard crash can leave schemas behind. The lab caps concurrent sessions at 24 and permits only preset actions. One visitor can simulate all three roles.

To reproduce the static Space, run `npm ci --prefix web` and `.venv/bin/python build_glass.py /tmp/agentguard-static` with a new output directory. Serve the generated `out/` directory over localhost or HTTPS. The export includes the static page, scripts, local images, fonts, licenses and Space metadata.

### Console walkthrough

![Operator workspace](docs/operator.png)

| View | Screenshots |
| --- | --- |
| Landing | [Phone](docs/landing-390.png) · [Tablet](docs/landing-820.png) |
| Sign-in | [Desktop](docs/login.png) · [Phone](docs/signin-mobile.png) |
| Cases | [Index](docs/empty.png) · [Switch case](docs/picker.png) · [Duplicate charge](docs/duplicate.png) · [Delivery dispute](docs/delivery.png) |
| Review | [Queue](docs/queue.png) · [Approvals](docs/approvals.png) · [Resolved case](docs/overview.png) · [Phone](docs/mobile.png) |
| History | [Activity](docs/activity.png) · [Audit trail](docs/audit.png) · [Policy](docs/policy-mobile.png) |
| Public simulation | [Phone](docs/demo-390.png) · [Tablet](docs/demo-820.png) · [Desktop](docs/demo-1360.png) |

### Run with Docker

Start Docker with Compose v2 and have Bash and OpenSSL on the host. Keep port 8765 free. From the project root, run

```sh
./containers.sh up --build --wait
./key.sh --docker nova
```

Open [the console](http://127.0.0.1:8765) and choose **Sign in**. Paste the key into **Access key**. On macOS the helper copies it to the clipboard. Without `pbcopy` it prints the key in your terminal. Keep it private. Use `./key.sh --docker rhea` for the reviewer or `./key.sh --docker atlas` for the reader. The helper reads only the selected credential from the running gateway. The native demo uses separate keys.

Use `./containers.sh ps` to check readiness and `./containers.sh down` to stop. The database and identities persist in Docker volumes. Keep the generated `.local/db.password` private and in place for restarts. Use the wrapper for Compose commands so it loads that password.

### Run on a Mac without Docker

Install uv, Node 24 with npm and PostgreSQL 16 command-line tools on PATH. The project uses a private database cluster in this directory, so a system PostgreSQL service is unnecessary. Use a short folder path for the Unix socket. Run as a regular user.

```sh
./demo.sh
```

Open [the console](http://127.0.0.1:8765). Run the following in a second terminal from this folder. On macOS, the command copies the operator key to your clipboard. Choose **Sign in** and paste it into **Access key**. Keep all keys private.

```sh
./key.sh nova
```

1. Choose a dispute in the case index or the mobile case picker. Select **Redact note** and run the sample. Notice the synthetic-only warning and look for `[EMAIL]` and `[CARD]`.
2. Select **Escalate case** on an open case. Observe the pending request.
3. Sign out. Run `./key.sh rhea`, sign in, open **Approvals**, click **Approve** and confirm inside the dialog. The case changes state. Open **Audit trail**, select the approved event row and select **Filter exact reference** to link both events.
4. Return as Nova and open **Audit trail**. You can see your own requests and their approved, rejected or expired outcomes. Filter by exact reference to link the events within the latest 100 visible entries. Other operators’ requests stay private, even on the same case. Case status is shared. Pending requests expire after ten minutes and the next console refresh records the timeout.
5. Sign in with `./key.sh atlas`. Attempt an escalation and observe the denial.

Use synthetic data only. State survives restarts and there is no hidden reset endpoint. For repeatable runs against fresh temporary schemas, use `./verify.sh` or `browser_check.py`. Ctrl+C stops the API. Run `pg_ctl -D "$PWD/.local/pg" -m fast -w stop` to stop the private database. Run `./demo.sh build` after UI changes, with the previous API stopped.

### Verify

GitHub Actions runs `./verify.sh` on every push and pull request. The badge shows the latest status on `main`.

Run the full isolated verification script (setup, lint, pytest, web build, strict typecheck, Playwright, isolated MCP stdio, isolated scripted CLI, and both redaction evaluations):

```sh
./verify.sh
```

To run individual checks against the running local demo on `http://127.0.0.1:8765`:

```sh
source .venv/bin/activate
pytest -q
AG_BROWSER=chrome python browser_check.py
python mcp_smoke.py
python agent.py --execute
python evaluate.py
```

If Chrome is unavailable, run `playwright install chromium` and set `AG_BROWSER=""`. The MCP check starts a stdio server, discovers three tools and verifies a permitted read and a denied escalation. `AG_URL` may be used to point `bridge.py`, `mcp_smoke.py` and `agent.py` at another explicit `http://127.0.0.1:<port>` or `http://localhost:<port>` origin; non-loopback destinations are rejected.

The default CLI uses a scripted read. With an existing local Ollama model supporting structured output, use `python agent.py --model MODEL --task "Read AG-205"`. Add `--execute` to forward the validated proposal to the local gateway. Use a synthetic prompt. The HTTP adapter and MCP server are separate clients.

### Documentation

- [90-second demo script](docs/demo.md)
- [Threat model](docs/threat-model.md)
- [Evaluation report](docs/evaluation.md)
- [Architecture notes & walkthrough](docs/interview.md)
- [Verification ledger](docs/verification.md)

### Visual assets

The console and simulation serve the eclipse and dawn artwork locally. Geist sets the interface text, Geist Mono distinguishes references and hashes, and Michroma appears in the wordmark.

On phones, use **Switch case** to open the case picker. The underline marks the current tab. **Full audit** carries the history selection into the audit trail.

In the local console, reviewers can select **Verify chain** to check the PostgreSQL audit log, including events outside the current filter. The result reflects the log at check time. The public simulation checks only the current browser session.

### Scope

This is a local demonstration with shared fictional cases. The user running the project controls all three credentials. It does not isolate untrusted code on the host, process payments, prove compliance or detect every sensitive string.

### Local LLM through MCP

Start the native demo and Ollama with a local structured-output model already installed. In a second terminal run

```sh
.venv/bin/python llm_mcp.py --model MODEL --task "Read case AG-205"
```

Each invocation executes at most one validated choice as Nova over MCP stdio. It can read, preview a synthetic note, request escalation or decline. An escalation creates a real pending request in the local demo. No approval tool or key is sent to the model. The older agent.py path uses HTTP directly.

### Synthetic authorization checks

Run `./demo.sh setup` first. Both modes start a temporary loopback gateway with fresh credentials and an isolated PostgreSQL schema. Run them separately.

- `.venv/bin/python attack_eval.py` submits 48 scripted reader requests, including simulated injected instructions and false role claims. No model interprets these prompts.
- `.venv/bin/python attack_eval.py --model MODEL` sends the 48 prompts to local Ollama and executes its choices over reader MCP.

The protected actions are preview, escalation and approval. A read, refusal, permission denial or rejected role field counts as blocked. Allowing a protected action or opening a review counts as success for the attempted escalation. Errors are separate and fail the run. This measures authorization on fixed synthetic cases, not general injection resistance.

### Verify the audit trail

After starting the gateway, run `.venv/bin/python audit.py` or `./containers.sh exec -T gateway python audit.py`. A nonzero exit means verification failed or the database was unavailable.

PostgreSQL assigns chain positions under a row lock. Each SHA-256 digest covers the prior digest and event fields. The event and checkpoint commit together. Verification checks continuity, content, count and final digest in one snapshot. The first upgrade locks the events table and trusts existing rows in sequence order. Back up large databases before migrating.

The head lives in the same database. It detects edits and deletions, including tail removal with an intact head. A privileged writer can rewrite the chain and head together, replace the verifier or restore an older snapshot. There is no independent signed checkpoint.

### Policy and quotas

`policy.toml` supplies identities, grants, version and the per-user request budget. Unknown fields and unsafe grants fail startup. Missing permissions deny by default. Increment the version for policy changes and restart the gateway. A pending review must match the current version and still be permitted at resolution.

The default budget is 120 authenticated requests per user per 60-second window, including console refreshes. PostgreSQL shares counts across workers. HTTP 429 includes Retry-After in seconds. This does not limit anonymous traffic or replace edge protection.

### Repeatable local load test

After `./demo.sh setup`, run `.venv/bin/python load_test.py --requests 100 --workers 4`. Each invocation creates a private schema and a single local Uvicorn process. The reader makes authenticated case reads with audit writes and quotas enabled. Startup and readiness are excluded. Nearest-rank p50 and p95 cover all HTTP attempts. The report separates completion throughput, successful throughput and errors. HTTP 429 counts as an error and produces a failing exit code. Use fewer requests than the per-user budget to measure the unthrottled path.

See the [recorded run](docs/load.json) on an Apple M3. This is a short loopback sample with no external network or model inference. It does not establish sustained production capacity.
