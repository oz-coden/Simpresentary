import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import * as C from "../packages/core/dist/index.js";
import { animation, code, event, inc, send, setup } from "./helpers.mjs";

// Independent sorted serialization + Node SHA; no product canonical/hash/cache.
function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  return `{${Object.keys(v)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
    .join(",")}}`;
}
const digest = (s) =>
  createHash("sha256")
    .update(canonical({ ...s, commitSeq: 0 }))
    .digest("hex");
function corrupt(r, mutate) {
  const s = r.snapshot();
  mutate(s.state);
  s.stateHash = digest(s.state);
  return s;
}
const schedule = (id, type = "tick", delayUs = 0, scope = "State", extra = {}) => ({
  op: "schedule",
  id,
  event: event(type),
  delayUs,
  domain: "content",
  scope,
  ...extra,
});
const make = (edit = () => {}) => {
  const { project, runtime: r } = setup(edit);
  return { project, r };
};
const rejectGuard = { op: "not", arg: { op: "true" } };
for (const delay of [0, 7])
  test(`N01 State departure releases zero-delay name for new delay=${delay}`, () => {
    const { r } = make((d) => {
      d.states[0].on = [{ event: "next", actions: [schedule("same", "one")] }];
      d.states[1].entry = [schedule("same", "two", delay)];
    });
    assert.deepEqual(send(r, "next").trace, delay ? ["next"] : ["next", "two"]);
    assert.equal(r.evaluate().stateId, "b");
    if (delay) assert.deepEqual(r.advanceTo(delay).trace, ["two"]);
  });
for (const delay of [0, 7])
  test(`N01 Object removal releases name for another owner delay=${delay}`, () => {
    const { r } = make((d) => {
      d.objects.push({ id: "other", kind: "shape", initial: false });
      d.states[0].on = [
        {
          event: "go",
          actions: [
            schedule("same", "one", 0, "Object", { objectId: "obj" }),
            { op: "remove", id: "obj" },
            { op: "create", id: "other", templateId: "obj" },
            schedule("same", "two", delay, "Object", { objectId: "other" }),
          ],
        },
      ];
    });
    assert.deepEqual(send(r, "go").trace, delay ? ["go"] : ["go", "two"]);
    if (delay) assert.deepEqual(r.advanceTo(delay).trace, ["two"]);
  });
