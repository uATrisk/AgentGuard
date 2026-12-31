import { useState, useEffect, useCallback, useRef } from "react";
import {
  ArrowRight,
  RefreshCw,
  Search,
  X,
  Clock3,
  PanelLeft,
  Inbox,
  History,
  Filter,
} from "lucide-react";
import { api, ApiError, type Reply, type Data, type Item } from "./api";
import { Modal } from "./Modal";
import { Instructions } from "./Login";
import { Brand } from "./Brand";
import { CaseList, caseState } from "./CaseList";
import { CaseTools } from "./CaseTools";
import { Journal } from "./Journal";
import { clock, day, labels, tools, prompts, companionStatus } from "./events";
import "./workspace.css";
function Badge({ value }: { value: string }) {
  return <span className={"badge " + value}>{labels[value] || value}</span>;
}
const tabs = ["Overview", "Approvals", "Audit trail", "Policy"];
type Pending = Data["pending"][number];
export function Console({
  token,
  initial,
  exit,
}: {
  token: string;
  initial: Data;
  exit: () => void;
}) {
  const [data, set] = useState(initial),
    [tab, go] = useState(0),
    [id, pick] = useState(initial.pending[0]?.case_id || "AG-104"),
    [result, show] = useState<Reply | null>(null),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [filter, search] = useState(""),
    [detail, inspect] = useState<Item | null>(null),
    [pending, confirmReview] = useState<{ r: Pending; action: string } | null>(
      null,
    ),
    [updated, stamp] = useState(new Date()),
    [stale, offline] = useState(false),
    [loading, spin] = useState(false);
  const generation = useRef(0);
  const polling = useRef<AbortController | null>(null);
  const [collapsed, collapse] = useState(false);
  const [menu, setMenu] = useState(false),
    [picker, setPicker] = useState(false),
    [toolSheet, setToolSheet] = useState(false);
  const [scope, limit] = useState("");
  const [help, tips] = useState(false);

  const refresh = useCallback(async () => {
    const n = ++generation.current;
    polling.current?.abort();
    const control = new AbortController();
    polling.current = control;
    spin(true);
    try {
      const next = await api(token, "console", {}, control.signal);
      if (n === generation.current) {
        set(next);
        stamp(new Date());
        offline(false);
      }
    } catch (e) {
      if (n === generation.current) {
        if (e instanceof ApiError && e.status === 401) exit();
        else offline(true);
      }
    } finally {
      if (n === generation.current) spin(false);
    }
  }, [token, exit]);
  useEffect(() => {
    const t = setInterval(refresh, 8000);
    return () => {
      clearInterval(t);
      polling.current?.abort();
      generation.current++;
    };
  }, [refresh]);
  async function run(path: string, body?: object) {
    lock(true);
    show(null);
    warn("");
    try {
      const reply = await api(token, path, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      show(reply);
      await refresh();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return exit();
      warn(
        e instanceof ApiError
          ? e.status === 409
            ? "This request is no longer pending. The queue has been refreshed."
            : e.message
          : "Connection lost. Refresh to check the outcome.",
      );
      await refresh();
    } finally {
      lock(false);
    }
  }
  function navigate(i: number, query = "") {
    if (busy) return;
    go(i);
    setOnlyCase(initial.role !== "reviewer");
    limit("");
    setMenu(false);
    show(null);
    warn("");
    search(query);
    inspect(null);
  }
  const reviewer = data.role === "reviewer";
  const exact = tab === 2 && /^[0-9a-f-]{36}$/i.test(filter);
  const filtered = exact
    ? data.events.filter((e) => e.request_id === filter.toLowerCase())
    : data.events.filter(
        (e) =>
          tab !== 2 ||
          [
            e.actor,
            e.tool,
            e.case_id,
            e.reason,
            e.outcome,
            labels[e.outcome],
            e.request_id,
            ...e.tags,
          ]
            .join(" ")
            .toLowerCase()
            .includes(filter.trim().toLowerCase()),
      );
  const queue = data.pending.length;
  const events = filtered.filter((e) => !scope || e.outcome === scope);
  const [onlyCase, setOnlyCase] = useState(!reviewer);
  const status = (k: string) => caseState(data, k);
  const current = data.pending.find((r) => r.case_id === id);
  const shown =
    tab === 0 && onlyCase ? events.filter((e) => e.case_id === id) : events;
  function changeCase(k: string) {
    if (busy) return;
    pick(k);
    setPicker(false);
    setToolSheet(false);
    show(null);
    warn("");
    setMenu(false);
  }
  const feedback = result && (
    <div aria-live="polite" className={"reply " + result.outcome}>
      <div>
        <b>{labels[result.outcome]}</b>{" "}
        {result.reason !== "permitted" && (
          <span>{result.reason.replaceAll("_", " ")}</span>
        )}
      </div>
      {result.result && <p>{Object.values(result.result).join(" · ")}</p>}
      <button className="link" onClick={() => navigate(2, result.request_id)}>
        View record
      </button>
    </div>
  );
  const decisionButtons = (r: Pending) => (
    <div className="actions">
      {["Reject", "Approve"].map((action) => (
        <button
          className={action === "Approve" ? "primary" : "secondary"}
          key={action}
          disabled={busy}
          onClick={() => confirmReview({ action, r })}
        >
          {action}
        </button>
      ))}
    </div>
  );
  const nav = (
    <nav aria-label="Workspace">
      {tabs.map((t, i) => (
        <button
          key={t}
          aria-current={i === tab ? "page" : undefined}
          aria-label={i === 0 ? "Cases" : t}
          onClick={() =>
            i === 0 &&
            tab === 0 &&
            window.matchMedia("(max-width:800px)").matches
              ? setPicker(true)
              : navigate(i)
          }
        >
          {i === 0 ? "Cases" : t}
        </button>
      ))}
    </nav>
  );
  const account = (
    <div className="profile">
      <div>
        <b>{data.actor[0].toUpperCase() + data.actor.slice(1)}</b>
        <small>{data.role}</small>
      </div>
      <button onClick={exit}>Sign out</button>
    </div>
  );
  const caseList = (
    <CaseList
      data={data}
      id={id}
      busy={busy}
      select={(k) => {
        navigate(0);
        changeCase(k);
      }}
    />
  );
  const toolForm = (
    <CaseTools
      key={id}
      id={id}
      busy={busy}
      clear={() => show(null)}
      submit={(body) => {
        setToolSheet(false);
        run("calls", body);
      }}
    />
  );
  const views = (
    <div className="shortcuts">
      <h3>Audit views</h3>
      {(
        [
          ["deny", "Blocked calls"],
          ["review", "Review requests"],
          ["approved", "Approved requests"],
        ] as const
      ).map(([key, title]) => (
        <button
          key={key}
          aria-pressed={tab === 2 && scope === key}
          onClick={() => {
            if (!busy) {
              navigate(2);
              limit(key);
            }
          }}
        >
          {title}
        </button>
      ))}
    </div>
  );
  const rail = (
    <aside>
      <div className="railheading">
        <h2>Case index</h2>
        <button
          className="desktopbtn"
          aria-label="Toggle sidebar"
          title="Collapse index"
          onClick={() => collapse(true)}
        >
          <PanelLeft />
        </button>
      </div>
      {caseList}
      {views}
      <div className="utilities">
        <button
          onClick={() => {
            tips(true);
            setMenu(false);
          }}
        >
          Access guide
        </button>
        <button
          onClick={refresh}
          title={"Last sync " + clock(updated)}
          aria-label="Refresh"
        >
          <RefreshCw className={loading ? "spin" : ""} />
          {stale ? "Retry connection" : "Synced " + clock(updated).slice(0, 5)}
        </button>
      </div>
    </aside>
  );
  const activity = (
    <section className="history">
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
    </section>
  );
  return (
    <div className={"workspace " + (collapsed ? "fold " : "")}>
      <header className="mast">
        <div className="frame">
          <Brand />
          {nav}
          {account}
          <button
            className="mobilebtn"
            aria-label="Open menu"
            onClick={() => setMenu(true)}
          >
            {data.actor[0].toUpperCase() + data.actor.slice(1)} · {data.role}
          </button>
        </div>
      </header>
      {menu && (
        <Modal title="Account" close={() => setMenu(false)}>
          {account}
          <button
            className="guide"
            onClick={() => {
              setMenu(false);
              tips(true);
            }}
          >
            Access guide
          </button>
          <button
            className="secondary"
            onClick={() => {
              refresh();
              setMenu(false);
            }}
          >
            Refresh
          </button>
        </Modal>
      )}
      {picker && (
        <Modal title="Switch case" close={() => setPicker(false)}>
          {caseList}
        </Modal>
      )}
      {toolSheet && (
        <Modal title="Case tools" close={() => setToolSheet(false)}>
          {toolForm}
        </Modal>
      )}
      <div className="frame desk">
        {!collapsed && <div className="leftrail">{rail}</div>}
        <main className="paper">
          {collapsed && (
            <button
              className="desktopbtn restore"
              aria-label="Toggle sidebar"
              onClick={() => collapse(false)}
            >
              <PanelLeft />
              Show index
            </button>
          )}
          {stale && (
            <p role="alert">
              Connection lost. Showing the last snapshot.{" "}
              <button onClick={refresh}>Retry</button>
            </p>
          )}
          {error && (
            <div className="bar alert-row" role="alert">
              {error}
              <button aria-label="Dismiss message" onClick={() => warn("")}>
                <X />
              </button>
            </div>
          )}
          {tab !== 0 && (
            <div className="heading">
              <h1>{tabs[tab]}</h1>
              <p>
                {
                  [
                    "",
                    "Requests expire ten minutes after submission.",
                    "Select a record to inspect the decision.",
                    "Permissions for the " + data.role + " role.",
                  ][tab]
                }
              </p>
            </div>
          )}
          {tab === 0 && (
            <>
              <h1 className="sr">Overview</h1>
              <section className="inspector">
                <div className="folio" key={id}>
                  <code>{id}</code> <Badge value={status(id)} />
                  <h2>{data.cases[id]}</h2>
                </div>
                <div className="phoneActions">
                  <button className="primary" onClick={() => setPicker(true)}>
                    Switch case
                  </button>
                  {!reviewer && (
                    <button
                      className="secondary"
                      onClick={() => setToolSheet(true)}
                    >
                      Case tools
                    </button>
                  )}
                </div>
                {reviewer ? (
                  <div className="decisionbar">
                    <div>
                      {current ? (
                        <>
                          <b>
                            {current.actor[0].toUpperCase() +
                              current.actor.slice(1)}{" "}
                            requested escalation
                          </b>
                          <p>Decision due by {clock(current.expires)}</p>
                        </>
                      ) : (
                        <>
                          <b>
                            {status(id) === "escalated"
                              ? "Escalation approved"
                              : "No pending request"}
                          </b>
                          <p>
                            {queue
                              ? queue + " awaiting review elsewhere."
                              : "All caught up."}
                          </p>
                        </>
                      )}
                    </div>
                    {current && decisionButtons(current)}
                    <button className="link" onClick={() => navigate(1)}>
                      View approvals
                    </button>
                  </div>
                ) : (
                  <div className="desktopTools">{toolForm}</div>
                )}
                {feedback}
              </section>
              {activity}
            </>
          )}
          {tab === 1 && (
            <section className="approvals">
              <div className="flowtitle bar">
                <h2>Pending requests</h2>
                <span>{queue}</span>
              </div>
              {!queue && (
                <div className="empty">
                  <Inbox />
                  <b>Queue clear</b>
                  <p>No escalations are waiting for review.</p>
                </div>
              )}
              {data.pending.map((r) => (
                <div className="row" key={r.id}>
                  <span className="caseicon">
                    <Clock3 />
                  </span>
                  <div>
                    <b>{data.cases[r.case_id]}</b>
                    <small>
                      {r.case_id} · Requested by {r.actor}
                    </small>
                  </div>
                  <time>Expires {clock(r.expires)}</time>
                  {reviewer && decisionButtons(r)}
                </div>
              ))}
              {feedback}
            </section>
          )}
          {tab === 2 && activity}
          {tab === 3 && (
            <section className="policy">
              <div className="flowtitle bar">
                <h2>Tool permissions</h2>
                <code>Policy v{data.version}</code>
              </div>
              {Object.entries(tools).map(([t, name]) => (
                <div className="row" key={t}>
                  <div>
                    <b>{name}</b>
                    <small>{prompts[t]}</small>
                  </div>
                  <code>{t}</code>
                  <Badge
                    value={
                      data.permissions[t] === "review"
                        ? "Review required"
                        : data.permissions[t] || "deny"
                    }
                  />
                </div>
              ))}
              <p>
                Unlisted tools are denied by default. Only a reviewer can
                resolve an escalation.
              </p>
            </section>
          )}
        </main>
      </div>{" "}
      {help && (
        <Modal title="Access guide" close={() => tips(false)}>
          <Instructions />
        </Modal>
      )}
      {detail && (
        <Modal title="Event details" close={() => inspect(null)}>
          <section className="detail-panel" aria-label="Audit event details">
            <dl>
              {Object.entries({
                Decision: labels[detail.outcome],
                Time: day(detail.at) + " · " + clock(detail.at),
                Actor: detail.actor,
                Tool: detail.tool,
                Case: detail.case_id,
                Reason: detail.reason.replaceAll("_", " "),
                Masks: detail.tags.join(", ") || "None",
                "Pre-insert handler time":
                  detail.actor === "system"
                    ? "Not measured"
                    : detail.elapsed_us + " µs",
                Reference: detail.request_id,
              }).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p>{companionStatus(detail, data.events, data.pending)}</p>
            <button
              className="primary"
              onClick={() => navigate(2, detail.request_id)}
            >
              Filter exact reference
              <ArrowRight />
            </button>
          </section>
        </Modal>
      )}
      {pending && (
        <Modal
          title={pending.action + " escalation?"}
          close={() => confirmReview(null)}
        >
          <p>
            {pending.r.actor} requested an escalation for {pending.r.case_id} ·{" "}
            {data.cases[pending.r.case_id]}.
          </p>
          <code>
            Local case only · Expires {clock(pending.r.expires)}
            <br />
            {pending.r.id}
          </code>
          <div className="actions">
            <button className="secondary" onClick={() => confirmReview(null)}>
              Cancel
            </button>
            <button
              className="primary"
              onClick={() => {
                confirmReview(null);
                run(
                  "reviews/" +
                    pending.r.id +
                    "/" +
                    pending.action.toLowerCase(),
                );
              }}
            >
              Confirm {pending.action === "Approve" ? "approval" : "rejection"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
