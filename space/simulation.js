// Static Space only. No network, credential storage or server authorization.
function simulation(policy, now = Date.now) {
  let session, expires, events, head, pending, escalated;
  const ttl = 600;
  async function digest(previous, event) {
    const input = new TextEncoder().encode(JSON.stringify([previous, event]));
    const hash = await crypto.subtle.digest("SHA-256", input);
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
  }
  function clear() {
    session = pending = null;
    expires = 0;
    head = "";
    events = [];
    escalated = false;
  }
  async function run(action, token) {
    if (!action) {
      clear();
      session = crypto.randomUUID();
      expires = now() + ttl * 1000;
      return {token:session, ttl};
    }
    if (!session || now() >= expires || session !== token) throw Error("Session expired");
    if (action === "audit") {
      let tip = "";
      for (const event of events) tip = await digest(tip, event);
      return {result:{outcome:tip === head ? "intact" : "invalid", count:events.length},events:[...events].reverse()};
    }
    const choices = {
      read:["atlas","case.read"], deny:["atlas","case.escalate"],
      preview:["nova","note.preview"], request:["nova","case.escalate"],
      approve:["rhea","case.escalate"], reject:["rhea","case.escalate"]
    };
    if (!Object.hasOwn(choices,action)) throw Error("Unknown action");
    const [actor,tool] = choices[action];
    const grants = policy.roles[policy.principals[actor]];
    let request_id = crypto.randomUUID();
    let outcome = grants[tool] || "deny";
    let reason = outcome === "deny" ? "role_blocked" : "permitted";
    const result = {};
    if (action === "approve" || action === "reject") {
      if (!grants.resolve || !pending) throw Error("Request a review first");
      request_id = pending;
      pending = null;
      escalated = action === "approve";
      outcome = escalated ? "approved" : "rejected";
      reason = "reviewer_" + outcome;
    } else if (outcome === "review") {
      if (pending || escalated) {
        outcome = "deny";
        reason = pending ? "already_pending" : "already_escalated";
      } else {
        pending = request_id;
        reason = "human_required";
      }
    } else if (outcome === "allow") {
      if (action === "read") result.status = escalated ? "escalated" : "open";
      if (action === "preview") result.preview = policy.sample;
    }
    const event = {at:new Date(now()).toISOString(),actor,tool,request_id,outcome,reason,case_id:"AG-205"};
    const next = await digest(head,event);
    if (!session || now() >= expires) throw Error("Session expired");
    head = next;
    events.push(event);
    return {result:{outcome,reason,result},events:[...events].reverse()};
  }
  return {run,clear};
}
