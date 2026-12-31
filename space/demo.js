const select = (id) => document.getElementById(id);
const dialog = document.querySelector("dialog");
const tabs = [...document.querySelectorAll("[data-role]")];
const actions = [...document.querySelectorAll("[data-action]")];
let token = "",
  deadline = 0,
  busy = false,
  pending = false,
  choice = "",
  nextRole = "",
  role = "reader";
function controls() {
  select("start").disabled = busy;
  select("start").setAttribute("aria-busy", String(busy));
  for (const button of actions) {
    button.disabled =
      busy ||
      !token ||
      (["approve", "reject"].includes(button.dataset.action) && !pending);
  }
  tabs.forEach((b) => (b.disabled = busy));
  select("next").disabled = busy;
}
function view(target) {
  role = target;
  for (const tab of tabs) {
    const current = tab.dataset.role === role;
    select(tab.dataset.role).hidden = !current;
    if (current) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
  }
  select("next").hidden = true;
  select("result").textContent = "";
  select("history").hidden = !token;
  controls();
}
function reset() {
  demo.clear();
  dialog.close();
  token = "";
  pending = false;
  document.body.classList.remove("active");
  select("desk").hidden = select("history").hidden = true;
  select("intro").hidden = false;
  select("events").replaceChildren();
  select("result").textContent = "Session expired. Start a new simulation.";
  select("timer").textContent = "";
  select("chain").textContent = "Not checked";
  select("start").focus();
  controls();
}
function tick() {
  if (!token) return;
  const seconds = Math.ceil((deadline - Date.now()) / 1000);
  if (seconds <= 0) return reset();
  select("timer").textContent =
    Math.floor(seconds / 60) +
    ":" +
    String(seconds % 60).padStart(2, "0") +
    " left";
}
setInterval(tick, 500);
const names = {
  "case.read": "Case read",
  "note.preview": "Note preview",
  "case.escalate": "Escalation",
};
function historyRows(events) {
  select("empty").hidden = events.length !== 0;
  select("events").replaceChildren(
    ...events.map((e) => {
      const li = document.createElement("li"),
        details = document.createElement("details"),
        summary = document.createElement("summary"),
        ref = document.createElement("code");
      const actor = e.actor[0].toUpperCase() + e.actor.slice(1);
      const decision =
        { deny: "denied", allow: "allowed", review: "requested" }[e.outcome] ||
        e.outcome;
      summary.textContent = actor + " · " + names[e.tool] + " " + decision;
      if (e.at) {
        const time = document.createElement("time");
        time.dateTime = e.at;
        time.textContent = new Date(e.at).toLocaleTimeString("en-GB");
        summary.append(time);
      }
      ref.textContent = "Reference " + e.request_id;
      details.append(summary, ref);
      li.append(details);
      return li;
    }),
  );
}
function report(action, { result: r, events }) {
  const review = events.find(
    (e) =>
      e.tool === "case.escalate" &&
      ["review", "approved", "rejected", "expired"].includes(e.outcome),
  );
  pending = review?.outcome === "review";
  select("waiting").textContent = pending
    ? "Nova requested escalation. A separate reviewer must decide before the session ends."
    : "No pending request.";
  const outcomes = {
    deny:
      "Denied. " +
      ({
        role_blocked: "This role cannot escalate the case.",
        already_pending: "A request is waiting for review.",
        already_escalated: "This case was already escalated.",
      }[r.reason] || "The policy blocked this request."),
    review: "Nova’s request is waiting for review.",
    approved: "Rhea approved the escalation.",
    rejected: "Rhea rejected the request. The case remains open.",
    expired: "The request expired.",
    allow: r.result?.preview || "Case status · " + r.result?.status,
  };
  if (action === "audit") {
    select("chain").textContent =
      ({ intact: "Chain intact", invalid: "Chain mismatch" }[r.outcome] ||
        "Verification unavailable") +
      " · " +
      r.count +
      " events";
  } else {
    select("chain").textContent = "Not checked since the latest action";
    select("result").textContent =
      outcomes[r.outcome] || "Unexpected response. Check the history.";
  }
  nextRole =
    action === "deny"
      ? "operator"
      : r.outcome === "review"
        ? "reviewer"
        : ["approved", "rejected"].includes(r.outcome)
          ? "audit"
          : "";
  select("next").textContent =
    {
      operator: "Continue as Nova",
      reviewer: "Review as Rhea",
      audit: "See audit trail",
    }[nextRole] || "";
  select("next").hidden = !nextRole;
  historyRows(events);
}
async function send(action) {
  if (busy) return;
  busy = true;
  controls();
  select("result").textContent = action ? "Running…" : "Starting…";
  try {
    const data = await demo.run(action, token);
    if (!data) return;
    select("result").textContent = "";
    if (!action) {
      token = data.token;
      deadline = Date.now() + data.ttl * 1000;
      select("intro").hidden = true;
      select("desk").hidden = false;
      document.body.classList.add("active");
      historyRows([]);
      view("reader");
      tick();
      window.scrollTo(0, 0);
    } else if (token) report(action, data);
  } catch (error) {
    if (action === "audit")
      select("chain").textContent = "Verification unavailable";
    select("result").textContent = error.message;
  } finally {
    busy = false;
    controls();
    if (!action && token) tabs[0].focus({ preventScroll: true });
  }
}
select("start").onclick = () => send();
select("next").onclick = () => {
  view(nextRole);
  tabs.find((t) => t.dataset.role === role).focus({ preventScroll: true });
};
tabs.forEach((button) => (button.onclick = () => view(button.dataset.role)));
actions.forEach(
  (button) =>
    (button.onclick = () => {
      const action = button.dataset.action;
      if (action !== "approve" && action !== "reject") return send(action);
      choice = action;
      select("question").textContent =
        action === "approve"
          ? "Approve escalation of AG-205?"
          : "Reject escalation of AG-205?";
      select("confirm").textContent =
        action === "approve" ? "Confirm approval" : "Confirm rejection";
      dialog.returnValue = "";
      dialog.showModal();
    }),
);
dialog.onclose = () => {
  if (dialog.returnValue === "confirm" && token && pending) send(choice);
};
controls();
