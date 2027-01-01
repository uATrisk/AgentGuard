"use client";
import Script from "next/script";
import { useState, useRef, useEffect } from "react";
import { MotionConfig, motion } from "framer-motion";
import { Brand } from "../Brand";
import { ShineBorder, Panel, Typed, Wave } from "./Glass";
import "./glass.css";

type Entry = {
  actor: string;
  tool: string;
  outcome: string;
  reason: string;
  request_id: string;
  at: string;
};
type Session = {
  clear(): void;
  run(
    action?: string,
    token?: string,
  ): Promise<{
    token: string;
    ttl: number;
    events: Entry[];
    result: {
      outcome: string;
      count: number;
      result?: { preview?: string; status?: string };
    };
  }>;
};
declare global {
  interface Window {
    makeSession: () => Session;
  }
}
const roles = ["Reader", "Operator", "Reviewer"];
const people = ["Atlas", "Nova", "Rhea"];
const labels: Record<string, string> = {
  allow: "Allowed",
  deny: "Denied",
  review: "Requested",
  approved: "Approved",
  rejected: "Rejected",
  intact: "Verified",
  invalid: "Invalid",
};
const rules: Record<string, string> = {
  role_blocked: "Only an operator can request escalation.",
  human_required: "Escalation requires a reviewer.",
  reviewer_approved: "Reviewer authorized escalation.",
  reviewer_rejected: "Reviewer declined escalation.",
  permitted: "This tool is permitted for this role.",
};
const color = (state: string) =>
  ["deny", "invalid", "rejected"].includes(state)
    ? "red"
    : state === "review"
      ? "gold"
      : "mint";
