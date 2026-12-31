"use client";
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  LogOut,
  RefreshCw,
  Search,
  X,
  Clock3,
  Eye,
  EyeOff,
  KeyRound,
  CircleHelp,
  PanelLeft,
  Inbox,
  History,
  Menu,
  CircleCheck,
  Filter,
  CircleX,
} from "lucide-react";
type Item = {
  at: string;
  seq: number;
  actor: string;
  tool: string;
  case_id: string;
  outcome: string;
  reason: string;
  tags: string[];
  request_id: string;
  elapsed_us: number;
};

type PendingReview = {
  id: string;
  actor: string;
  case_id: string;
  expires: string;
};

type Data = {
  actor: string;
  role: string;
  version: string;
  events: Item[];
  pending: PendingReview[];
  cases: Record<string, string>;
  escalated: string[];
  permissions: Record<string, string>;
};

type Reply = {
  outcome: string;
  reason: string;
  tags: string[];
  result?: Record<string, string>;
  request_id: string;
};

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const names: Record<string, string> = {
  "case.read": "Read case",
  "note.preview": "Redact note",
  "case.escalate": "Escalate case",
};

const demo = "Email alex@example.test about card 4242 4242 4242 4242";

async function api(
  token: string,
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
) {
  const timeoutSignal = AbortSignal.timeout(6000);
  const combined = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;
  const r = await fetch("/api/" + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: combined,
  });
  if (!r.ok) {
    let detail = "Request failed";
    try {
      const body = await r.json();
      if (body && typeof body.detail === "string") detail = body.detail;
    } catch {
      // Non-JSON error response
    }
    throw new ApiError(detail, r.status);
  }
  return r.json();
}

function companionStatus(
  target: Item,
  visibleEvents: Item[],
  pending: PendingReview[],
): string | null {
  if (target.tool !== "case.escalate") return null;
  if (!["review", "approved", "rejected", "expired"].includes(target.outcome)) {
    return null;
  }
  const matches = visibleEvents.filter(
    (e) => e.request_id === target.request_id,
  );
  const hasRequest = matches.some((e) => e.outcome === "review");
  const hasResolution = matches.some((e) =>
    ["approved", "rejected", "expired"].includes(e.outcome),
  );
  if (hasRequest && hasResolution) {
    return `Both request and resolution events are visible (${matches.length} linked events).`;
  }
  if (hasRequest && !hasResolution) {
    if (pending.some((p) => p.id === target.request_id)) {
      return "Companion resolution event is still pending human review.";
    }
    return "Companion resolution event is outside the visible window for this session.";
  }
  if (!hasRequest && hasResolution) {
    return "Companion request event is outside the visible window for this session.";
  }
  return null;
}

const clock = (date: string | Date) =>
  new Date(date).toLocaleTimeString("en-GB");
