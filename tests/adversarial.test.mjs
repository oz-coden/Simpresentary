import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical, logicalHash, replay, restore } from "../packages/core/dist/index.js";
import { applyPatch, compileProject, projectJson } from "../packages/project/dist/index.js";
import { animation, code, event, inc, send, setup } from "./helpers.mjs";

test("A02/A07 committed prefixes of failed same-time boundaries and failed roots replay exactly", () => {
  const { project, runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "ok",
        delayUs: 10,
        domain: "session",
        scope: "Session",
        event: event("go"),
      },
      {
        op: "schedule",
        id: "bad",
        delayUs: 10,
        domain: "session",
        scope: "Session",
        event: event("bad"),
      },
    ];
    d.states[0].on = [
      { event: "go", actions: [inc()] },
      {
        event: "bad",
        actions: [inc(), { op: "assert", guard: { op: "not", arg: { op: "true" } } }],
      },
    ];
  });
  assert.throws(() => r.advanceTo(20), code("action.assert"));
  assert.equal(r.snapshot().state.t, 10);
  assert.equal(r.snapshot().state.content.variables.n, 1);
  assert.equal(r.snapshot().state.content.timers.length, 1);
  assert.equal(replay(project, r.exportLog()).stateHash(), r.stateHash());
  const root = setup((d) => {
    d.states[0].on = [
      { event: "bad", actions: [{ op: "assert", guard: { op: "not", arg: { op: "true" } } }] },
    ];
  });
  assert.throws(() => send(root.runtime, "bad", 100));
  assert.equal(root.runtime.snapshot().state.t, 100);
  assert.equal(root.runtime.snapshot().state.rootSeq, 0);
  assert.equal(
    replay(root.project, root.runtime.exportLog()).stateHash(),
    root.runtime.stateHash(),
  );
});
test("A02 boundary budget never skips required time; successful prefix is retained and replayable", () => {
  const { project, runtime: r } = setup((d) => {
    d.budget = { boundaries: 2 };
    d.simulation = { stepUs: 10, actions: [inc()] };
  });
  assert.throws(() => r.advanceTo(100), code("runtime.budget"));
  assert.equal(r.snapshot().state.t, 20);
  assert.equal(r.snapshot().state.content.variables.n, 2);
  assert.equal(replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test("A02 declarative guards run after handlers; priority/ties, internal actions and self visits are deterministic", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].on = [{ event: "go", actions: [inc()] }];
    d.states[0].transitions = [
      { id: "low", event: "go", target: "b", priority: 0 },
      {
        id: "high",
        event: "go",
        target: "a",
        reenter: true,
        priority: 2,
        guard: { op: "eq", left: { variable: "n" }, right: { literal: 1 } },
        actions: [inc("n", 10)],
      },
    ];
    d.states[0].entry = [inc("r")];
    d.states[0].exit = [inc("r")];
    d.states[0].transitions.push({
      id: "internal",
      event: "note",
      actions: [{ op: "notes", id: "noteB" }],
    });
  });
  const first = r.snapshot().state.content.visitUid;
  send(r, "note");
  assert.equal(r.snapshot().state.content.visitUid, first);
  assert.equal(r.evaluate().noteId, "noteB");
  send(r, "go");
  assert.notEqual(r.snapshot().state.content.visitUid, first);
  assert.equal(r.evaluate().stateId, "a");
  assert.equal(r.snapshot().state.content.variables.n, 11);
  assert.equal(r.snapshot().state.content.variables.r, 3);
});
test("A03/A08 recomputed digests do not bypass structural, reservation or allocator validation", () => {
  const { project, runtime: r } = setup((d) => {
    d.animations = [animation("finite", "Session", { count: 1 })];
    d.states[0].entry = [{ op: "start", id: "finite" }];
  });
  for (const mutate of [
    (s) => {
      s.extra = true;
    },
    (s) => {
      delete s.state.content.timers[0];
    },
    (s) => {
      s.state.content.timers = [];
    },
    (s) => {
      s.state.content.timers[0].generation++;
    },
    (s) => {
      s.state.content.timers[0].epoch++;
    },
    (s) => {
      s.state.content.timers[0].dueUs++;
    },
    (s) => {
      s.state.content.animations.a1.owner.scope = "State";
    },
    (s) => {
      s.state.content.animations.a1.temporal.life = [-1, 1];
    },
    (s) => {
      s.state.content.animations.a1.temporal.sample = [1, 0];
    },
    (s) => {
      s.state.allocator.usedIds.fake = "o1";
    },
    (s) => {
      s.state.content.random.fake = { state: 1, calls: 0, extra: 0 };
    },
  ]) {
    const s = r.snapshot();
    mutate(s);
    try {
      s.stateHash = logicalHash(s.state);
    } catch {
      continue;
    }
    assert.throws(() => restore(project, s));
  }
});
test("A08 per-macrostep resource/action limits and overflow leave all logical state unchanged", () => {
  for (const mode of ["objects", "animations", "timers", "actions", "overflow"]) {
    const { runtime: r } = setup((d) => {
      d.objects.push({ id: "new", kind: "shape", initial: false });
      d.animations = [animation()];
      d.budget = { [mode === "overflow" ? "actions" : mode]: mode === "actions" ? 2 : 1 };
      let actions;
      if (mode === "objects") actions = [{ op: "create", id: "new", templateId: "obj" }];
      if (mode === "animations")
        actions = [
          { op: "start", id: "loop" },
          { op: "start", id: "loop" },
        ];
      if (mode === "timers")
        actions = ["one", "two"].map((id) => ({
          op: "schedule",
          id,
          delayUs: 10,
          scope: "Session",
          domain: "content",
          event: event("tick"),
        }));
      if (mode === "actions") actions = [inc(), inc(), inc()];
      if (mode === "overflow")
        actions = [
          {
            op: "schedule",
            id: "huge",
            delayUs: Number.MAX_SAFE_INTEGER,
            scope: "Session",
            domain: "session",
            event: event("tick"),
          },
        ];
      d.states[0].on = [{ event: "go", actions }];
    });
    if (mode === "overflow") r.advanceTo(1);
    const before = r.snapshot();
    assert.throws(() => send(r, "go"));
    assert.deepEqual(r.snapshot(), before, mode);
  }
});
test("A01 pause/reanchor keeps Session monotonic and stops Content timers until resume", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "c",
        delayUs: 100,
        domain: "content",
        scope: "Session",
        event: event("go"),
      },
    ];
    d.states[0].on = [{ event: "go", actions: [inc()] }];
  });
  send(r, "pause-content", 50);
  r.advanceTo(1000);
  assert.equal(r.evaluate().contentUs, 50);
  assert.equal(r.snapshot().state.content.variables.n, 0);
  send(r, "resume-content", 1000);
  r.advanceTo(1050);
  assert.equal(r.snapshot().state.content.variables.n, 1);
  assert.equal(r.evaluate().contentUs, 100);
  assert.throws(() => r.evaluate(1051), code("time.future"));
  assert.throws(() => r.evaluate(999), code("time.past"));
});
test("A02 hold deferred work is invalidated on manual state change", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "auto",
        delayUs: 10,
        domain: "content",
        scope: "Session",
        event: event("go"),
      },
    ];
    for (const s of d.states)
      s.transitions.push({ id: "auto", event: "go", target: s.id === "a" ? "b" : "a" });
  });
  send(r, "hold-progression", 0, { held: true });
  r.advanceTo(20);
  send(r, "next");
  send(r, "hold-progression", 20, { held: false });
  assert.equal(r.evaluate().stateId, "b");
});
test("A09 canonicalization rejects accessors without invoking them; normalized project is serializable", () => {
  let calls = 0;
  const a = [];
  Object.defineProperty(a, "0", {
    get() {
      calls++;
      return 1;
    },
    enumerable: true,
  });
  assert.throws(() => canonical(a));
  const o = {};
  Object.defineProperty(o, "x", {
    get() {
      calls++;
      return 1;
    },
    enumerable: true,
  });
  assert.throws(() => canonical(o));
  assert.equal(calls, 0);
  const { project } = setup();
  assert.equal(compileProject(projectJson(project)).hash, project.hash);
  assert.throws(
    () => applyPatch(project, { baseHash: project.hash, operations: [], extra: true }),
    code("patch.shape"),
  );
});
test("A07 replay rejects incompatible and malformed records and divergent hash", () => {
  const { project, runtime: r } = setup();
  send(r, "next", 10);
  for (const mutate of [
    (l) => {
      l.runtimeVersion = 2;
    },
    (l) => {
      l.projectHash = "wrong";
    },
    (l) => {
      l.operations[0].hash = "wrong";
    },
    (l) => {
      l.operations.push({ kind: "unknown", hash: "x" });
    },
    (l) => {
      l.operations[0].extra = true;
    },
  ]) {
    const log = r.exportLog();
    mutate(log);
    assert.throws(() => replay(project, log));
  }
});