const spring = { type: "spring" as const, stiffness: 310, damping: 25 };
function describe(e: Entry) {
  const who = e.actor[0].toUpperCase() + e.actor.slice(1);
  return (
    (
      {
        deny: "Policy denied " + who + "’s escalation request.",
        review: who + " requested a review.",
        approved: who + " approved the escalation.",
        rejected: who + " rejected the escalation.",
        allow:
          who +
          (e.tool === "case.read"
            ? " read the case."
            : " previewed the redacted note."),
      } as Record<string, string>
    )[e.outcome] || e.outcome
  );
}
function AuditItem({ event: e, events }: { event: Entry; events: Entry[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const action =
    e.tool === "case.read"
      ? "Case access"
      : e.tool === "note.preview"
        ? "Note preview"
        : "Escalation";
  const actor = e.actor[0].toUpperCase() + e.actor.slice(1);
  return (
    <>
      <button
        type="button"
        className="entry"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <strong>{action}</strong>
        <span>{actor}</span>
        <span>{labels[e.outcome]}</span>
        <time dateTime={e.at}>
          {new Date(e.at).toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          })}
        </time>
      </button>
      <dialog ref={dialog} aria-label={action + " details"}>
        <h2>{action}</h2>
        {events
          .filter((row) => row.request_id === e.request_id)
          .reverse()
          .map((row) => (
            <p key={row.at}>
              {describe(row)}
              <br />
              <time>{new Date(row.at).toLocaleString()}</time>
            </p>
          ))}
        <small>Request reference</small>
        <code>{e.request_id}</code>
        <form method="dialog">
          <button>Close</button>
        </form>
      </dialog>
    </>
  );
}
export default function Demo() {
  const engine = useRef<Session | null>(null),
    token = useRef(""),
    deadline = useRef(0);
  const [left, time] = useState(0),
    [role, choose] = useState(0),
    [events, history] = useState<Entry[]>([]),
    [check, verified] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [confirm, ask] = useState(""),
    [log, write] = useState<string[]>([]),
    [toast, notify] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  function start() {
    const session = window.makeSession();
    engine.current = session;
    history([]);
    choose(0);
    verified("");
    write([]);
    fail("");
    ask("");
    notify("");
    time(0);
    session
      .run()
      .then((data) => {
        if (engine.current !== session) return;
        token.current = data.token;
        deadline.current = Date.now() + data.ttl * 1000;
        time(data.ttl);
      })
      .catch(() => fail("Unable to start. Use HTTPS or localhost."));
  }
  useEffect(() => {
    const tick = () => {
      if (!deadline.current) return;
      const n = Math.ceil((deadline.current - Date.now()) / 1000);
      if (n <= 0) {
        engine.current?.clear();
        engine.current = null;
        deadline.current = 0;
        time(0);
        ask("");
        history([]);
        write([]);
        verified("");
        notify("");
        fail("Session expired. Local events cleared.");
      } else time(n);
    };
    const id = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  useEffect(() => {
    if (confirm) dialog.current?.showModal();
    else dialog.current?.close();
  }, [confirm]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(""), 2300);
    return () => clearTimeout(t);
  }, [toast]);
  const latest = events[0],
    decision = events.find(
      (e) => e.tool === "case.escalate" && e.actor !== "atlas",
    )?.outcome;
  const pending = decision === "review",
    done = decision === "approved",
    rejected = decision === "rejected";
  const denied = events.some((e) => e.reason === "role_blocked");
  const finished = check === "intact" && (done || rejected);

  async function act(action: string) {
    const session = engine.current;
    if (!session || busy) return;
    wait(true);
    ask("");
    try {
      const { result, events: rows } = await session.run(action, token.current);
      if (engine.current !== session) return;
      const e = rows[0],
        audit = action === "audit";
      history(rows);
      verified(audit ? result.outcome : "");
      const reply = audit
        ? result.count + " events · " + result.outcome
        : result.result?.preview || result.result?.status || e.reason;
      const roleName =
        roles[people.findIndex((x) => x.toLowerCase() === e.actor)];
      const command = audit ? "audit.verify()" : e.tool + '("AG-205")';
      const response = audit
        ? reply
        : [
            "Signed in as " + e.actor + " (" + roleName + ")",
            "Policy returned " + e.outcome,
            result.result?.preview || result.result?.status || e.reason,
            "Written to the audit log",
          ].join("\n");
      write((old) => [...old, "$ " + command + "\n\n" + response]);
      notify(
        labels[result.outcome] + " · " + (audit ? "Browser chain" : "AG-205"),
      );
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }
  const main = (title: string, go: () => void) => (
    <button className="go" disabled={busy} onClick={go}>
      {busy ? "Working…" : title}
    </button>
  );
  const extra = (title: string, go: () => void) => (
    <button className="alt" disabled={busy} onClick={go}>
      {title}
    </button>
  );
  return (
    <MotionConfig reducedMotion="user">
      <div className="lab">
        <Script
          src="./engine.js"
          onReady={start}
          onError={() => fail("Could not load the simulation.")}
        />
        <div className="desk">
          <header className="pane">
            <Brand />
            <span>Browser simulation</span>
            {left > 0 && (
              <>
                <time aria-label="Session time remaining">
                  {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                </time>
                <button onClick={start}>Restart</button>
              </>
            )}
          </header>
          {error ? (
            <div role="alert" className="pane notice">
              {error}{" "}
              <button onClick={() => location.reload()}>Restart session</button>
            </div>
          ) : !left ? (
            <p role="status">Starting simulation…</p>
          ) : (
            <>
              <div className="intro">
                <div>
                  <h1>Escalation review</h1>
                  <p>Try the same request with different permissions.</p>
                </div>
                <ol className="chapter">
                  <li>
                    {finished
                      ? "Review complete"
                      : pending
                        ? "Review Nova’s request"
                        : done || rejected
                          ? "Verify the audit trail"
                          : denied
                            ? "Request a review"
                            : "Test reader access"}
                  </li>
                </ol>
              </div>
              <main>
                <Panel name="ticket">
                  <div className="top">
                    <code>AG-205</code>
                    <span className={pending ? "gold" : done ? "mint" : ""}>
                      {done ? "Escalated" : pending ? "Pending review" : "Open"}
                    </span>
                  </div>
                  <h2>Duplicate charge</h2>
                  <div className="price">$84.00</div>
                  <Wave />
                  <div className="meta">
                    <strong>Northline Supply</strong>
                    <span>18 Dec 2026</span>
                  </div>
                  <p>
                    “I was charged twice for the same order. Can you check the
                    second payment?”
                  </p>
                  <small>Fictional transaction</small>
                </Panel>
                <Panel name="role">
                  <ShineBorder />
                  <div className="dock" aria-label="Choose role" role="group">
                    {roles.map((r, i) => (
                      <button
                        key={r}
                        aria-pressed={role === i}
                        onClick={() => choose(i)}
                      >
                        {role === i && (
                          <motion.span
                            layoutId="selectedRole"
                            transition={spring}
                          />
                        )}
                        {r}
                      </button>
                    ))}
                  </div>
                  <motion.div
                    className="person"
                    key={role}
                    initial={{ y: 5 }}
                    animate={{ y: 0 }}
                    transition={spring}
                  >
                    <div className={"orb o" + role} aria-hidden />
                    <div>
                      <h2>{people[role]}</h2>
                      <p>{roles[role]}</p>
                    </div>
                  </motion.div>
                  <p>
                    {
                      [
                        "Can read cases. Try escalating this charge to see where policy stops the request.",
                        "Can preview a redacted note and request escalation. A reviewer makes the decision.",
                        pending
                          ? "Nova requested escalation for the duplicate charge. Review the case before deciding."
                          : "Can approve or reject an operator’s request.",
                      ][role]
                    }
                  </p>
                  <div className="actions">
                    {finished ? (
                      main("Restart simulation", start)
                    ) : done ? (
                      main("Verify browser chain", () => act("audit"))
                    ) : role === 0 ? (
                      <>
                        {denied
                          ? main(
                              pending
                                ? "Continue as reviewer"
                                : "Continue as operator",
                              () => choose(pending ? 2 : 1),
                            )
                          : main("Try escalation", () => act("deny"))}
                        {extra("Read case", () => act("read"))}
                      </>
                    ) : role === 1 ? (
                      <>
                        {pending
                          ? main("Continue as reviewer", () => choose(2))
                          : main("Request review", () => act("request"))}
                        {extra("Preview note", () => act("preview"))}
                      </>
                    ) : pending ? (
                      <>
                        {main("Approve", () => ask("approve"))}
                        {extra("Reject", () => ask("reject"))}
                      </>
                    ) : rejected ? (
                      main("Verify browser chain", () => act("audit"))
                    ) : (
                      main("Request as operator", () => choose(1))
                    )}
                  </div>
                </Panel>
                <Panel name="trace">
                  <div className="shell">
                    <div>
                      <i />
                      Agent terminal
                    </div>
                    <pre
                      role="log"
                      ref={(el) => {
                        if (el) el.scrollTop = el.scrollHeight;
                      }}
                    >
                      {log.length
                        ? log
                            .slice(-1)
                            .map((line, i, a) => (
                              <div key={log.length - a.length + i}>
                                {i === a.length - 1 ? (
                                  <Typed text={line} />
                                ) : (
                                  line
                                )}
                              </div>
                            ))
                        : "$ Waiting for a request"}
                    </pre>
                  </div>
                </Panel>
              </main>
              <section
                className={
                  "pane verdict " +
                  (latest ? "tone-" + color(check || latest.outcome) : "")
                }
                aria-live="polite"
              >
                {latest ? (
                  <>
                    <motion.strong
                      key={latest.at + check}
                      initial={{ y: 4 }}
                      animate={{ y: 0 }}
                      transition={spring}
                    >
                      {check
                        ? labels[check] + " browser chain"
                        : describe(latest)}
                    </motion.strong>
                    <div>
                      {check
                        ? events.length + " events · " + check
                        : rules[latest.reason] || latest.reason}
                    </div>
                  </>
                ) : (
                  <>
                    <strong>Ready</strong>
                    <p>
                      Choose a role and run an action to see the decision and
                      policy rule.
                    </p>
                  </>
                )}
              </section>
              {finished && (
                <section className="pane notice">
                  <h2>Review complete</h2>
                  <p>
                    Rhea {decision} Nova’s request. All {events.length} browser
                    events passed verification.
                  </p>
                  <button onClick={start}>Start again</button>
                </section>
              )}
              <section className="pane trail">
                <div className="top">
                  <h3>Case history</h3>
                  {!!events.length &&
                    !check &&
                    !done &&
                    !(rejected && role === 2) &&
                    extra("Verify browser chain", () => act("audit"))}
                </div>
                {!events.length && (
                  <p>
                    Requests and decisions will appear here for this session.
                  </p>
                )}
                {events.map((e) => (
                  <AuditItem key={e.at + e.actor} event={e} events={events} />
                ))}
              </section>
            </>
          )}
          {toast && (
            <motion.aside
              initial={{ y: 16 }}
              animate={{ y: 0 }}
              transition={spring}
              role="status"
            >
              {toast}
            </motion.aside>
          )}
          <dialog
            ref={dialog}
            aria-labelledby="decision"
            onCancel={() => ask("")}
          >
            <motion.div
              key={confirm}
              initial={{ scale: 0.96 }}
              animate={{ scale: 1 }}
              transition={spring}
            >
              <h2 id="decision">
                {confirm === "approve" ? "Approve" : "Reject"} escalation?
              </h2>
              <p>Nova · AG-205 · Duplicate charge</p>
              <p>This decision applies only to this simulation.</p>
              <button autoFocus onClick={() => ask("")}>
                Cancel
              </button>
              <button className="go" onClick={() => act(confirm)}>
                {confirm === "approve"
                  ? "Confirm approval"
                  : "Confirm rejection"}
              </button>
            </motion.div>
          </dialog>
        </div>
      </div>
    </MotionConfig>
  );
}
