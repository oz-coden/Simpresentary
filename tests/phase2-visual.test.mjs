import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { CatchUpDriver, ViewController } from "../packages/browser/dist/index.js";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

const fixture = JSON.parse(
  readFileSync(
    new URL("../docs/validation/fixtures/restore-visuals.json", import.meta.url),
    "utf8",
  ),
).cases;
const evidence = {};
function setup(edit = () => {}) {
  const d = {
    schemaVersion: 1,
    projectId: "visual",
    entryStateId: "a",
    logicalViewport: { width: 640, height: 360 },
    variables: [{ id: "n", type: "number", initial: 0 }],
    objects: [{ id: "obj", kind: "shape", base: { x: 0, y: 100, width: 50, height: 50 } }],
    events: [{ id: "remove", fields: {} }],
    animations: [
      {
        id: "f",
        targetId: "obj",
        durationUs: 1000,
        count: 1,
        scope: "State",
        fill: "hold",
        tracks: [
          {
            property: "x",
            keys: [
              { offsetUs: 0, value: 0 },
              { offsetUs: 1000, value: 100 },
            ],
          },
        ],
      },
    ],
    states: [
      { id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] },
      { id: "b", entry: [{ op: "start", id: "f" }] },
    ],
    visuals: [{ id: "custom", durationUs: 2000, targets: ["obj"] }],
  };
  edit(d);
  const p = compileProject(d),
    r = C.createRuntime(p, { seed: 9 });
  return { d, p, r, v: new ViewController(p, r) };
}
const send = (v, type, timeUs = 0, visual = { mode: "Instant" }) =>
  v.dispatch(
    { type, payload: {}, timeUs, rootSeq: v.runtime.snapshot().state.rootSeq + 1 },
    visual,
  );
const x = (v) => v.frame().nodes.find((n) => n.id === "obj").properties.x;
for (const c of fixture)
  test("Phase2 visual fixture " + c.id, () => {
    const { v, r } = setup((d) => {
      if (!c.input.finite) d.animations[0].count = null;
      if (!c.input.pure) d.states[1].entry.push({ op: "increment", variable: "n", by: 1 });
      if (!c.input.sameTargets) {
        d.objects.push({ id: "late", kind: "shape", initial: false });
        d.states[1].entry.push({ op: "create", id: "late", templateId: "obj" });
        d.visuals[0].targets = ["late"];
      }
      if (!c.input.endpointsMatch) {
        d.animations[0].scope = "Session";
        d.animations[0].historyTimePolicy = "continue";
      }
      if (!c.input.tracePresent) d.states[1].entry = [];
      if (c.id.startsWith("V11")) {
        d.animations[0].scope = "Session";
        d.states[0].entry = [{ op: "start", id: "f" }];
        d.states[1].entry = [];
        d.states[0].on = [
          { event: "animation.complete", actions: [{ op: "increment", variable: "n", by: 1 }] },
        ];
      }
    });
    send(v, "next", c.id.startsWith("V11") ? 100 : 0);
    v.advanceTo(c.id.startsWith("V11") ? 200 : 1000);
    const visual = {
      mode: c.input.mode,
      ...(c.input.mode === "Custom"
        ? { templateId: c.input.templateValid ? "custom" : "missing" }
        : {}),
    };
    if (c.expected.error) {
      assert.throws(
        () => send(v, "back", 1000, visual),
        (e) => e.code === c.expected.error,
      );
      evidence[c.id + ".error"] = { api: "ViewController.dispatch", actual: c.expected.error };
      return;
    }
    send(v, "back", c.id.startsWith("V11") ? 200 : 1000, visual);
    const s = r.snapshot(),
      actual = {
        effective: v.effectMetadata()?.mode ?? "Instant",
        logicalCommit: r.evaluate().stateId === "a" ? "immediate" : "deferred",
      };
    if ("emitLogicalComplete" in c.expected) {
      const token = v.effectMetadata()?.viewEffectId;
      const before = r.snapshot();
      if (token && !c.id.startsWith("V11")) v.complete(token);
      assert.deepEqual(r.snapshot(), before);
      actual.emitLogicalComplete = false;
    }
    if ("diagnostic" in c.expected) actual.diagnostic = v.diagnostics.at(-1)?.code;
    if (c.id.startsWith("V09")) {
      const old = v.effectMetadata()?.viewEffectId;
      send(v, "next", 1000);
      send(v, "back", 1000, { mode: "Instant" });
      actual.oldCancelled = old === undefined || !v.complete(old);
      actual.operationQueued = r.evaluate().stateId !== "a";
      actual.emitLogicalComplete = false;
    }
    if (c.id.startsWith("V11")) {
      v.advanceTo(1100);
      assert.ok(v.effectMetadata());
      assert.equal(r.snapshot().state.content.variables.n, 1);
      actual.logicalAnimationCompletion = "normal-scheduler";
    }
    for (const key of Object.keys(c.expected)) {
      assert.deepEqual(actual[key], c.expected[key], c.id + "." + key);
      evidence[c.id + "." + key] = { api: "ViewController / Runtime", actual: actual[key] };
    }
    assert.ok(s.state.rootSeq >= 2);
  });