test("A04 Back restores PRNG, objects, base and branches from actual departure content", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].on = [
      {
        event: "go",
        actions: [
          { op: "random", variable: "r", stream: "packets" },
          { op: "set-object", id: "obj", property: "x", value: { literal: 42 } },
        ],
      },
    ];
    d.states[1].entry = [
      { op: "remove", id: "obj" },
      { op: "random", variable: "r", stream: "packets" },
    ];
  });
  send(r, "go", 100);
  const s = r.snapshot().state.content;
  send(r, "next", 200);
  send(r, "back", 800);
  const restored = r.snapshot().state.content;
  assert.deepEqual(restored.random, s.random);
  assert.deepEqual(restored.variables, s.variables);
  assert.deepEqual(restored.objects, s.objects);
  assert.equal(restored.visitUid, s.visitUid);
  send(r, "next", 900);
  assert.equal(r.snapshot().state.history.length, 1);
});
test("A02 held automation selects first true guard and rechecks without duplicate handler effects", () => {
  const { runtime: r } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "false",
        delayUs: 10,
        domain: "content",
        scope: "Session",
        event: event("one"),
      },
      {
        op: "schedule",
        id: "true",
        delayUs: 20,
        domain: "content",
        scope: "Session",
        event: event("two"),
      },
    ];
    d.states[0].on = [{ event: "two", actions: [inc()] }];
    d.states[0].transitions = [
      { id: "false", event: "one", target: "b", guard: { op: "not", arg: { op: "true" } } },
      {
        id: "true",
        event: "two",
        target: "b",
        guard: { op: "eq", left: { variable: "n" }, right: { literal: 1 } },
      },
    ];
  });
  send(r, "hold-progression", 0, { held: true });
  r.advanceTo(30);
  assert.equal(r.snapshot().state.content.deferred.type, "two");
  send(r, "hold-progression", 30, { held: false });
  assert.equal(r.evaluate().stateId, "b");
  assert.equal(r.snapshot().state.content.variables.n, 1);
});
test("A08 simulation/property double writers and zero-delay dead owners reject", () => {
  assert.throws(
    () =>
      setup((d) => {
        d.animations = [animation()];
        d.simulation = {
          stepUs: 10,
          actions: [{ op: "set-object", id: "obj", property: "x", value: { literal: 2 } }],
        };
      }),
    code("simulation.writer"),
  );
  const { runtime: r } = setup((d) => {
    d.objects.push({ id: "dead", kind: "shape", initial: false });
    d.states[0].on = [
      {
        event: "go",
        actions: [
          {
            op: "schedule",
            id: "zero",
            delayUs: 0,
            scope: "Object",
            objectId: "dead",
            domain: "content",
            event: event("tick"),
          },
        ],
      },
    ];
  });
  const before = r.snapshot();
  assert.throws(() => send(r, "go"), code("reference.object"));
  assert.deepEqual(r.snapshot(), before);
});