const day = (date: string | Date) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const labels: Record<string, string> = {
  allow: "Allowed",
  deny: "Denied",
  review: "Requested",
  pending: "Awaiting review",
  open: "Open",
  escalated: "Escalated",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired",
};
function Badge({ value }: { value: string }) {
  return <span className={"badge " + value}>{labels[value] || value}</span>;
}
function SymbolMark() {
  return (
    <svg viewBox="0 0 40 40" fill="none" className="mark" aria-hidden="true">
      <g
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M20 3 35 9V18Q35 30 20 37Q5 30 5 18V9Z" />
        <path d="M6 23 16 12 28 31M12 30 25 15 34 23M16 34l9-10 5 5" />
      </g>
    </svg>
  );
}
function Brand() {
  return (
    <div className="brand">
      <SymbolMark />
      AgentGuard
    </div>
  );
}
function Instructions() {
  const command = process.env.NEXT_PUBLIC_DOCKER === "1"
    ? "./key.sh --docker "
    : "./key.sh ";
  const [copied, copy] = useState(""),
    [error, warn] = useState(false);
  return (
    <div className="keyhelp">
      <p>
        Run one command from the AgentGuard folder. On macOS it copies the key
        for you.
      </p>
      {["nova", "atlas", "rhea"].map((a, i) => (
        <button
          type="button"
          key={a}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(command + a);
              copy(a);
              warn(false);
              setTimeout(() => copy(""), 1800);
            } catch {
              warn(true);
            }
          }}
          title="Copy command"
        >
          <span>{["Operator", "Reader", "Reviewer"][i]}</span>
          <code>{command + a}</code>
          {copied === a ? <Check /> : <Copy />}
        </button>
      ))}
      {error && <p>Clipboard unavailable. Select the command to copy it.</p>}
    </div>
  );
}
function Login({ enter }: { enter: (token: string, data: Data) => void }) {
  const [error, setError] = useState(""),
    [visible, toggle] = useState(false),
    [busy, lock] = useState(false),
    [help, tips] = useState(false);
  return (
    <main className="login">
      <section className="cover">
        <Brand />
      </section>
      <div className="door">
        <div className="signin">
          <h1>Open workspace</h1>
          <p>Use your local AgentGuard key to sign in.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const token = String(
                new FormData(e.currentTarget).get("key"),
              ).trim();
              lock(true);
              try {
                enter(token, await api(token, "console"));
              } catch {
                setError("Check the access key and your local connection.");
              } finally {
                lock(false);
              }
            }}
          >
            <label htmlFor="key">Access key</label>
            <div className="field">
              <KeyRound />
              <input
                id="key"
                name="key"
                type={visible ? "text" : "password"}
                placeholder="Enter your access key"
                required
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                aria-label={visible ? "Hide key" : "Show key"}
                onClick={() => toggle(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={busy}>
              {busy ? "Connecting…" : "Open console"}
              <ArrowRight />
            </button>
          </form>
          <button
            className="guide"
            aria-label="Access guide"
            onClick={() => tips(true)}
          >
            Get a demo key <ArrowUpRight />
          </button>
        </div>
      </div>
      {help && (
        <Modal title="Get a demo key" close={() => tips(false)}>
          <Instructions />
        </Modal>
      )}
    </main>
  );
}

