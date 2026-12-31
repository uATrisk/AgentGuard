# 90-Second Demo Script

Run `./demo.sh` first and open <http://127.0.0.1:8765>. Keep a second terminal ready in the project directory for `./key.sh`. Use synthetic data only.

> **State note:** The live console persists rows in the private PostgreSQL cluster under `.local/pg`. There is no hidden reset endpoint. For a clean repeatable run against a fresh disposable schema, use `AG_BROWSER=chrome .venv/bin/python browser_check.py` or `./verify.sh`.

1. **0:00 — Denied least-privilege call (`atlas` / reader)**
   - Run `./key.sh atlas`, choose **Sign in**, paste into **Access key**, and open the console.
   - From **Cases**, pick **Escalate case** on `AG-104` and click **Run tool**.
   - Point out the denial. Open **Audit trail** and select the new event row to show the UUID reference, metadata-only fields, and pre-insert timing.
   - Use the sign-out control.

2. **0:20 — Sanitized preview (`nova` / operator)**
   - Run `./key.sh nova` and sign in.
   - Select **Redact note**. Point out the explicit synthetic-only warning before the textarea and the `500`-character limit.
   - Run the sample note (`Email alex@example.test about card 4242 4242 4242 4242`).
   - Show `[EMAIL]` and `[CARD]` in the preview and the redaction tags in the audit event—raw note text is never logged.

3. **0:35 — Request escalation (`nova` / operator)**
   - Select **Escalate case** on an open dispute (for example `AG-205` or `AG-307`) and click **Run tool**.
   - Show the **Requested** decision and **Awaiting review** case status. Emphasize that requesting an escalation does *not* change the case status from `Open` to `Escalated`.
   - Use the sign-out control.

4. **0:50 — Separate human approval (`rhea` / reviewer)**
   - Run `./key.sh rhea` and sign in. Open the pending case in the index to see its requester and deadline.
   - Open **Approvals** and click **Approve** on the pending case.
   - Show the confirmation dialog summarizing requester, case, local-only action, expiry, and full reference UUID. Mention **Cancel** / `Escape` sends no request and restores focus.
   - Click **Confirm approval** and show `approved` (`reviewer approved`). Return to **Cases** to confirm the case status is now `Escalated`.

5. **1:10 — Event correlation**
   - Open **Audit trail**, select the `approved` event, and click **Filter exact reference**.
   - Show both the originating `review` event (`nova`) and the resolution `approved` event (`rhea`) sharing the exact same full UUID, along with the companion-status message.
   - Select **Verify chain** to run the database verifier. A valid chain alone cannot rule out a complete rewrite by a privileged database administrator.

6. **1:20 — MCP stdio enforcement**
   - In the second terminal, run `.venv/bin/python mcp_smoke.py`.
   - Point out the two printed outcomes: `read_case allow` and `request_escalation deny`, proving the MCP client (`atlas`) hits the same server-side gateway policy with no approval tool exposed.