test("B06 Reverse samples a verified finite forward trace and never changes the logical hash", () => {
  const { v, r } = setup();
  send(v, "next", 0);
  v.advanceTo(1000);
  send(v, "back", 1000, { mode: "Reverse" });
  assert.equal(v.effectMetadata().mode, "Reverse");
  assert.equal(x(v), 100);
  const hash = r.stateHash();
  v.advanceTo(1250);
  assert.equal(x(v), 75);
  v.advanceTo(1500);
  assert.equal(x(v), 50);
  assert.notEqual(r.stateHash(), hash);
  const state = r.snapshot();
  v.frame(1750);
  v.frame(1750);
  assert.deepEqual(r.snapshot(), state);
  v.advanceTo(2000);
  assert.equal(x(v), 0);
  assert.equal(v.effectMetadata(), null);
  assert.equal(r.snapshot().state.rootSeq, 2);
});
test("B06 Custom overlay progresses in Session time during Content pause and stale completion is inert", () => {
  const { v, r } = setup();
  send(v, "next");
  v.advanceTo(1000);
  send(v, "back", 1000, { mode: "Custom", templateId: "custom" });
  const token = v.effectMetadata().viewEffectId;
  send(v, "pause-content", 1000);
  const c = r.evaluate().contentUs;
  v.advanceTo(2000);
  assert.equal(r.evaluate().contentUs, c);
  assert.ok(x(v) > 0 && x(v) < 100);
  const before = r.snapshot();
  assert.equal(v.complete(token + 1), false);
  assert.deepEqual(r.snapshot(), before);
  v.advanceTo(3000);
  assert.equal(x(v), 0);
  assert.equal(v.effectMetadata(), null);
});
test("B06 Custom leaves unselected animated properties on the current logical pipeline", () => {
  const { v } = setup((d) => {
    d.objects.push({ id: "other", kind: "shape", base: { x: 0 } });
    d.animations.push({
      id: "loop",
      targetId: "other",
      durationUs: 1000,
      scope: "Session",
      tracks: [
        {
          property: "x",
          keys: [
            { offsetUs: 0, value: 0 },
            { offsetUs: 1000, value: 100 },
          ],
        },
      ],
    });
    d.states[0].entry = [{ op: "start", id: "loop" }];
  });
  send(v, "next");
  v.advanceTo(1000);
  send(v, "back", 1000, { mode: "Custom", templateId: "custom" });
  v.advanceTo(1250);
  assert.equal(v.frame().nodes.find((n) => n.id === "other").properties.x, 25);
});
test("B06 natural logical transition and target disappearance cancel active overlays", () => {
  const { v, r } = setup((d) => {
    d.states[0].on = [{ event: "remove", actions: [{ op: "remove", id: "obj" }] }];
  });
  send(v, "next");
  v.advanceTo(1000);
  send(v, "back", 1000, { mode: "Custom", templateId: "custom" });
  send(v, "remove", 1000);
  assert.equal(v.effectMetadata(), null);
  assert.equal(r.snapshot().state.content.objects.obj, undefined);
  const b = setup((d) => {
    d.animations[0].scope = "Session";
    d.animations[0].historyTimePolicy = "restore";
    d.states[0].entry = [{ op: "start", id: "f" }];
    d.states[1].entry = [];
    d.states[0].transitions.push({ id: "auto", event: "animation.complete", target: "b" });
  });
  send(b.v, "next", 100);
  send(b.v, "back", 200, { mode: "Custom", templateId: "custom" });
  b.v.advanceTo(1100);
  assert.equal(b.r.evaluate().stateId, "b");
  assert.equal(b.v.effectMetadata(), null);
});
test("B06 modes preserve the same logical Snapshot/hash under matched operations", () => {
  const hashes = [];
  for (const mode of ["Instant", "Reverse", "Custom"]) {
    const { v, r } = setup();
    send(v, "next");
    v.advanceTo(1000);
    send(v, "back", 1000, { mode, ...(mode === "Custom" ? { templateId: "custom" } : {}) });
    v.advanceTo(1300);
    v.frame();
    hashes.push(r.stateHash());
  }
  assert.equal(new Set(hashes).size, 1);
});
test("B10 catch-up preserves every boundary across frame budgets and reports unaccepted commands", () => {
  const { p, r, v } = setup((d) => {
    d.animations = [];
    d.states[1].entry = [];
    d.simulation = { stepUs: 10, actions: [{ op: "increment", variable: "n", by: 1 }] };
    d.budget = { boundaries: 40 };
  });
  const driver = new CatchUpDriver(v);
  let state = driver.advanceTo(1000);
  assert.equal(state.committedUs, 320);
  assert.equal(state.backlog, true);
  assert.throws(
    () => driver.dispatch({ type: "next", payload: {}, rootSeq: 1, timeUs: 1000 }),
    (e) => e.code === "runtime.catch-up",
  );
  assert.equal(r.snapshot().state.rootSeq, 0);
  let frames = 1;
  while (state.backlog) {
    state = driver.advanceTo(1000);
    frames++;
  }
  assert.equal(frames, 4);
  assert.equal(r.snapshot().state.content.variables.n, 100);
  assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  driver.dispatch({ type: "next", payload: {}, rootSeq: 1, timeUs: 1000 });
  assert.equal(r.evaluate().stateId, "b");
  const fine = C.createRuntime(p, { seed: 9 });
  for (let t = 10; t <= 1000; t += 10) fine.advanceTo(t);
  fine.dispatch({ type: "next", payload: {}, rootSeq: 1, timeUs: 1000 });
  assert.equal(fine.stateHash(), r.stateHash());
});
test("Phase2 visual fixture evidence saved", () => {
  writeFileSync(
    new URL("../docs/validation/phase-2-visual-fixture-results.json", import.meta.url),
    JSON.stringify(evidence, null, 2) + "\n",
  );
});
test("B06 rejected operation preserves the active display overlay and token", () => {
  const { v, r } = setup();
  send(v, "next");
  v.advanceTo(1000);
  send(v, "back", 1000, { mode: "Custom", templateId: "custom" });
  const token = v.effectMetadata(),
    hash = r.stateHash();
  assert.throws(() =>
    v.dispatch({
      type: "unknown",
      payload: {},
      timeUs: 1000,
      rootSeq: r.snapshot().state.rootSeq + 1,
    }),
  );
  assert.deepEqual(v.effectMetadata(), token);
  assert.equal(r.stateHash(), hash);
});
