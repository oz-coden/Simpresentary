import assert from "node:assert/strict";
import { test } from "node:test";
import { hash, replayLogLines } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { Authority } from "../../packages/session/authority.mjs";
import { displayAt } from "../../packages/session/projection.mjs";
import { Clock, decode, Ledger, Replica } from "../../packages/session/protocol.mjs";
import { loadDirectory } from "../../packages/tools/dist/index.js";

const { project } = await loadDirectory("examples/phase3");
function setup(project) {
  let time = 100;
  const a = new Authority(project, () => time);
  const send = (op, choice = "", role = "presenter") =>
    a.command(
      { op, choice, epoch: a.runtime.sessionInfo().epoch, visit: a.runtime.status().visitUid },
      role,
    );
  const advance = (delta) => {
    time += delta;
    a.advance();
  };
  send("start");
  return { a, send, advance };
}
const scheduled = (n, fault = false) =>
  compileProject({
    schemaVersion: 1,
    projectId: "timing",
    entryStateId: "a",
    events: [
      { id: "tick", fields: {} },
      { id: "fail", fields: {} },
    ],
    variables: [{ id: "n", type: "number", initial: 0 }],
    states: [
      { id: "a", transitions: [{ id: "start", event: "next", target: "b" }] },
      {
        id: "b",
        entry: Array.from({ length: n }, (_, i) => ({
          op: "schedule",
          id: "q" + i,
          domain: "content",
          scope: "State",
          delayUs: 17,
          event: { type: fault && i === n - 1 ? "fail" : "tick", payload: {} },
        })),
        on: [
          { event: "tick", actions: [{ op: "increment", variable: "n", by: 1 }] },
          {
            event: "fail",
            actions: [
              { op: "increment", variable: "n", by: 9 },
              { op: "assert", guard: { op: "not", arg: { op: "true" } } },
            ],
          },
        ],
      },
    ],
  });
test("C01 C06 single order, stale concurrent Next, epoch after Back, checkpoint & full log", () => {
  const { a, send, advance } = setup(project);
  const old = { epoch: 0, visit: "v1", op: "next", choice: "" };
  assert.equal(a.command(old, "remote").rootSeq, 1);
  assert.equal(a.command(old, "presenter").status, "stale");
  advance(2300000);
  assert.equal(send("back", "Reverse").rootSeq, 2);
  assert.equal(a.command(old, "remote").status, "stale");
  assert.equal(send("branch", "unknown").status, "denied");
  const cp = a.checkpoint();
  const restored = new Authority(project, () => 0, { checkpoint: cp });
  assert.deepEqual(restored.runtime.snapshot(), cp.snapshot);
  assert.equal(restored.running, false);
  cp.lines.pop();
  assert.throws(() => new Authority(project, () => 0, { checkpoint: cp }));
});
for (const op of ["pause-content", "back", "emergency-stop"])
  test("C12 committed rescue before pending " + op, () => {
    const p = scheduled(34);
    const { a, send, advance } = setup(p);
    send("next");
    advance(101);
    assert.ok(a.driver.backlog);
    assert.equal(a.projectRoles().presenter.candidate, "未確定");
    assert.equal(send("next").status, "busy");
    assert.equal(a.runtime.snapshot().state.content.variables.n, 32);
    const result = send(op, op === "back" ? "Instant" : "", "remote");
    assert.equal(result.atCommitted, true);
    assert.equal(result.t, 17);
    assert.equal(result.commitSeq, 35);
    assert.equal(result.rootSeq, 2);
    assert.equal(a.runtime.snapshot().state.content.variables.n, op === "back" ? 0 : 32);
    assert.equal(a.runtime.snapshot().state.content.timers.length, op === "back" ? 0 : 2);
    assert.equal(a.running, op !== "emergency-stop");
    assert.equal(replayLogLines(p, a.checkpoint().lines).stateHash(), a.runtime.stateHash());
  });