test("N01 reenter tombstone does not delete the new positive reservation", () => {
  const { r } = make((d) => {
    d.states[0].transitions.push({ id: "reenter", event: "go", target: "a", reenter: true });
    d.states[0].on = [
      {
        event: "go",
        actions: [
          { op: "cancel", id: "same" },
          schedule("same", "one"),
          { op: "raise", event: event("two") },
        ],
      },
    ];
    d.states[0].entry = [schedule("same", "tick", 5)];
  });
  const visit = r.snapshot().state.content.visitUid;
  assert.deepEqual(send(r, "go").trace, ["go", "two"]);
  assert.notEqual(r.snapshot().state.content.visitUid, visit);
  assert.equal(r.snapshot().state.content.timers.length, 1);
  assert.deepEqual(r.advanceTo(5).trace, ["tick"]);
});
test("N01 valid duplicates reject; repeated cancel/rearm preserves FIFO and UID", () => {
  const { r } = make(
    (d) =>
      (d.states[0].on = [
        {
          event: "go",
          actions: [
            schedule("same", "one"),
            { op: "cancel", id: "same" },
            schedule("same", "one"),
            { op: "cancel", id: "same" },
            { op: "raise", event: event("two") },
            schedule("same", "tick"),
          ],
        },
        { event: "bad", actions: [schedule("live", "one"), schedule("live", "two")] },
      ]),
  );
  assert.deepEqual(send(r, "go").trace, ["go", "two", "tick"]);
  assert.equal(r.snapshot().state.allocator.reservation, 3);
  const s = r.snapshot(),
    l = r.exportLog();
  assert.throws(() => send(r, "bad"), code("timer.duplicate"));
  assert.deepEqual(r.snapshot(), s);
  assert.deepEqual(r.exportLog(), l);
});
test("N01 failed lifecycle/rearm rolls back names, heap, UID, history and PRNG", () => {
  const { r, project } = make((d) => {
    d.states[0].entry = [schedule("existing", "tick", 20, "Session")];
    d.states[0].on = [
      {
        event: "next",
        actions: [schedule("same", "one"), { op: "random", variable: "r", stream: "packets" }],
      },
    ];
    d.states[1].entry = [schedule("same", "two", 10), { op: "assert", guard: rejectGuard }];
  });
  r.advanceTo(0);
  const s = r.snapshot(),
    l = r.exportLog(),
    q = C.restore(project, s);
  for (let i = 0; i < 3; i++) {
    assert.throws(() => send(r, "next"), code("action.assert"));
    assert.deepEqual(r.snapshot(), s);
    assert.deepEqual(r.exportLog(), l);
  }
  assert.deepEqual(r.advanceTo(20).trace, ["tick"]);
  q.advanceTo(20);
  assert.deepEqual(q.snapshot(), r.snapshot());
  assert.equal(r.stateHash(), digest(r.snapshot().state));
});
for (const type of C.ROOT_ONLY_EVENTS)
  test(`N02 root-only deferred ${type} rejects Snapshot and Log`, () => {
    const { r, project } = make((d) =>
      d.states[0].transitions.push({ id: "forbidden", event: type, target: "b" }),
    );
    const s = corrupt(r, (state) => {
      state.content.progressionHeld = true;
      state.content.deferred = {
        type,
        payload: type === "hold-progression" ? { held: false } : {},
        visitUid: state.content.visitUid,
        source: { kind: "event" },
      };
    });
    assert.throws(() => C.restore(project, s), code("event.deferred"));
    const l = r.exportLog();
    l.initial = s;
    assert.throws(() => C.replay(project, l), code("event.deferred"));
    const lines = [...r.exportLogLines()],
      h = JSON.parse(lines[0]);
    h.initial = s;
    lines[0] = JSON.stringify(h);
    assert.throws(() => C.replayLogLines(project, lines), code("event.deferred"));
  });
function heldCompletion({ stop = false, restart = false, remove = false } = {}) {
  const x = make((d) => {
    d.animations = [
      animation("finite", "Session", {
        count: 1,
        fill: restart ? "hold" : "restore",
        historyTimePolicy: restart ? "restart" : "restore",
      }),
    ];
    d.states[0].entry = [{ op: "start", id: "finite" }];
    d.states[0].transitions.push({ id: "done", event: "animation.complete", target: "b" });
    if (stop || remove)
      d.states[0].on = [
        {
          event: "animation.complete",
          actions: [remove ? { op: "remove", id: "obj" } : { op: "stop", uid: "a1" }],
        },
      ];
  });
  send(x.r, "hold-progression", 0, { held: true });
  x.r.advanceTo(1000);
  return x;
}
for (const variant of [{}, { stop: true }, { remove: true }])
  test(`N02 legitimate held completion imports after ${JSON.stringify(variant)}`, () => {
    const { r, project } = heldCompletion(variant),
      s = r.snapshot();
    assert.equal(s.state.content.deferred.type, "animation.complete");
    assert.equal(s.state.content.deferred.source.kind, "animation");
    const q = C.restore(project, s),
      b = C.replay(project, r.exportLog());
    for (const runtime of [r, q, b]) send(runtime, "hold-progression", 1100, { held: false });
    assert.equal(r.evaluate().stateId, "b");
    assert.deepEqual(q.snapshot(), r.snapshot());
    assert.equal(b.stateHash(), r.stateHash());
  });
