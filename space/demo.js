const select = id => document.getElementById(id);
let token = "", deadline = 0, busy = false;
function controls() {
  select("start").disabled = busy || !!token;
  document.querySelectorAll("fieldset,[data-action]").forEach(el => {
    el.disabled = busy || !token;
  });
}
function reset() {
  demo.clear();
  token = "";
  select("events").replaceChildren();
  select("result").textContent = "Session expired. Start a new workspace.";
  select("timer").textContent = "Expired";
  controls();
}
setInterval(() => {
  if (!token) return;
  const left = Math.ceil((deadline - Date.now()) / 1000);
  if (left <= 0) return reset();
  select("timer").textContent = "Resets in " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2,"0");
}, 500);
async function send(action) {
  if (busy) return;
  busy = true;
  controls();
  try {
    const data = await demo.run(action, token);
    if (!data) return;
    if (!action) {
      token = data.token;
      deadline = Date.now() + data.ttl * 1000;
      select("result").textContent = "Ready. Try an escalation as Atlas.";
      return;
    }
    if (!token) return;
    const r = data.result;
    select("result").textContent = [r.outcome.toUpperCase(), r.reason?.replaceAll("_"," "), r.result?.preview, r.result?.status, r.count == null ? "" : r.count + " events"].filter(Boolean).join(" · ");
    select("events").replaceChildren(...data.events.map(e => {
      const li = document.createElement("li");
      li.textContent = [e.actor, e.tool, e.outcome].join(" · ");
      const ref = document.createElement("span");
      ref.textContent = e.request_id;
      li.append(ref);
      return li;
    }));
  } catch (error) {
    select("result").textContent = error.message;
  } finally {
    busy = false;
    controls();
  }
}
select("start").onclick = () => send();
document.querySelectorAll("[data-action]").forEach(b => b.onclick = () => send(b.dataset.action));