test("C12 failed transaction never retried implicitly, prior prefix survives, rescue then explicit recovery", () => {
  const p = scheduled(4, true);
  const { a, send, advance } = setup(p);
  send("next");
  advance(200);
  const before = a.runtime.snapshot();
  assert.equal(before.state.content.variables.n, 3);
  assert.equal(before.state.t, 17);
  assert.equal(a.driver.failure.code, "action.assert");
  for (let i = 0; i < 50; i++) advance(200);
  assert.deepEqual(before, a.runtime.snapshot());
  assert.equal(send("start").status, "busy");
  assert.equal(send("recover").status, "failed");
  assert.equal(send("back", "Instant").atCommitted, true);
  assert.equal(send("recover").status, "executed");
  advance(1);
  assert.ok(a.running);
  assert.equal(a.runtime.status().stateId, "a");
  assert.equal(replayLogLines(p, a.checkpoint().lines).stateHash(), a.runtime.stateHash());
});
test("C12 ordinary yields drain all boundaries, host stop differs from content pause", () => {
  const { a, send, advance } = setup(scheduled(98));
  send("next");
  for (let i = 0; i < 4; i++) advance(50);
  assert.equal(a.runtime.snapshot().state.content.variables.n, 98);
  assert.equal(a.driver.backlog, false);
  send("pause-content");
  advance(100);
  assert.equal(a.runtime.status().sessionUs, 300);
  assert.equal(a.runtime.status().contentUs, 200);
  send("stop");
  advance(100);
  assert.equal(a.runtime.status().sessionUs, 300);
});
test("C11 local sampling does not write state, exact same overlay and camera for both views", () => {
  for (const mode of ["Instant", "Reverse", "custom:glide"]) {
    const { a, send, advance } = setup(project);
    send("next");
    advance(750000);
    send("back", mode);
    const s = a.projectRoles();
    const before = a.runtime.stateHash();
    const projectView = { definition: a.scene.definition };
    for (const elapsed of [0, 13, 6341, 250000, 799999]) {
      const left = displayAt(projectView, s.audience, elapsed);
      const right = displayAt(projectView, s.presenter, elapsed);
      assert.deepEqual(left, right);
      assert.deepEqual(left.camera, a.controller.frame(s.audience.t + elapsed).camera);
    }
    assert.equal(a.runtime.stateHash(), before);
  }
});
test("C07 C09 bounded idempotence and gaps", () => {
  let executions = 0;
  const ledger = new Ledger();
  const send = (id, op = "next") => ledger.apply({ id, op }, () => ({ n: ++executions }));
  assert.deepEqual(send(1), send(1));
  assert.equal(send(1, "back").status, "conflict");
  assert.equal(send(3).status, "gap");
  for (let i = 2; i <= 200; i++) send(i);
  assert.equal(send(1).status, "expired");
  assert.equal(executions, 200);
});
test("C10 resync on corruption or gap, ignore old epochs, reordered and duplicate updates", () => {
  const replica = new Replica();
  const msg = (seq, type = "update", epoch = 0, visit = "v2") => {
    const state = { epoch, visit, t: seq, c: seq };
    return { state, type, seq, digest: hash(state) };
  };
  for (const [m, r] of [
    [msg(2, "snapshot"), "applied"],
    [msg(1, "snapshot"), "old"],
    [msg(2), "old"],
    [msg(3, "update", 0, "v1"), "old"],
    [msg(4), "resync"],
    [msg(3), "resync"],
    [msg(5, "snapshot", 1, "v1"), "applied"],
    [msg(6), "old"],
    [{ ...msg(6, "update", 1), digest: "bad" }, "resync"],
  ])
    assert.equal(replica.accept(m), r);
  assert.equal(replica.seq, 5);
});
test("C11 prefer low RTT, freeze after two seconds, large correction and pause", () => {
  const c = new Clock();
  c.sample(1000, 3010, 3011, 1021);
  c.sample(2000, 6000, 6001, 8001);
  assert.equal(c.offset, 2000);
  assert.equal(c.delta({ running: true, anchor: 100 }, 4000000), 2000000);
  c.sample(1000, 300010, 300011, 1021);
  assert.equal(c.offset, 299000);
  assert.equal(c.delta({ running: false }, 4000000), 0);
});
test("C07 strict parsing, no client clocks or rescue mode", () => {
  const m = {
    type: "command",
    session: "s",
    connection: "c",
    v: 1,
    epoch: 0,
    visit: "v1",
    id: 1,
    op: "next",
    choice: "",
  };
  for (const change of [
    { v: 2 },
    { op: "animation.complete" },
    { atCommitted: true },
    { t: 1 },
    { id: 1.5 },
    { visit: 3 },
    { epoch: -1 },
    { choice: "foo" },
    { role: "presenter" },
  ])
    assert.throws(() => decode(JSON.stringify({ ...m, ...change })));
  assert.throws(() => decode(JSON.stringify(m).replace("{", '{"v":1,')));
});
test("C08 access classification and canary exclusion through notes-only transition", () => {
  const canary = "PRIVATE-SECRET";
  const doc = {
    schemaVersion: 1,
    projectId: "roles",
    entryStateId: "a",
    notes: [{ id: "n", script: canary }],
    objects: [
      { id: "hidden", kind: "text", access: "presenter", base: { text: canary } },
      { id: "title", kind: "shape" },
    ],
    states: [{ id: "a", on: [{ event: "next", actions: [{ op: "notes", id: "n" }] }] }],
  };
  const { a, send } = setup(compileProject(doc));
  send("next");
  const roles = a.projectRoles();
  assert.ok(!JSON.stringify([roles.audience, a.scene.definition]).includes(canary));
  assert.equal(roles.remote.note.script, canary);
  assert.equal(roles.presenter.note.script, canary);
  assert.equal(roles.remote.visit, "v1");
  doc.variables = [{ id: "x", type: "string", access: "presenter", initial: canary }];
  doc.states[0].entry = [
    { op: "set-object", id: "title", property: "text", value: { variable: "x" } },
  ];
  assert.throws(() => compileProject(doc), { code: "access.variable" });
});

test("C08 private font, graph and variable aliases cannot enter public content", () => {
  const hidden = { ...project.definition.assets[0], access: "presenter" };
  const doc = {
    schemaVersion: 1,
    projectId: "private",
    entryStateId: "a",
    states: [{ id: "a" }],
    objects: [{ id: "label", kind: "text", base: { text: "abc" }, paint: { fontId: hidden.id } }],
    assets: [hidden],
  };
  assert.throws(() => compileProject(doc), { code: "access.asset" });
  delete doc.objects[0].paint;
  const a = setup(compileProject(doc)).a;
  assert.deepEqual(a.scene.definition.assets, []);
  doc.objects.push({ id: "private-group", kind: "group", access: "presenter" });
  doc.objects[0].parentId = "private-group";
  assert.throws(() => compileProject(doc), { code: "access.graph" });
  delete doc.objects[0].parentId;
  doc.variables = [
    { id: "x", type: "number", initial: 3, access: "presenter" },
    { id: "y", type: "number", initial: 1 },
  ];
  doc.states[0].entry = [{ op: "set", variable: "y", value: { variable: "x" } }];
  assert.throws(() => compileProject(doc), { code: "access.variable" });
});
