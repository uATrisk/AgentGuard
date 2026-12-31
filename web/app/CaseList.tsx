import type { Data } from "./api";
import { labels } from "./events";

export function caseState(data: Data, id: string) {
  return data.escalated.includes(id)
    ? "escalated"
    : data.pending.some((r) => r.case_id === id)
      ? "pending"
      : "open";
}
export function CaseList({
  data,
  id,
  select,
  busy,
}: {
  data: Data;
  id: string;
  select: (id: string) => void;
  busy: boolean;
}) {
  return (
    <div className="casebox">
      {Object.entries(data.cases).map(([key, title]) => {
        const status = caseState(data, key);
        return (
          <button
            key={key}
            className={"case " + (id === key ? "chosen" : "")}
            aria-pressed={id === key}
            disabled={busy}
            onClick={() => select(key)}
          >
            <span>
              <code>{key}</code>
              <b>{title}</b>
            </span>
            <small className={status}>{labels[status]}</small>
          </button>
        );
      })}
    </div>
  );
}
