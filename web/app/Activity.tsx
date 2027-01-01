import { Panel } from "./glass/Glass";
import { Search, Filter, History, X } from "lucide-react";
import type { Data, Item } from "./api";
import { labels, companionStatus } from "./events";
import { Journal } from "./Journal";
export function Activity({
  tab,
  data,
  id,
  shown,
  scope,
  filter,
  exact,
  onlyCase,
  inspect,
  navigate,
  limit,
  search,
  setOnlyCase,
}: {
  tab: number;
  data: Data;
  id: string;
  shown: Item[];
  scope: string;
  filter: string;
  exact: boolean;
  onlyCase: boolean;
  inspect: (e: Item) => void;
  navigate: (tab: number, query?: string) => void;
  limit: (value: string) => void;
  search: (value: string) => void;
  setOnlyCase: (value: boolean) => void;
}) {
  const reviewer = data.role === "reviewer";
  const events = shown;
  return (
    <Panel name="history">
      <div className="bar flowtitle">
        <h2>{tab === 2 ? "Events" : "Request history"}</h2>
        {tab === 0 ? (
          <button
            className="link"
            onClick={() => navigate(2, onlyCase ? id : "")}
          >
            Full audit
          </button>
        ) : (
          <label className="filter">
            <Filter />
            <select
              aria-label="Filter by decision"
              value={scope}
              onChange={(e) => limit(e.target.value)}
            >
              <option value="">All decisions</option>
              {[
                "allow",
                "deny",
                "review",
                "approved",
                "rejected",
                "expired",
              ].map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {tab === 0 && (
        <div className="togglefeed">
          <button aria-pressed={!onlyCase} onClick={() => setOnlyCase(false)}>
            All cases
          </button>
          <button aria-pressed={onlyCase} onClick={() => setOnlyCase(true)}>
            {id} only
          </button>
        </div>
      )}
      {tab === 2 && (
        <div className="field search">
          <Search />
          <input
            aria-label="Filter events"
            placeholder="Search actor, case, tool or reference"
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
          {(filter || scope) && (
            <button
              onClick={() => {
                search("");
                limit("");
              }}
              aria-label="Clear filters"
            >
              <X />
            </button>
          )}
        </div>
      )}
      {exact && (
        <div className="ref-bar bar">
          <p>
            {events.length} visible ·{" "}
            {events.length
              ? companionStatus(events[0], data.events, data.pending) ||
                "Matching reference"
              : "No visible match"}
          </p>
          <button className="secondary" onClick={() => search("")}>
            Clear reference
          </button>
        </div>
      )}
      <div className="loglist">
        <Journal
          events={tab === 0 ? shown.slice(0, 8) : shown}
          cases={data.cases}
          inspect={inspect}
          audit={tab === 2}
        />
        {!shown.length && (
          <div className="empty">
            <History />
            <b>
              {filter || scope
                ? "No matching activity found"
                : "No activity yet"}
            </b>
            <p>
              {filter || scope
                ? "Change the search or decision filter."
                : reviewer
                  ? "New decisions will appear here."
                  : "Run a tool to record your first decision."}
            </p>
          </div>
        )}
      </div>
      {tab === 2 && (
        <small>
          Showing {events.length} of {data.events.length} recent events ·{" "}
          {reviewer ? "All identities" : "Your activity"}
        </small>
      )}
    </Panel>
  );
}
