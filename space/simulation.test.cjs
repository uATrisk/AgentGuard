const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const source = fs.readFileSync(__dirname + "/simulation.js","utf8");
const make = vm.runInNewContext(source + "\nsimulation", {crypto:require("node:crypto").webcrypto,TextEncoder});
test("temporary guest, role separation, correlated decision, verification and expiry", async () => {
  let now = 0;
  const demo = make({principals:{atlas:"reader",nova:"operator",rhea:"reviewer"},
    roles:{reader:{},operator:{"case.escalate":"review"},reviewer:{resolve:true}}},() => now);
  const {token} = await demo.run();
  const act = action => demo.run(action,token);
  await assert.rejects(demo.run("read","wrong"));
  assert.equal((await act("deny")).result.outcome,"deny");
  const id = (await act("request")).events[0].request_id;
  assert.equal((await act("request")).result.reason,"already_pending");
  const approved = await act("approve");
  assert.equal(approved.events[0].request_id,id);
  assert.equal((await act("audit")).result.outcome,"intact");
  approved.events[0].actor = "modified";
  assert.equal((await act("audit")).result.outcome,"invalid");
  now = 600000;
  await assert.rejects(act("read"));
  const fresh = await demo.run();
  assert.equal((await demo.run("audit",fresh.token)).events.length,0);
  await assert.rejects(act("read"));
});