test("N02 Back restart retains delivered old completion beside a new active run", () => {
  const { r, project } = heldCompletion({ restart: true });
  send(r, "next", 1100);
  send(r, "back", 1200);
  const c = r.snapshot().state.content;
  assert.equal(c.animations.a1.temporal.completed, false);
  assert.ok(c.animations.a1.generation > c.deferred.source.generation);
  const q = C.restore(project, r.snapshot());
  send(q, "hold-progression", 1200, { held: false });
  assert.equal(q.evaluate().stateId, "b");
});
for (const [name, mutate] of [
  ["source", (c) => (c.deferred.source = { kind: "event" })],
  ["visit", (c) => (c.deferred.visitUid = "v999")],
  ["UID", (c) => (c.deferred.payload.uid = "a999")],
  ["definition", (c) => (c.deferred.payload.definitionId = "missing")],
  ["generation", (c, s) => (c.deferred.source.generation = s.allocator.generation + 1)],
  ["owner", (c) => (c.deferred.source.owner.uid = "not-session")],
  ["target", (c) => (c.deferred.source.targetUid = "o999")],
  ["start", (c) => (c.deferred.source.startOrdinal = 999)],
  ["unknown", (c) => (c.deferred.source.unknown = true)],
])
  test(`N02 forged completion ${name} rejects with correct independent hash`, () => {
    const { r, project } = heldCompletion();
    const s = corrupt(r, (state) => mutate(state.content, state));
    assert.throws(() => C.restore(project, s));
    const l = r.exportLog();
    l.initial = s;
    assert.throws(() => C.replay(project, l));
  });
test("N02 completion cannot be raised, scheduled, dispatched or forged for an active run", () => {
  for (const op of ["raise", "schedule"])
    assert.throws(
      () =>
        make(
          (d) =>
            (d.states[0].entry = [
              op === "raise"
                ? {
                    op,
                    event: {
                      type: "animation.complete",
                      payload: { uid: "a1", definitionId: "finite" },
                    },
                  }
                : {
                    ...schedule("fake"),
                    event: {
                      type: "animation.complete",
                      payload: { uid: "a1", definitionId: "finite" },
                    },
                  },
            ]),
        ),
      code("event.internal"),
    );
  const { r, project } = make((d) => {
    d.animations = [animation("finite", "Session", { count: 1 })];
    d.states[0].entry = [{ op: "start", id: "finite" }];
    d.states[0].transitions.push({ id: "done", event: "animation.complete", target: "b" });
  });
  assert.throws(
    () => send(r, "animation.complete", 0, { uid: "a1", definitionId: "finite" }),
    code("event.root"),
  );
  const s = corrupt(r, (state) => {
    const a = state.content.animations.a1;
    state.content.progressionHeld = true;
    state.content.deferred = {
      type: "animation.complete",
      payload: { uid: a.uid, definitionId: a.definitionId },
      visitUid: state.content.visitUid,
      source: {
        kind: "animation",
        generation: a.generation,
        startOrdinal: a.startOrdinal,
        targetUid: a.targetUid,
        owner: a.owner,
      },
    };
  });
  assert.throws(() => C.restore(project, s), code("snapshot.event"));
  const infinite = make((d) => {
    d.animations = [animation("infinite")];
    d.states[0].entry = [{ op: "start", id: "infinite" }];
    d.states[0].transitions.push({ id: "done", event: "animation.complete", target: "b" });
  });
  const forged = corrupt(infinite.r, (state) => {
    const a = state.content.animations.a1;
    state.content.progressionHeld = true;
    state.content.deferred = {
      ...s.state.content.deferred,
      payload: { uid: a.uid, definitionId: a.definitionId },
      source: {
        kind: "animation",
        generation: a.generation,
        startOrdinal: a.startOrdinal,
        targetUid: a.targetUid,
        owner: a.owner,
      },
    };
  });
  assert.throws(() => C.restore(infinite.project, forged), code("snapshot.event"));
});
for (const history of [false, true])
  for (const id of ["bad timer id", "with.dot", "constructor", "", 123])
    test(`N02 ordinary reservation ID ${JSON.stringify(id)} rejects history=${history}`, () => {
      const { r, project } = make(
        (d) => (d.states[0].entry = [schedule("legal", "tick", 100, "Session")]),
      );
      if (history) send(r, "next", 1);
      const s = corrupt(r, (state) => (state.content.timers[0].id = id));
      assert.throws(() => C.restore(project, s));
      const l = r.exportLog();
      l.initial = s;
      assert.throws(() => C.replay(project, l));
    });
for (const location of ["history", "current"])
  test(`N02 duplicate visit ${location} rejects equal binding`, () => {
    const { r, project } = make();
    send(r, "next", 10);
    send(r, "next", 20);
    const s = corrupt(r, (state) => {
      if (location === "history") state.history.splice(1, 0, structuredClone(state.history[0]));
      else state.history.push({ savedT: state.t, content: structuredClone(state.content) });
    });
    assert.throws(() => C.restore(project, s), code("snapshot.identity"));
    const l = r.exportLog();
    l.initial = s;
    assert.throws(() => C.replay(project, l), code("snapshot.identity"));
  });