const tools: Record<string, string> = {
  "case.read": "Read case",
  "case.escalate": "Escalate case",
  "note.preview": "Redact note",
};
const prompts: Record<string, string> = {
  "case.read": "Check the subject and current status of a dispute.",
  "note.preview": "Preview how the gateway masks sensitive text.",
  "case.escalate": "Request a decision from a separate reviewer.",
};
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
function Journal({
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
  const groups: Item[][] = [];
  for (const e of events) {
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
        const decision = (
          <>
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
                      {e.case_id} &nbsp; / &nbsp; {e.tool} &nbsp; / &nbsp;{" "}
                      {e.request_id.slice(0, 8)}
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
export default function Page() {
  const [session, set] = useState<{ token: string; data: Data } | null>(null);
  const exit = useCallback(() => set(null), []);
  return session ? (
    <Console token={session.token} initial={session.data} exit={exit} />
  ) : (
    <Login enter={(token, data) => set({ token, data })} />
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    const trigger = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="modal-title"
    >
      <div className="bar">
        <h2 id="modal-title">{title}</h2>
        <button
          className="icon"
          onClick={close}
          aria-label={
            title === "Event details" ? "Close event details" : "Close"
          }
        >
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
const tabs = ["Overview", "Approvals", "Audit trail", "Policy"];
type Pending = Data["pending"][number];
function Console({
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
    [tool, choose] = useState("case.read"),
    [id, pick] = useState(initial.pending[0]?.case_id || "AG-104"),
    [note, edit] = useState(demo),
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
  useEffect(() => {
    function close(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(false);
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const generation = useRef(0);
  const polling = useRef<AbortController | null>(null);
  const [collapsed, collapse] = useState(false);
  const [menu, setMenu] = useState(false);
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
    setOnlyCase(false);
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
  const [onlyCase, setOnlyCase] = useState(false);
  const cases = Object.entries(data.cases);
  const status = (k: string) =>
    data.escalated.includes(k)
      ? "escalated"
      : data.pending.some((r) => r.case_id === k)
        ? "pending"
        : "open";
  const current = data.pending.find((r) => r.case_id === id);
  const shown =
    tab === 0 && onlyCase ? events.filter((e) => e.case_id === id) : events;
  function changeCase(k: string) {
    if (busy) return;
    pick(k);
    show(null);
    warn("");
    setMenu(false);
  }
  const feedback = result && (
    <div aria-live="polite" className="reply">
      <div>
        <b>{labels[result.outcome]}</b>{" "}
        {result.reason !== "permitted" && (
          <span>{result.reason.replaceAll("_", " ")}</span>
        )}
      </div>
      {result.result && <p>{Object.values(result.result).join(" · ")}</p>}
      <button className="link" onClick={() => navigate(2, result.request_id)}>
        View record <ArrowUpRight />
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
          aria-label={t}
          onClick={() => navigate(i)}
        >
          {t}
          {i === 1 && queue > 0 && <em>{queue}</em>}
        </button>
      ))}
    </nav>
  );
  const account = (
    <div className="profile">
      <div className="initial">{data.actor[0].toUpperCase()}</div>
      <div>
        <b>{data.actor[0].toUpperCase() + data.actor.slice(1)}</b>
        <small>{data.role}</small>
      </div>
      <button aria-label="Sign out" title="Sign out" onClick={exit}>
        <LogOut />
      </button>
    </div>
  );
  const art = (key: string) => ({
    backgroundImage: "url(/AG-" + key.slice(3) + ".webp)",
  });
  const views = (
    <div className="shortcuts">
      <h3>Audit views</h3>
      {(
        [
          ["deny", "Blocked calls", CircleX],
          ["review", "Review requests", Clock3],
          ["approved", "Approved requests", CircleCheck],
        ] as const
      ).map(([key, title, Icon]) => (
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
          <Icon />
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
      <div className="casebox">
        {cases.map(([k, v]) => (
          <button
            key={k}
            className={"case " + (k === id ? "chosen" : "")}
            disabled={busy}
            aria-pressed={k === id}
            onClick={() => {
              navigate(0);
              changeCase(k);
            }}
          >
            <span className="thumb" style={art(k)} />
            <span>
              <b>{v}</b>
              <small>{k}</small>
            </span>
            <span className="sr">{labels[status(k)]}</span>
            {status(k) === "escalated" && (
              <Check className="escalated" aria-label="Escalated" />
            )}
            {status(k) === "pending" && <Clock3 aria-label="Awaiting review" />}
          </button>
        ))}
      </div>
      {views}
      <div className="utilities">
        <button
          onClick={() => {
            tips(true);
            setMenu(false);
          }}
        >
          <CircleHelp />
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
        <h2>{tab === 2 ? "Events" : "Activity"}</h2>
        {tab === 0 ? (
          <button
            className="link"
            onClick={() => navigate(2, onlyCase ? id : "")}
          >
            Full audit <ArrowRight />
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
            <Menu />
          </button>
        </div>
      </header>
      {menu && (
        <div className="mobiletray">
          <button
            className="scrim"
            onClick={() => setMenu(false)}
            aria-label="Close menu"
          />
          <div className="draw">
            <div className="bar">
              <Brand />
              <button onClick={() => setMenu(false)} aria-label="Dismiss">
                <X />
              </button>
            </div>
            {nav}
            {rail}
            {account}
          </div>
        </div>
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
            <p role="alert">Connection lost. Showing the last snapshot.</p>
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
              <div className="compactPicker">
                <label>
                  Case
                  <select
                    value={id}
                    disabled={busy}
                    onChange={(e) => changeCase(e.target.value)}
                  >
                    {cases.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v} · {k}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <section className="inspector">
                <div className="folio" style={art(id)} key={id}>
                  <div className="serial">Dispute &nbsp; / &nbsp; {id}</div>
                  <h2>{data.cases[id]}</h2>
                  <Badge value={status(id)} />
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
                      View approvals <ArrowUpRight />
                    </button>
                  </div>
                ) : (
                  <form
                    className="toolform"
                    onSubmit={(e) => {
                      e.preventDefault();
                      run("calls", {
                        tool,
                        case_id: id,
                        ...(tool === "note.preview" ? { note } : {}),
                      });
                    }}
                  >
                    <fieldset disabled={busy}>
                      <div className="toolrow">
                        <div
                          className="toolpicker"
                          role="group"
                          aria-label="Choose a tool"
                        >
                          {Object.entries(names).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              aria-pressed={tool === key}
                              onClick={() => {
                                choose(key);
                                show(null);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <button className="primary" type="submit">
                          {busy ? "Running…" : "Run tool"}
                          <ArrowRight />
                        </button>
                      </div>
                      {tool === "note.preview" ? (
                        <label className="note">
                          Note{" "}
                          <small className="synthetic-warning">
                            Synthetic data only
                          </small>
                          <textarea
                            required
                            maxLength={500}
                            value={note}
                            onChange={(e) => {
                              edit(e.target.value);
                              show(null);
                            }}
                          />
                        </label>
                      ) : (
                        <p>{prompts[tool]}</p>
                      )}
                    </fieldset>
                  </form>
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
