import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  canonical,
  createRuntime,
  hash,
  logicalHash,
  parseJson,
  replay,
  restore,
} from "../packages/core/dist/index.js";
import { animation, code, event, inc, send, setup } from "./helpers.mjs";

test("A01 canonical SHA-256 matches Node for Unicode and deterministic generated JSON", () => {
  let seed = 42;
  for (let i = 0; i < 100; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = { b: ["日本語😀", seed / 4294967296, -0], a: seed };
    assert.equal(hash(x), createHash("sha256").update(canonical(x)).digest("hex"));
  }
  assert.equal(hash({ b: 2, a: 1 }), hash({ a: 1, b: 2 }));
});
test("A09 strict JSON rejects duplicates, malformed Unicode, syntax, nonfinite and budgets", () => {
  for (const x of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    "[1,]",
    '{"a":01}',
    '"\\ud800"',
    "1e999",
    '{"__proto__":{}}',
  ])
    assert.throws(() => parseJson(x));
  assert.throws(() => parseJson("[0]", 2));
  assert.throws(() => parseJson(`${"[".repeat(66)}0${"]".repeat(66)}`));
  assert.throws(() => canonical({ x: NaN }));
  assert.throws(() => canonical({ f() {} }));
});
test("A01 observations at 30/60/144Hz and irregular/reverse samples do not mutate state", () => {
  const results = [];
  for (const hz of [30, 60, 144]) {
    const { runtime: r } = setup((d) => {
      d.animations = [animation()];
      d.states[0].entry = [{ op: "start", id: "loop" }];
    });
    r.advanceTo(900);
    const before = r.stateHash();
    for (let i = 0; i < hz; i++) r.evaluate(Math.round((900 * i) / hz));
    for (const t of [600, 0, 899, 120, 10]) r.evaluate(t);
    assert.equal(r.stateHash(), before);
    send(r, "next", 900);
    r.advanceTo(1000);
    results.push(r.stateHash());
  }
  assert.equal(new Set(results).size, 1);
});
test("A01 fixed-step contract has no tick loss across different advance partitions", () => {
  const all = [];
  for (const ticks of [
    [1000],
    Array.from({ length: 100 }, (_, i) => (i + 1) * 10),
    [1, 3, 101, 222, 478, 1000],
  ]) {
    const { runtime: r } = setup((d) => {
      d.simulation = { stepUs: 10, actions: [inc()] };
    });
    for (const t of ticks) r.advanceTo(t);
    assert.equal(r.snapshot().state.content.variables.n, 100);
    all.push(r.stateHash());
  }
  assert.equal(new Set(all).size, 1);
});
test("A02 timer at root time runs before manual operation; raise and zero timers are FIFO", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "t",
        delayUs: 10,
        domain: "content",
        scope: "Session",
        event: event("tick"),
      },
    ];
    d.states[0].on = [
      {
        event: "tick",
        actions: [
          inc(),
          { op: "raise", event: event("one") },
          {
            op: "schedule",
            id: "zero",
            delayUs: 0,
            domain: "content",
            scope: "Session",
            event: event("two"),
          },
        ],
      },
      { event: "one", actions: [inc()] },
      { event: "two", actions: [inc()] },
    ];
  });
  const result = send(r, "go", 10);
  assert.deepEqual(result.trace, ["tick", "one", "two", "go"]);
  assert.equal(r.snapshot().state.content.variables.n, 3);
});
test("A02 mid-macrostep failure rolls back variables, PRNG, objects, allocators and reservations", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].on = [
      {
        event: "bad",
        actions: [
          inc(),
          { op: "random", variable: "r", stream: "x" },
          {
            op: "schedule",
            id: "late",
            delayUs: 10,
            domain: "content",
            scope: "Session",
            event: event("tick"),
          },
          { op: "remove", id: "obj" },
          { op: "assert", guard: { op: "not", arg: { op: "true" } } },
        ],
      },
    ];
  });
  const s = r.snapshot();
  assert.throws(() => send(r, "bad"), code("action.assert"));
  assert.deepEqual(r.snapshot(), s);
});
test("A02 event budget rejects raise cycles and completely rolls back", () => {
  const { runtime: r } = setup((d) => {
    d.budget = { events: 4 };
    d.states[0].on = [{ event: "one", actions: [inc(), { op: "raise", event: event("one") }] }];
  });
  const before = r.snapshot();
  assert.throws(() => send(r, "one"), code("runtime.budget"));
  assert.deepEqual(r.snapshot(), before);
});
test("A03 exact snapshot, PRNG streams and checkpoint continuation round-trip", () => {
  const { project, runtime: r } = setup((d) => {
    d.states[0].on = [
      { event: "go", actions: [{ op: "random", variable: "r", stream: "packets" }, inc()] },
    ];
  });
  send(r, "go", 10);
  const s = JSON.parse(JSON.stringify(r.snapshot()));
  const b = restore(project, s);
  send(r, "go", 20);
  send(b, "go", 20);
  assert.deepEqual(b.snapshot(), r.snapshot());
  assert.equal(replay(project, r.exportLog()).stateHash(), r.stateHash());
  const independent = setup((d) => {
    d.states[0].on = [
      { event: "go", actions: [{ op: "random", variable: "r", stream: "packets" }] },
      { event: "one", actions: [{ op: "random", variable: "r", stream: "other" }] },
    ];
  }).runtime;
  send(independent, "one");
  send(independent, "go");
  const only = setup((d) => {
    d.states[0].on = [
      { event: "go", actions: [{ op: "random", variable: "r", stream: "packets" }] },
    ];
  }).runtime;
  send(only, "go");
  assert.equal(
    independent.snapshot().state.content.variables.r,
    only.snapshot().state.content.variables.r,
  );
});
test("A03 snapshot corruption, unsupported versions and recomputed invalid ownership reject", () => {
  const { project, runtime: r } = setup();
  const s = r.snapshot();
  s.state.seed = 9;
  assert.throws(() => restore(project, s), code("snapshot.incompatible"));
  for (const edit of [
    (s) => {
      s.runtimeVersion = 2;
    },
    (s) => {
      s.projectHash = "x";
    },
    (s) => {
      s.state.content.objects.obj.uid = "wrong";
      s.stateHash = logicalHash(s.state);
    },
  ]) {
    const snap = r.snapshot();
    edit(snap);
    assert.throws(() => restore(project, snap));
  }
});
test("A04 Back restores logical values/notes without rerunning entry or rewinding allocator", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [inc()];
    d.states[0].exit = [inc("n", 10)];
    d.states[1].entry = [inc("n", 100)];
  });
  send(r, "next", 10);
  assert.equal(r.snapshot().state.content.variables.n, 111);
  const high = r.snapshot().state.allocator.visit;
  send(r, "back", 20);
  const s = r.snapshot().state;
  assert.equal(s.content.variables.n, 1);
  assert.equal(s.content.noteId, "noteA");
  assert.equal(s.content.stateId, "a");
  assert.equal(s.allocator.visit, high);
  assert.equal(s.t, 20);
  assert.equal(s.epoch, 1);
  assert.equal(s.content.clock.anchorC, 10);
  send(r, "next", 30);
  assert.equal(r.snapshot().state.allocator.visit, high + 1);
});
test("A05 Session continue and State restore coexist on Back", () => {
  const { runtime: r } = setup((d) => {
    d.animations = [animation("session", "Session"), animation("state", "State")];
    d.states[0].entry = [
      { op: "start", id: "session" },
      { op: "start", id: "state" },
    ];
  });
  send(r, "next", 200);
  send(r, "back", 800);
  const a = r.evaluate().animations;
  assert.equal(a.a1.temporal.life[0], 800);
  assert.equal(a.a2.temporal.life[0], 200);
  assert.equal(a.a1.temporal.anchorC, 200);
});
test("A05 same definition, different UID is never substituted; current-only is removed", () => {
  const { runtime: r } = setup((d) => {
    d.animations = [animation("loop", "Session")];
    d.states[0].entry = [{ op: "start", id: "loop" }];
    d.states[1].entry = [
      { op: "stop", uid: "a1" },
      { op: "start", id: "loop" },
    ];
  });
  send(r, "next", 200);
  const result = send(r, "back", 800);
  assert.deepEqual(Object.keys(r.evaluate().animations), ["a1"]);
  assert.equal(r.evaluate().animations.a1.temporal.life[0], 200);
  assert.ok(result.diagnostics.some((x) => x.code === "animation.continue-fallback"));
});
test("A06 finite completion is rescheduled from continue position, not saved deadline", () => {
  const { runtime: r } = setup((d) => {
    d.animations = [animation("finite", "Session", { count: 1 })];
    d.states[0].entry = [{ op: "start", id: "finite" }];
  });
  send(r, "next", 200);
  send(r, "back", 800);
  const timer = r.snapshot().state.content.timers.find((t) => t.kind === "animation");
  assert.equal(timer.dueUs, 400);
  assert.equal(r.advanceTo(999).trace.length, 0);
  assert.deepEqual(r.advanceTo(1000).trace, ["animation.complete"]);
  assert.deepEqual(r.advanceTo(2000).trace, []);
});
test("A05/A06 completed released Session record continues without a second completion", () => {
  const { runtime: r } = setup((d) => {
    d.animations = [animation("finite", "Session", { count: 1, fill: "restore" })];
    d.states[0].entry = [{ op: "start", id: "finite" }];
  });
  send(r, "next", 200);
  r.advanceTo(1000);
  assert.ok(r.snapshot().state.content.terminal.a1);
  send(r, "back", 1200);
  // fill=restore contributes no live track; the completed ledger may be GC'd after the final historical reference is popped.
  assert.equal(r.evaluate().animations.a1, undefined);
  assert.equal(r.snapshot().state.content.timers.filter((t) => t.kind === "animation").length, 0);
  assert.deepEqual(r.advanceTo(3000).trace, []);
});
test("A06 pause/rate/direction preserve temporal position and rebuild generation", () => {
  const { runtime: r } = setup((d) => {
    d.animations = [animation("finite", "Session", { count: 1 })];
    d.states[0].entry = [{ op: "start", id: "finite" }];
    d.states[0].on = [
      { event: "pause", actions: [{ op: "control", uid: "a1", paused: true }] },
      { event: "resume", actions: [{ op: "control", uid: "a1", paused: false }] },
      { event: "speed", actions: [{ op: "control", uid: "a1", rate: [-2, 1] }] },
    ];
  });
  send(r, "pause", 250);
  r.advanceTo(400);
  assert.equal(r.evaluate().animations.a1.temporal.life[0], 250);
  send(r, "resume", 400);
  send(r, "speed", 500);
  const s = r.evaluate().animations.a1;
  assert.equal(s.temporal.life[0], 350);
  assert.equal(s.temporal.sample[0], 650);
  r.advanceTo(600);
  assert.equal(r.evaluate().animations.a1.temporal.life[0], 550);
});
test("A06 general Session timers reanchor remaining delay; Content timers keep dueC", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "sessionTimer",
        delayUs: 1000,
        domain: "session",
        scope: "State",
        event: event("tick"),
      },
      {
        op: "schedule",
        id: "contentTimer",
        delayUs: 1000,
        domain: "content",
        scope: "State",
        event: event("tick"),
      },
    ];
  });
  send(r, "next", 200);
  send(r, "back", 800);
  const timers = r.snapshot().state.content.timers;
  assert.equal(timers.find((t) => t.id === "sessionTimer").dueUs, 1600);
  assert.equal(timers.find((t) => t.id === "contentTimer").dueUs, 1000);
});
test("A07 exact restore does not apply continue policy a second time; Back replay is identical", () => {
  const { project, runtime: r } = setup((d) => {
    d.animations = [animation()];
    d.states[0].entry = [{ op: "start", id: "loop" }];
  });
  send(r, "next", 200);
  send(r, "back", 800);
  const b = restore(project, r.snapshot());
  assert.deepEqual(b.snapshot(), r.snapshot());
  r.advanceTo(900);
  b.advanceTo(900);
  assert.equal(b.stateHash(), r.stateHash());
  assert.equal(replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test("A08 object ID cannot be reused after deletion or Back", () => {
  const { runtime: r } = setup((d) => {
    d.objects.push({ id: "newObject", kind: "shape", initial: false });
    d.states[1].entry = [{ op: "create", id: "newObject", templateId: "obj" }];
  });
  send(r, "next", 100);
  send(r, "back", 200);
  const before = r.snapshot();
  assert.throws(() => send(r, "next", 200), code("object.reused"));
  assert.deepEqual(r.snapshot(), before);
});
test("A08 removing a group invalidates subtree animation and owner timers", () => {
  const { runtime: r } = setup((d) => {
    d.objects = [
      { id: "parent", kind: "group" },
      { id: "obj", kind: "shape", parentId: "parent" },
    ];
    d.animations = [animation()];
    d.states[0].entry = [
      { op: "start", id: "loop" },
      {
        op: "schedule",
        id: "ownerTimer",
        delayUs: 1000,
        domain: "content",
        scope: "Object",
        objectId: "obj",
        event: event("tick"),
      },
    ];
    d.states[0].on = [{ event: "go", actions: [{ op: "remove", id: "parent" }] }];
  });
  send(r, "go");
  assert.deepEqual(r.evaluate().objects, {});
  assert.deepEqual(r.evaluate().animations, {});
  assert.equal(r.snapshot().state.content.timers.length, 0);
});
test("A08 invalid time, seed, payload, root sequence and old epoch reject", () => {
  const { project, runtime: r } = setup();
  for (const t of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => r.advanceTo(t));
  assert.throws(() => createRuntime(project, { seed: -1 }));
  assert.throws(() => r.dispatch({ type: "next", payload: {}, timeUs: 0, rootSeq: 2 }));
  assert.throws(() => send(r, "next", 0, { x: 1 }));
  send(r, "next", 1);
  send(r, "back", 2);
  assert.throws(
    () => r.dispatch({ type: "next", payload: {}, timeUs: 2, rootSeq: 3, expectedEpoch: 0 }),
    code("event.stale"),
  );
});
test("A10 logical Back succeeds with Instant/Reverse fallback/Custom requests without renderer", () => {
  const hashes = [];
  for (const visual of [
    { mode: "Instant" },
    { mode: "Reverse" },
    { mode: "Custom", templateId: "custom" },
  ]) {
    const { runtime: r } = setup((d) => {
      d.visuals = [{ id: "custom", durationUs: 100, targets: ["obj"] }];
    });
    send(r, "next", 1);
    const result = r.dispatch({ type: "back", payload: {}, timeUs: 2, rootSeq: 2 }, visual);
    assert.equal(r.evaluate().stateId, "a");
    assert.equal(result.visual.cancelPrevious, true);
    hashes.push(r.stateHash());
  }
  assert.equal(new Set(hashes).size, 1);
});
test("A02 Gate is finite and never blocks Back, pause or emergency stop", () => {
  const { runtime: r } = setup((d) => {
    d.states[1].entry = [{ op: "gate", events: ["next"], durationUs: 100 }];
  });
  send(r, "next", 1);
  assert.throws(() => send(r, "next", 2), code("event.busy"));
  send(r, "pause-content", 2);
  send(r, "back", 2);
  assert.equal(r.evaluate().stateId, "a");
  send(r, "next", 3);
  r.advanceTo(104);
  send(r, "next", 104);
  assert.equal(r.evaluate().stateId, "a");
});
test("A01 hold progression keeps animation clock alive and releases one deferred transition", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "auto",
        delayUs: 100,
        scope: "Session",
        domain: "content",
        event: event("go"),
      },
    ];
    d.states[0].transitions.push({ id: "auto", event: "go", target: "b" });
  });
  send(r, "hold-progression", 0, { held: true });
  r.advanceTo(300);
  assert.equal(r.evaluate().stateId, "a");
  assert.equal(r.evaluate().contentUs, 300);
  send(r, "hold-progression", 300, { held: false });
  assert.equal(r.evaluate().stateId, "b");
});
test("A03 public observations, definitions, and snapshots do not alias runtime state", () => {
  const { runtime: r } = setup();
  const snap = r.snapshot(),
    view = r.evaluate(),
    project = r.project;
  const before = r.stateHash();
  snap.state.content.objects.obj.base.x = 9;
  view.objects.obj.base.x = 9;
  project.definition.states.length = 0;
  assert.equal(r.stateHash(), before);
});
test("A09 generated state paths and PRNG inputs preserve replay invariants", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { project, runtime: r } = setup((d) => {
      for (const s of d.states)
        s.on = [{ event: "go", actions: [inc(), { op: "random", variable: "r", stream: "x" }] }];
    }, seed);
    let x = seed;
    for (let i = 0; i < 20; i++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      const type =
        x % 3 === 0 && r.snapshot().state.history.length ? "back" : x % 2 ? "next" : "go";
      send(r, type, i * 10);
      assert.equal(restore(project, r.snapshot()).stateHash(), r.stateHash());
    }
    assert.equal(replay(project, r.exportLog()).stateHash(), r.stateHash());
  }
});
