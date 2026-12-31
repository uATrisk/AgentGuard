import type { Item, Data } from "./api";
import { clock, day } from "./events";
const minuteKey = (e: Item) => Math.floor(Date.parse(e.at) / 60000);
function describe(e: Item) {
  const noun =
    e.tool === "case.read"
      ? "read access"
      : e.tool === "note.preview"
        ? "a note preview"
        : e.tool === "case.escalate"
          ? "escalation"
          : "a tool call";
  switch (e.outcome) {
    case "approved":
      return "approved escalation";
    case "rejected":
      return e.reason === "policy_changed"
        ? "closed the request after a policy change"
        : "rejected escalation";
    case "expired":
      return "closed an expired request";
    case "review":
      return "requested escalation";
    case "deny":
      return "was denied " + noun;
    case "allow":
      return e.tool === "case.read"
        ? "opened"
        : e.tags.length
          ? "previewed a redacted note"
          : "previewed a note";
    default:
      return e.outcome;
  }
}
const actorName = (e: Item) => e.actor[0].toUpperCase() + e.actor.slice(1);
export function Journal({
  events,
  cases,
  inspect,
  audit,
}: {
  events: Item[];
  cases: Data["cases"];
  inspect: (e: Item) => void;
  audit: boolean;
}) {
  // Keep the complete timeline on Audit. On Cases, present the paired
  // decision once and retain the exact-reference link in event details.
  const resolved = new Map(
    events
      .filter((e) => ["approved", "rejected", "expired"].includes(e.outcome))
      .map((e) => [e.request_id, e]),
  );
  const groups: Item[][] = [];
  for (const e of events) {
    if (!audit && e.outcome === "review" && resolved.has(e.request_id))
      continue;
    const group = groups.at(-1),
      last = group?.[0];
    if (
      !audit &&
      last &&
      group &&
      e.outcome === "review" &&
      last.outcome === "review" &&
      last.actor === e.actor &&
      minuteKey(e) === minuteKey(last) &&
      !group.some((row) => row.case_id === e.case_id)
    )
      group.push(e);
    else groups.push([e]);
  }
  return (
    <div className={"journal " + (audit ? "audit" : "")}>
      {groups.map((batch, index) => {
        const e = batch[0],
          prev = groups[index - 1]?.[0];
        const newDay = !prev || day(prev.at) !== day(e.at);
        const when = audit ? clock(e.at) : clock(e.at).slice(0, 5);
        const name = actorName(e);
        const request =
          !audit &&
          resolved.has(e.request_id) &&
          events.find(
            (row) =>
              row.request_id === e.request_id && row.outcome === "review",
          );
        const decision = (
          <>
            {request && <>{actorName(request)} requested escalation. </>}
            <b>{name}</b>{" "}
            <span className={"verb " + e.outcome}>{describe(e)}</span>
          </>
        );
        return (
          <div key={e.seq}>
            {newDay && (
              <div className="dateline">
                {day(e.at) === day(new Date()) ? "Today" : day(e.at)}
              </div>
            )}
            <div className="moment">
              <time dateTime={e.at} title={day(e.at) + " " + clock(e.at)}>
                {audit || !prev || minuteKey(prev) !== minuteKey(e) ? when : ""}
              </time>
              {batch.length > 1 ? (
                <div className="batch">
                  <p>
                    {decision} for {batch.length} cases
                  </p>
                  <div>
                    {batch.map((row) => (
                      <button
                        key={row.seq}
                        className="row-btn"
                        title={"Open event " + row.seq + " · " + clock(row.at)}
                        onClick={() => inspect(row)}
                      >
                        {cases[row.case_id]}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <button
                  className="row-btn sentence"
                  onClick={() => inspect(e)}
                  title={"Open event " + e.seq + " · " + clock(e.at)}
                >
                  <span>
                    {decision}{" "}
                    <span className="forcase">
                      {e.outcome === "allow" && e.tool === "case.read"
                        ? ""
                        : "for "}
                      {cases[e.case_id]}
                    </span>
                  </span>
                  {audit && (
                    <small>
                      {e.case_id} &nbsp; / &nbsp; {e.tool}
                      {e.tags.length ? " · " + e.tags.join(", ") : ""}
                    </small>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