test("N02 legitimate revisits, capped history and Back branches have unique visits", () => {
  const { r, project } = make((d) => (d.budget = { history: 3 }));
  for (let i = 0; i < 10; i++) send(r, "next", i);
  assert.equal(r.snapshot().state.history.length, 3);
  send(r, "back", 10);
  send(r, "next", 11);
  send(r, "back", 12);
  const s = r.snapshot(),
    visits = [s.state.content.visitUid, ...s.state.history.map((f) => f.content.visitUid)];
  const legacy = structuredClone(s);
  legacy.formatVersion = 1;
  assert.throws(() => C.restore(project, legacy), code("snapshot.incompatible"));
  assert.equal(new Set(visits).size, visits.length);
  const q = C.restore(project, s);
  send(q, "next", 13);
  send(r, "next", 13);
  assert.deepEqual(q.snapshot(), r.snapshot());
  assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test("N02 equal-time success prefix imports and continues under pause/hold", () => {
  const { r, project } = make((d) => {
    d.budget = { boundaries: 1 };
    d.states[0].entry = [schedule("first", "one", 10), schedule("second", "two", 10)];
  });
  assert.throws(() => r.advanceTo(20), code("runtime.budget"));
  const q = C.restore(project, r.snapshot());
  assert.deepEqual(r.advanceTo(10).trace, ["two"]);
  q.advanceTo(10);
  for (const runtime of [r, q]) {
    send(runtime, "pause-content", 10);
    send(runtime, "hold-progression", 10, { held: true });
  }
  assert.deepEqual(q.snapshot(), r.snapshot());
  assert.equal(C.replayLogLines(project, r.exportLogLines()).stateHash(), r.stateHash());
});
let multiple;
function manyRoots() {
  if (!multiple) {
    const { r, project } = make((d) => (d.states[0].on = [{ event: "go", actions: [inc()] }]));
    for (let i = 0; i < 8200; i++) send(r, "go");
    multiple = { project, log: r.exportLog(), lines: [...r.exportLogLines()], hash: r.stateHash() };
  }
  return structuredClone(multiple);
}
test("N03 4100 roots complete exports, captured view and continuation", () => {
  const { r, project } = make((d) => (d.states[0].on = [{ event: "go", actions: [inc()] }]));
  for (let i = 0; i < 4100; i++) send(r, "go");
  const l = r.exportLog(),
    lines = r.exportLogLines();
  assert.equal(l.formatVersion, 3);
  assert.equal(l.end.recordCount, 4100);
  assert.deepEqual(
    l.chunks.map((s) => JSON.parse(s).length),
    [4096, 4],
  );
  assert.equal(l.end.chunkCount, 2);
  assert.equal(l.end.rootSeq, 4100);
  const q = C.replay(project, l);
  send(r, "go");
  send(q, "go");
  assert.deepEqual(q.snapshot(), r.snapshot());
  assert.equal(C.replayLogLines(project, lines).snapshot().state.rootSeq, 4100);
  assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
  assert.deepEqual(r.exportLog(), r.exportLog());
});
for (const [name, mutate] of [
  ["last chunk", (l) => l.chunks.pop()],
  ["two tail chunks", (l) => l.chunks.splice(-2)],
  ["end missing", (l) => delete l.end],
  ["chunk count", (l) => l.end.chunkCount++],
  ["record count", (l) => l.end.recordCount--],
  ["time", (l) => l.end.timeUs++],
  ["rootSeq", (l) => l.end.rootSeq--],
  ["hash", (l) => (l.end.hash = "0".repeat(64))],
  ["middle missing", (l) => l.chunks.splice(1, 1)],
  ["duplicate", (l) => l.chunks.splice(1, 0, l.chunks[0])],
  ["reordered", (l) => l.chunks.reverse()],
  ["end Array", (l) => (l.end = [])],
])
  test(`N03 object rejects ${name}`, () => {
    const { log, project } = manyRoots();
    mutate(log);
    assert.throws(() => C.replay(project, log));
  });
for (const [name, mutate] of [
  ["last chunk and end", (l) => l.splice(-2)],
  ["end only", (l) => l.pop()],
  ["last chunk but end retained", (l) => l.splice(-2, 1)],
  ["several chunks without end", (l) => l.splice(-3)],
  ["end truncated", (l) => (l[l.length - 1] = l.at(-1).slice(0, -1))],
  ["chunk truncated", (l) => (l[l.length - 2] = l.at(-2).slice(0, -1))],
  ["extra end", (l) => l.push(l.at(-1))],
  ["data after end", (l) => l.push("[]")],
])
  test(`N03 JSONL rejects ${name}`, () => {
    const { lines, project } = manyRoots();
    mutate(lines);
    assert.throws(() => C.replayLogLines(project, lines));
  });
for (const count of [0, 1, 4096, 4097])
  test(`N03 empty/single/chunk-boundary count=${count}`, () => {
    const { r, project } = make();
    for (let i = 0; i < count; i++) send(r, "go");
    const l = r.exportLog(),
      lines = [...r.exportLogLines()];
    assert.equal(l.end.recordCount, count);
    assert.equal(l.end.chunkCount, count ? Math.ceil(count / 4096) : 0);
    assert.equal(lines.length, l.end.chunkCount + 2);
    assert.equal(C.replay(project, l).stateHash(), r.stateHash());
    assert.equal(C.replayLogLines(project, lines).stateHash(), r.stateHash());
  });
test("N03 byte boundary, oversize failure, success prefix and coalesced counts", () => {
  const { r, project } = make((d) => d.events.push({ id: "large", fields: { text: "string" } }));
  for (let i = 0; i < 20; i++) send(r, "large", i, { text: "x".repeat(60000) });
  const l = r.exportLog();
  assert.ok(l.chunks.length > 1);
  assert.equal(l.end.recordCount, 39);
  for (const chunk of l.chunks) assert.ok(Buffer.byteLength(chunk) <= 1048576);
  const s = r.snapshot();
  assert.throws(() => send(r, "large", 19, { text: "x".repeat(1048576) }));
  assert.deepEqual(r.snapshot(), s);
  assert.equal(C.replayLogLines(project, r.exportLogLines()).stateHash(), r.stateHash());
  const b = make((d) => {
    d.budget = { boundaries: 1 };
    d.simulation = { stepUs: 10, actions: [inc()] };
  });
  for (const t of [10, 20, 30]) b.r.advanceTo(t);
  assert.throws(() => b.r.advanceTo(100), code("runtime.budget"));
  assert.equal(b.r.snapshot().state.t, 40);
  assert.equal(C.replay(b.project, b.r.exportLog()).stateHash(), b.r.stateHash());
  assert.equal(C.replayLogLines(b.project, b.r.exportLogLines()).stateHash(), b.r.stateHash());
  const x = make();
  for (let t = 0; t < 100; t++) x.r.advanceTo(t);
  assert.equal(x.r.exportLog().end.recordCount, 1);
  assert.equal(x.r.exportLog().end.timeUs, 99);
});
for (const version of [1, 2, 4])
  test(`N03 unsupported Log format ${version} rejects explicitly`, () => {
    const { r, project } = make(),
      l = r.exportLog();
    l.formatVersion = version;
    assert.throws(() => C.replay(project, l), code("replay.incompatible"));
    const lines = [...r.exportLogLines()],
      h = JSON.parse(lines[0]);
    h.formatVersion = version;
    lines[0] = JSON.stringify(h);
    assert.throws(() => C.replayLogLines(project, lines), code("replay.incompatible"));
  });

test("N03 restored checkpoint can start a complete empty Log at nonzero watermark", () => {
  const { r, project } = make();
  send(r, "go", 50);
  const q = C.restore(project, r.snapshot()),
    log = q.exportLog();
  assert.equal(log.end.chunkCount, 0);
  assert.equal(log.end.recordCount, 0);
  assert.equal(log.end.rootSeq, 1);
  assert.equal(log.end.timeUs, 50);
  assert.deepEqual(C.replay(project, log).snapshot(), q.snapshot());
  assert.equal(C.replayLogLines(project, q.exportLogLines()).stateHash(), q.stateHash());
});
