import { Panel } from "./glass/Glass";
import { useEffect, useState, type ReactNode } from "react";
import type { Data, PendingReview } from "./api";
import { clock } from "./events";

export function Deadline({ expires }: { expires: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const left = Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000));
  return (
    <time dateTime={expires} title={"Expires " + clock(expires)}>
      {left
        ? Math.floor(left / 60) +
          "m " +
          String(left % 60).padStart(2, "0") +
          "s left"
        : "Deadline reached"}
    </time>
  );
}

export function Approvals({
  data,
  decisions,
}: {
  data: Data;
  decisions: (r: PendingReview) => ReactNode;
}) {
  return (
    <Panel name="approvals">
      <div className="flowtitle bar">
        <h2>Pending requests</h2>
        <span>{data.pending.length}</span>
      </div>
      {!data.pending.length && (
        <div className="empty">
          <b>No pending requests</b>
          <p>Escalations awaiting a decision will appear here.</p>
        </div>
      )}
      {data.pending.map((r) => (
        <article className="row" key={r.id}>
          <div>
            <code>{r.case_id}</code>
            <h3>{data.cases[r.case_id]}</h3>
            <p>
              {r.actor} requested escalation. Policy v{r.version} requires a
              separate reviewer.
            </p>
          </div>
          <Deadline expires={r.expires} />
          {data.role === "reviewer" &&
            data.reviewer_can_resolve &&
            decisions(r)}
        </article>
      ))}
    </Panel>
  );
}
