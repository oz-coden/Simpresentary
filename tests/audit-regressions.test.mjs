import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test as nodeTest } from "node:test";
import * as C from "../packages/core/dist/index.js";
import * as P from "../packages/project/dist/index.js";

const test = (id, name, fn) => nodeTest(`${id} ${name}`, fn);
const ev = (type) => ({ type, payload: {} });
const inc = () => ({ op: "increment", variable: "n", by: 1 });
const d = () => ({
  schemaVersion: 1,
  projectId: "audit",
  entryStateId: "a",
  variables: [
    { id: "n", type: "number", initial: 0 },
    { id: "r", type: "number", initial: 0 },
  ],
  events: ["go", "tick", "spawn", "bad", "pause", "resume", "stop", "speed"].map((id) => ({
    id,
    fields: {},
  })),
  objects: [{ id: "obj", kind: "shape", base: { x: 0, opacity: 1 } }],
  notes: [
    { id: "na", script: "a" },
    { id: "nb", script: "b" },
  ],
  states: [
    { id: "a", notesRef: "na", transitions: [{ id: "ab", event: "next", target: "b" }] },
    { id: "b", notesRef: "nb", transitions: [{ id: "ba", event: "next", target: "a" }] },
  ],
});
const anim = (id = "f", options = {}) => ({
  id,
  targetId: "obj",
  durationUs: 1000,
  scope: "Session",
  tracks: [
    {
      property: "x",
      keys: [
        { offsetUs: 0, value: 0 },
        { offsetUs: 1000, value: 10 },
      ],
    },
  ],
  ...options,
});
const setup = (edit) => {
  const doc = d();
  edit?.(doc);
  const project = P.compileProject(doc);
  return { project, r: C.createRuntime(project, { seed: 41 }) };
};
const send = (r, type, t = r.snapshot().state.t, payload = {}) =>
  r.dispatch({ type, timeUs: t, rootSeq: r.snapshot().state.rootSeq + 1, payload });
const schedule = (id, event, delayUs = 10, extra = {}) => ({
  op: "schedule",
  id,
  event: ev(event),
  delayUs,
  domain: "content",
  scope: "Session",
  ...extra,
});
const rehash = (s) => {
  s.stateHash = C.logicalHash(s.state);
  return s;
};

test("R01", "zero-delay Object event must be invalidated when its owner is deleted", () => {
  const { r } = setup((x) => {
    x.states[0].on = [
      {
        event: "go",
        actions: [
          schedule("z", "tick", 0, { scope: "Object", objectId: "obj" }),
          { op: "remove", id: "obj" },
        ],
      },
      { event: "tick", actions: [inc()] },
    ];
  });
  send(r, "go");
  assert.equal(
    r.snapshot().state.content.variables.n,
    0,
    "Expected deleted-owner event to be skipped; actual n=1",
  );
});
test("R02", "zero-delay State event must not leak into the next visit", () => {
  const { r } = setup((x) => {
    x.states[0].on = [{ event: "next", actions: [schedule("z", "tick", 0, { scope: "State" })] }];
    x.states[1].on = [{ event: "tick", actions: [inc()] }];
  });
  send(r, "next");
  assert.equal(
    r.snapshot().state.content.variables.n,
    0,
    "Expected old-visit event to be skipped; actual n=1",
  );
});
test("R03", "saved terminal instance must restart on Back", () => {
  const { r } = setup((x) => {
    x.animations = [anim("f", { count: 1, fill: "restore", historyTimePolicy: "restart" })];
    x.states[0].entry = [{ op: "start", id: "f" }];
  });
  send(r, "next", 200);
  r.advanceTo(1000);
  send(r, "next", 1100);
  send(r, "back", 1200);
  const s = r.snapshot().state;
  assert.equal(
    s.content.animations.a1?.temporal.status,
    "active",
    "Saved terminal a1 should be restarted; actual only completed terminal a1 remains",
  );
  assert.equal(s.content.animations.a1.temporal.life[0], 0);
  assert.equal(s.content.timers.filter((t) => t.animationUid === "a1").length, 1);
});
test("R04", "explicit stop must release a retained terminal record", () => {
  const { r } = setup((x) => {
    x.animations = [anim("f", { count: 1, fill: "restore" })];
    x.states[0].entry = [{ op: "start", id: "f" }];
    x.states[1].on = [{ event: "stop", actions: [{ op: "stop", uid: "a1" }] }];
  });
  send(r, "next", 200);
  r.advanceTo(1000);
  send(r, "stop", 1100);
  assert.equal(r.snapshot().state.content.terminal.a1, undefined);
});
test("R05", "Snapshot without Gate release reservation must be rejected", () => {
  const { project, r } = setup((x) => {
    x.states[0].entry = [{ op: "gate", events: ["next"], durationUs: 100 }];
  });
  const s = r.snapshot();
  s.state.content.timers = [];
  let b;
  try {
    b = C.restore(project, rehash(s));
  } catch {
    return;
  }
  let later;
  try {
    b.advanceTo(101);
  } catch (e) {
    later = e.code;
  }
  assert.fail("Import accepted missing Gate timer; advanceTo(101) error=" + later);
});
test(
  "R06",
  "active finite instance already at lifespan with no completion must be rejected",
  () => {
    const { project, r } = setup((x) => {
      x.animations = [anim("f", { count: 1 })];
      x.states[0].entry = [{ op: "start", id: "f" }];
    });
    const s = r.snapshot();
    s.state.content.animations.a1.temporal.life = [1000, 1];
    s.state.content.timers = [];
    let b;
    try {
      b = C.restore(project, rehash(s));
    } catch {
      return;
    }
    const trace = b.advanceTo(2000).trace;
    assert.fail(
      "Import accepted active-at-end; trace=" +
        JSON.stringify(trace) +
        " status=" +
        b.evaluate().animations.a1.temporal.status,
    );
  },
);
test("R07", "PRNG record represented by an Array must be rejected", () => {
  const { project, r } = setup((x) => {
    x.states[0].on = [
      { event: "go", actions: [{ op: "random", variable: "r", stream: "packets" }] },
    ];
  });
  const s = r.snapshot();
  s.state.content.random = [];
  let b;
  try {
    b = C.restore(project, rehash(s));
  } catch {
    return;
  }
  let later;
  try {
    send(b, "go");
  } catch (e) {
    later = e.code;
  }
  assert.fail("Import accepted random=[]; next random action error=" + later);
});
test("R08", "same UID with different definition across history must be rejected at import", () => {
  const { project, r } = setup((x) => {
    x.animations = [anim("f"), anim("g")];
    x.states[0].entry = [{ op: "start", id: "f" }];
  });
  send(r, "next", 10);
  const s = r.snapshot(),
    a = s.state.history[0].content.animations.a1,
    def = project.definition.animations.find((a) => a.id === "g");
  a.definitionId = "g";
  a.definitionHash = C.hash(def);
  let b;
  try {
    b = C.restore(project, rehash(s));
  } catch {
    return;
  }
  let later;
  try {
    send(b, "back", 20);
  } catch (e) {
    later = e.code;
  }
  assert.fail("Import accepted same UID/different definition in history; Back error=" + later);
});
test("R09", "root-only pause rejects declarative schedule at compile", () => {
  assert.throws(
    () =>
      setup((x) => {
        x.states[0].entry = [schedule("pause", "pause-content", 10)];
      }),
    (e) => e.code === "event.internal",
  );
});
test("R10", "root-only Back rejects zero-delay schedule at compile", () => {
  assert.throws(
    () =>
      setup((x) => {
        x.states[1].on = [{ event: "go", actions: [schedule("backNow", "back", 0)] }];
      }),
    (e) => e.code === "event.internal",
  );
});
test("R11", "finite span must be exact when the final result is a safe integer", () => {
  const doc = d();
  doc.animations = [
    {
      ...anim("f", { count: 3, gapUs: 4000000000000000, durationUs: 1 }),
      tracks: [
        {
          property: "x",
          keys: [
            { offsetUs: 0, value: 0 },
            { offsetUs: 1, value: 1 },
          ],
        },
      ],
    },
  ];
  let p;
  try {
    p = P.compileProject(doc);
  } catch (e) {
    if (e.code === "number.integer") return;
    throw e;
  }
  assert.equal(
    C.span(p.definition.animations[0]),
    8000000000000003,
    "Number multiplication rounds intermediate 12000000000000003 before subtraction",
  );
});
test(
  "R12",
  "unrepresentable future dueT must be rejected when reanchoring, without poisoning ordinary advances",
  () => {
    const { r } = setup((x) => {
      x.states[0].entry = [schedule("late", "tick", Number.MAX_SAFE_INTEGER)];
    });
    send(r, "pause-content", 1);
    let rejected = false;
    try {
      send(r, "resume-content", 2);
    } catch {
      rejected = true;
    }
    if (!rejected) r.advanceTo(3);
    else assert.equal(r.snapshot().state.content.clock.paused, true);
  },
);
test("R13", "every accepted custom event ID must remain addressable by ID Patch", () => {
  const { project } = setup((x) => x.events.push({ id: "custom.event", fields: {} }));
  P.applyPatch(project, {
    baseHash: project.hash,
    operations: [
      {
        collection: "events",
        id: "custom.event",
        op: "set",
        value: { id: "custom.event", fields: { n: "number" } },
      },
    ],
  });
});

test("P01", "30/60/144Hz and irregular advance partitioning preserve logical state", () => {
  const hashes = [];
  for (const hz of [0, 30, 60, 144, -1]) {
    const { r } = setup((x) => {
      x.simulation = { stepUs: 10000, actions: [inc()] };
      x.animations = [anim("f", { count: 1, durationUs: 1000 })];
      x.states[0].entry = [{ op: "start", id: "f" }];
    });
    const ts =
      hz === 0
        ? [1000000]
        : hz < 0
          ? [1, 999, 1000, 1001, 12345, 222222, 987654, 1000000]
          : Array.from({ length: hz }, (_, i) => Math.floor(((i + 1) * 1000000) / hz));
    for (const t of ts) r.advanceTo(t);
    assert.equal(r.snapshot().state.content.variables.n, 100);
    hashes.push(r.stateHash());
  }
  assert.equal(new Set(hashes).size, 1);
  return { variants: 5 };
});
test(
  "P02",
  "observation frequency, reverse observation order and extra evaluate have no effect",
  () => {
    const hashes = [];
    for (const hz of [30, 60, 144]) {
      const { r } = setup((x) => {
        x.animations = [anim("f")];
        x.states[0].entry = [{ op: "start", id: "f" }];
      });
      r.advanceTo(900);
      const before = r.snapshot();
      for (const t of [
        ...Array.from({ length: hz }, (_, i) => Math.floor((i * 900) / hz)),
        899,
        1,
        450,
        0,
        800,
      ])
        r.evaluate(t);
      assert.deepEqual(r.snapshot(), before);
      hashes.push(r.stateHash());
    }
    assert.equal(new Set(hashes).size, 1);
  },
);
test("P03", "finite fractional-rate completion is rebuilt after pause, control and Back", () => {
  const { project, r } = setup((x) => {
    x.animations = [anim("f", { count: 1, rate: [3, 2] })];
    x.states[0].entry = [{ op: "start", id: "f" }];
    for (const s of x.states)
      s.on = [
        { event: "pause", actions: [{ op: "control", uid: "a1", paused: true }] },
        { event: "resume", actions: [{ op: "control", uid: "a1", paused: false }] },
        {
          event: "speed",
          actions: [{ op: "control", uid: "a1", rate: [7, 3], direction: "reverse" }],
        },
      ];
  });
  send(r, "next", 100);
  send(r, "pause", 200);
  send(r, "resume", 400);
  send(r, "speed", 500);
  send(r, "back", 600);
  assert.deepEqual(r.evaluate().animations.a1.temporal.life, [2050, 3]);
  const b = C.restore(project, r.snapshot());
  r.advanceTo(1000);
  b.advanceTo(1000);
  assert.deepEqual(r.snapshot(), b.snapshot());
  assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test("P04", "failed macrostep rolls back every persisted member and log", () => {
  const { r } = setup((x) => {
    x.objects.push({ id: "later", kind: "shape", initial: false });
    x.animations = [anim("f", { count: 1 })];
    x.states[0].transitions.push({
      id: "badEdge",
      event: "bad",
      target: "b",
      actions: [
        inc(),
        { op: "random", variable: "r", stream: "z" },
        { op: "create", id: "later", templateId: "obj" },
        { op: "start", id: "f" },
        schedule("new", "tick", 100),
        { op: "assert", guard: { op: "not", arg: { op: "true" } } },
      ],
    });
  });
  const before = r.snapshot(),
    log = r.exportLog();
  assert.throws(() => send(r, "bad"));
  assert.deepEqual(r.snapshot(), before);
  assert.deepEqual(r.exportLog(), log);
});
test("P05", "successful boundary prefix survives failing later boundary and replays", () => {
  const { project, r } = setup((x) => {
    x.states[0].entry = [schedule("ok", "go"), schedule("bad", "bad")];
    x.states[0].on = [
      { event: "go", actions: [inc()] },
      {
        event: "bad",
        actions: [inc(), { op: "assert", guard: { op: "not", arg: { op: "true" } } }],
      },
    ];
  });
  assert.throws(() => r.advanceTo(20));
  assert.equal(r.snapshot().state.t, 10);
  assert.equal(r.snapshot().state.content.variables.n, 1);
  assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test(
  "P06",
  "multiple instances of one definition have unique UID/startOrdinal and exact continuation",
  () => {
    const { project, r } = setup((x) => {
      x.animations = [anim("f", { count: 1, fill: "restore" })];
      for (const s of x.states) s.on = [{ event: "spawn", actions: [{ op: "start", id: "f" }] }];
    });
    for (let i = 0; i < 8; i++) send(r, "spawn", i * 20);
    const as = Object.values(r.evaluate().animations);
    assert.equal(new Set(as.map((a) => a.uid)).size, 8);
    assert.equal(new Set(as.map((a) => a.startOrdinal)).size, 8);
    const b = C.restore(project, r.snapshot());
    r.advanceTo(2000);
    b.advanceTo(2000);
    assert.deepEqual(r.snapshot(), b.snapshot());
    assert.equal(Object.keys(r.snapshot().state.content.terminal).length, 0);
  },
);
test("P07", "Back restores pre-exit content and preserves session counters/high-water", () => {
  const { r } = setup((x) => {
    x.states[0].entry = [inc()];
    x.states[0].exit = [inc()];
    x.states[1].entry = [inc()];
  });
  const saved = r.snapshot().state;
  send(r, "next", 10);
  const high = r.snapshot().state;
  send(r, "back", 20);
  const s = r.snapshot().state;
  assert.equal(s.content.variables.n, saved.content.variables.n);
  assert.equal(s.t, 20);
  assert.equal(s.rootSeq, 2);
  assert.ok(s.commitSeq > high.commitSeq);
  assert.equal(s.allocator.visit, high.allocator.visit);
  assert.equal(s.content.visitUid, saved.content.visitUid);
  assert.equal(s.content.noteId, "na");
});
test("P08", "history cap, consecutive Back, new branch and empty history are atomic", () => {
  const { r } = setup((x) => {
    x.budget = { history: 3 };
  });
  for (let i = 0; i < 8; i++) send(r, "next", i);
  assert.equal(r.snapshot().state.history.length, 3);
  for (let i = 0; i < 3; i++) send(r, "back", 10 + i);
  const before = r.snapshot();
  assert.throws(() => send(r, "back", 12));
  assert.deepEqual(r.snapshot(), before);
  send(r, "next", 13);
  assert.equal(r.snapshot().state.history.length, 1);
});
test("P09", "terminal ledger is released when last active historical reference is evicted", () => {
  const { r } = setup((x) => {
    x.budget = { history: 2 };
    x.animations = [anim("f", { count: 1, fill: "restore" })];
    x.states[0].entry = [{ op: "start", id: "f" }];
  });
  send(r, "next", 10);
  r.advanceTo(1000);
  assert.ok(r.snapshot().state.content.terminal.a1);
  send(r, "next", 1100);
  send(r, "next", 1200);
  assert.equal(r.snapshot().state.content.terminal.a1, undefined);
});
test("P10", "boundary budget preserves backlog and no ticks are lost on resumed advances", () => {
  const { project, r } = setup((x) => {
    x.budget = { boundaries: 2 };
    x.simulation = { stepUs: 10, actions: [inc()] };
  });
  assert.throws(() => r.advanceTo(50));
  assert.equal(r.snapshot().state.t, 20);
  assert.throws(() => r.advanceTo(50));
  r.advanceTo(50);
  assert.equal(r.snapshot().state.content.variables.n, 5);
  assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
});
test("P11", "Gate uses Session time during Content pause; hold leaves clock running", () => {
  const { r } = setup((x) => {
    x.states[0].entry = [
      { op: "gate", events: ["next"], durationUs: 100 },
      schedule("aut", "go", 10),
    ];
    x.states[0].transitions.push({ id: "auto", event: "go", target: "b" });
  });
  send(r, "pause-content", 1);
  r.advanceTo(101);
  send(r, "next", 101);
  assert.equal(r.evaluate().stateId, "b");
  send(r, "back", 102);
  send(r, "resume-content", 102);
  send(r, "hold-progression", 102, { held: true });
  r.advanceTo(200);
  assert.equal(r.evaluate().stateId, "a");
  assert.equal(r.snapshot().state.content.deferred.type, "go");
  send(r, "hold-progression", 200, { held: false });
  assert.equal(r.evaluate().stateId, "b");
});
test("P12", "snapshot/project/evaluate/log returned data cannot alias Runtime", () => {
  const { r } = setup((x) => {
    x.animations = [anim("f")];
    x.states[0].entry = [{ op: "start", id: "f" }];
  });
  const before = r.snapshot();
  const snap = r.snapshot(),
    view = r.evaluate(),
    proj = r.project,
    log = r.exportLog();
  snap.state.content.variables.n = 99;
  view.animations.a1.tracks[0].keys[0].value = 99;
  proj.definition.animations.length = 0;
  log.initial.state.t = 99;
  assert.deepEqual(r.snapshot(), before);
});
test("P13", "inline, split, normalized JSON and no-op Patch have identical hash", async () => {
  const doc = d(),
    parts = new Map([
      ["s/a.json", JSON.stringify(doc.states[0])],
      ["s/b.json", JSON.stringify([doc.states[1]])],
    ]);
  const a = P.compileProject(doc);
  const b = await P.loadProject(
    { ...doc, states: { files: ["s/b.json", "s/a.json"] } },
    async (p) => parts.get(p),
  );
  assert.equal(a.hash, b.hash);
  assert.equal(a.hash, P.compileProject(P.projectJson(a)).hash);
  assert.equal(
    a.hash,
    P.applyPatch(a, { baseHash: a.hash, operations: [] }, { dryRun: true }).project.hash,
  );
});
test("P14", "multi-operation failing Patch and dry-run preserve all inputs", () => {
  const { project } = setup();
  const before = C.copy(project),
    patch = {
      baseHash: project.hash,
      operations: [
        { collection: "objects", id: "obj", op: "remove" },
        {
          collection: "states",
          id: "a",
          op: "set",
          value: { id: "a", transitions: [{ id: "bad", event: "next", target: "missing" }] },
        },
      ],
    };
  const saved = C.copy(patch);
  assert.throws(() => P.applyPatch(project, patch));
  assert.deepEqual(project, before);
  assert.deepEqual(patch, saved);
  assert.throws(() => P.applyPatch(project, { baseHash: "bad", operations: [] }));
  const good = P.applyPatch(
    project,
    {
      baseHash: project.hash,
      operations: [
        { collection: "notes", id: "na", op: "set", value: { id: "na", script: "updated" } },
      ],
    },
    { dryRun: true },
  );
  assert.equal(good.dryRun, true);
  assert.deepEqual(project, before);
});
test("P15", "malformed project, duplicate ID/ref/cycle/unknown version/unsafe input reject", () => {
  for (const edit of [
    (x) => (x.schemaVersion = 2),
    (x) => x.states.push({ id: "a" }),
    (x) => (x.states[0].transitions[0].target = "missing"),
    (x) => (x.objects = [{ id: "g", kind: "group", parentId: "g" }]),
    (x) => (x.extra = 1),
    (x) => (x.variables[0].initial = Infinity),
    (x) =>
      (x.animations = [
        anim("f", {
          tracks: [
            {
              property: "text",
              composition: "Add",
              keys: [
                { offsetUs: 0, value: "a" },
                { offsetUs: 1000, value: "b" },
              ],
            },
          ],
        }),
      ]),
  ]) {
    const doc = d();
    edit(doc);
    assert.throws(() => P.compileProject(doc));
  }
  for (const text of [
    '{"a":1,"a":2}',
    '{"__proto__":{}}',
    '{"constructor":{}}',
    '"\\ud800"',
    "1e999",
  ])
    assert.throws(() => C.parseJson(text));
  let getters = 0;
  const obj = {};
  Object.defineProperty(obj, "x", {
    enumerable: true,
    get() {
      getters++;
      return 1;
    },
  });
  assert.throws(() => C.canonical(obj));
  assert.equal(getters, 0);
});
test("P16", "path validation refuses traversal and URL input before resolver IO", async () => {
  for (const path of [
    "../a.json",
    "/a.json",
    "a//b",
    "a/./b",
    "a\\b",
    "https://example.com/a",
    "file:a",
    "a\0b",
  ]) {
    let reads = 0;
    await assert.rejects(
      P.loadProject({ ...d(), states: { files: [path] } }, async () => {
        reads++;
        return "{}";
      }),
    );
    assert.equal(reads, 0);
  }
});
test(
  "P17",
  "canonical serialization and SHA-256 agree with independent standard implementation",
  () => {
    const cases = [
      null,
      true,
      0,
      -0,
      1e30,
      1e-7,
      "日本語😀",
      { z: 1, a: "x", arr: [1, true, null] },
      { "\u20ac": "e", "\ud83d\ude00": "smile", "\r": "return" },
    ];
    for (const value of cases) {
      assert.equal(C.hash(value), createHash("sha256").update(C.canonical(value)).digest("hex"));
      assert.equal(JSON.stringify(JSON.parse(C.canonical(value))), C.canonical(value));
    }
    return { vectors: cases.length };
  },
);
test("P18", "malformed Snapshot/Log/version/token/finite time reject", () => {
  const { project, r } = setup();
  for (const t of [NaN, Infinity, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => r.advanceTo(t));
  for (const edit of [
    (s) => (s.runtimeVersion = 2),
    (s) => (s.projectHash = "wrong"),
    (s) => (s.stateHash = "wrong"),
    (s) => (s.state.allocator.visit = 0),
  ]) {
    const s = r.snapshot();
    edit(s);
    assert.throws(() => C.restore(project, s));
  }
  for (const edit of [
    (l) => (l.runtimeVersion = 2),
    (l) => (l.projectHash = "wrong"),
    (l) => l.operations.push({ kind: "bad", hash: "x" }),
  ]) {
    const l = r.exportLog();
    edit(l);
    assert.throws(() => C.replay(project, l));
  }
  send(r, "next");
  send(r, "back");
  const s = r.snapshot();
  assert.throws(() =>
    r.dispatch({ type: "next", timeUs: 0, rootSeq: 3, payload: {}, expectedEpoch: 0 }),
  );
  assert.deepEqual(r.snapshot(), s);
});
test("P19", "visual modes are logically equivalent and Custom target fallback is finite", () => {
  const hashes = [];
  for (const mode of ["Instant", "Reverse", "Custom"]) {
    const { r } = setup((x) => (x.visuals = [{ id: "v", durationUs: 100, targets: ["obj"] }]));
    send(r, "next");
    const result = r.dispatch(
      { type: "back", timeUs: 0, rootSeq: 2, payload: {} },
      { mode, ...(mode === "Custom" ? { templateId: "v" } : {}) },
    );
    assert.equal(result.visual.cancelPrevious, true);
    hashes.push(r.stateHash());
  }
  assert.equal(new Set(hashes).size, 1);
});
test(
  "P20",
  "generated mixed sessions preserve partition determinism, Exact continuation and Replay",
  () => {
    let operations = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let x = seed;
      const rand = () => {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return x >>> 0;
      };
      const { project, r } = setup((doc) => {
        doc.animations = [
          anim("f", { count: 1, fill: "restore" }),
          anim("loop", { historyTimePolicy: "restore", rate: [2, 3] }),
        ];
        doc.states[0].entry = [{ op: "start", id: "loop" }];
        for (const s of doc.states)
          s.on = [
            { event: "go", actions: [inc(), { op: "random", variable: "r", stream: "z" }] },
            { event: "spawn", actions: [{ op: "start", id: "f" }] },
          ];
      });
      const partition = C.restore(project, r.snapshot());
      let t = 0;
      for (let i = 0; i < 40; i++) {
        t += rand() % 100;
        const c = r.snapshot().state;
        let type = ["next", "go", "spawn", "pause-content", "resume-content", "hold-progression"][
          rand() % 6
        ];
        if (c.history.length && rand() % 4 === 0) type = "back";
        const payload = type === "hold-progression" ? { held: Boolean(rand() % 2) } : {};
        if (t > c.t) partition.advanceTo(c.t + Math.floor((t - c.t) / 2));
        send(r, type, t, payload);
        send(partition, type, t, payload);
        assert.equal(r.stateHash(), partition.stateHash());
        assert.equal(r.stateHash(), C.logicalHash(r.snapshot().state));
        const exact = C.restore(project, r.snapshot());
        assert.deepEqual(exact.snapshot(), r.snapshot());
        operations++;
      }
      assert.equal(C.replay(project, r.exportLog()).stateHash(), r.stateHash());
    }
    return { seeds: 10, operations };
  },
);
test("P21", "Runtime scope/default/override matrix applies selection to actual Back", () => {
  let combinations = 0;
  for (const scope of ["Session", "State", "Object", "Manual"])
    for (const policy of [null, "continue", "restore", "restart"]) {
      const { r } = setup((x) => {
        x.animations = [anim("f", { scope, ...(policy ? { historyTimePolicy: policy } : {}) })];
        x.states[0].entry = [{ op: "start", id: "f" }];
      });
      send(r, "next", 200);
      send(r, "back", 800);
      const expected =
        policy === "restart"
          ? 0
          : (policy === "continue" || (!policy && scope === "Session")) && scope !== "State"
            ? 800
            : 200;
      assert.deepEqual(
        r.evaluate().animations.a1.temporal.life,
        [expected, 1],
        scope + "/" + policy,
      );
      assert.equal(r.evaluate().animations.a1.uid, "a1");
      combinations++;
    }
  return { combinations };
});
test("P22", "explicitly stopped current falls back to saved UID/time, with diagnostic", () => {
  const { r } = setup((x) => {
    x.animations = [anim("f")];
    x.states[0].entry = [{ op: "start", id: "f" }];
    x.states[1].entry = [{ op: "stop", uid: "a1" }];
  });
  send(r, "next", 200);
  const result = send(r, "back", 800);
  assert.deepEqual(r.evaluate().animations.a1.temporal.life, [200, 1]);
  assert.ok(result.diagnostics.some((d) => d.code === "animation.continue-fallback"));
});

test("H01-extra", "cancel, mixed FIFO and reentry invalidate only reservation deliveries", () => {
  const { r } = setup((x) => {
    x.events.push(...["one", "two", "three"].map((id) => ({ id, fields: {} })));
    x.states[0].on = [
      {
        event: "go",
        actions: [
          { op: "raise", event: ev("one") },
          schedule("cancelled", "tick", 0),
          { op: "cancel", id: "cancelled" },
          schedule("stale", "tick", 0, { scope: "Object", objectId: "obj" }),
          { op: "remove", id: "obj" },
          schedule("valid", "two", 0),
          { op: "raise", event: ev("three") },
        ],
      },
    ];
  });
  assert.deepEqual(send(r, "go").trace, ["go", "one", "two", "three"]);
  const q = setup((x) => {
    x.states[0].transitions = [
      {
        id: "self",
        event: "go",
        target: "a",
        reenter: true,
        actions: [schedule("session", "tick", 0)],
      },
    ];
    x.states[0].on = [
      { event: "go", actions: [schedule("oldVisit", "tick", 0, { scope: "State" })] },
    ];
  });
  assert.deepEqual(send(q.r, "go").trace, ["go", "tick"]);
  assert.equal(q.r.snapshot().state.content.visitUid, "v2");
});
test("H01-atomic", "same-ID regeneration is rejected and restores the complete transaction", () => {
  const { r } = setup((x) => {
    x.states[0].on = [
      {
        event: "go",
        actions: [
          schedule("old", "tick", 0, { scope: "Object", objectId: "obj" }),
          { op: "remove", id: "obj" },
          { op: "create", id: "obj", templateId: "obj" },
        ],
      },
    ];
  });
  const before = r.snapshot(),
    log = r.exportLog();
  assert.throws(
    () => send(r, "go"),
    (e) => e.code === "object.reused",
  );
  assert.deepEqual(r.snapshot(), before);
  assert.deepEqual(r.exportLog(), log);
});
test(
  "H02-matrix",
  "saved terminal selects all policies and all persistent scopes in actual Back",
  () => {
    for (const scope of ["Session", "Object", "Manual"])
      for (const policy of ["continue", "restore", "restart"]) {
        const { r } = setup((x) => {
          x.animations = [
            anim("f", {
              scope,
              count: 1,
              fill: "restore",
              historyTimePolicy: policy,
              phaseUs: 100,
            }),
          ];
          x.states[0].entry = [{ op: "start", id: "f" }];
        });
        send(r, "next", 200);
        r.advanceTo(1000);
        send(r, "next", 1100);
        const start = r.snapshot().state.history.at(-1).content.terminal.a1.startOrdinal;
        const result = send(r, "back", 1200),
          c = r.snapshot().state.content;
        assert.deepEqual(result.trace, ["back"]);
        if (policy === "restart") {
          assert.equal(c.animations.a1.temporal.status, "active");
          assert.deepEqual(c.animations.a1.temporal.life, [0, 1]);
          assert.deepEqual(c.animations.a1.temporal.sample, [100, 1]);
          assert.equal(c.animations.a1.startOrdinal, start);
          assert.equal(c.timers.filter((t) => t.animationUid === "a1").length, 1);
        } else {
          assert.equal(c.animations.a1, undefined);
          assert.equal(c.terminal.a1.temporal.status, "completed");
          assert.equal(c.timers.filter((t) => t.animationUid === "a1").length, 0);
        }
      }
  },
);
test(
  "H03-extra",
  "terminal stop releases only selected UID and rolls back on later failure",
  () => {
    const { r } = setup((x) => {
      x.animations = [anim("f", { count: 1, fill: "restore" })];
      x.states[0].entry = [
        { op: "start", id: "f" },
        { op: "start", id: "f" },
      ];
      x.states[1].on = [
        {
          event: "bad",
          actions: [
            { op: "stop", uid: "a1" },
            { op: "assert", guard: { op: "not", arg: { op: "true" } } },
          ],
        },
        { event: "stop", actions: [{ op: "stop", uid: "a1" }] },
      ];
    });
    send(r, "next", 200);
    r.advanceTo(1000);
    const before = r.snapshot();
    assert.throws(() => send(r, "bad", 1000));
    assert.deepEqual(r.snapshot(), before);
    send(r, "stop", 1000);
    assert.equal(r.snapshot().state.content.terminal.a1, undefined);
    assert.ok(r.snapshot().state.content.terminal.a2);
    send(r, "back", 1200);
    assert.deepEqual(r.evaluate().animations.a1.temporal.life, [200, 1]);
    assert.equal(r.evaluate().animations.a2, undefined);
  },
);
test(
  "H04-shapes",
  "all Record containers, required/unknown fields and immutable bindings validate on import",
  () => {
    const { project, r } = setup((x) => {
      x.animations = [anim("f", { count: 1, scope: "Object" })];
      x.states[0].entry = [{ op: "start", id: "f" }, schedule("timer", "tick")];
    });
    const mutations = [
      (s) => (s.state.allocator.usedIds = []),
      ...["variables", "random", "objects", "animations", "terminal"].map(
        (key) => (s) => (s.state.content[key] = []),
      ),
      (s) => (s.state.history = {}),
      (s) => (s.state.content.timers = {}),
      (s) => (s.state.content.clock.extra = 1),
      (s) => delete s.state.content.simulation.tick,
      (s) => (s.state.content.objects.obj.base = []),
      (s) => (s.state.content.animations.a1.temporal.rate = [1, 1, 1]),
      (s) => (s.state.content.animations.a1.tracks = []),
      (s) => (s.state.content.timers[0].event = { type: "tick", payload: {} }),
      (s) => (s.state.content.objects.obj.parentId = false),
      (s) => (s.state.content.simulation.extra = 1),
    ];
    for (const mutate of mutations) {
      const s = r.snapshot();
      mutate(s);
      assert.throws(() => C.restore(project, rehash(s)));
    }
    let calls = 0;
    const s = r.snapshot();
    Object.defineProperty(s, "state", {
      enumerable: true,
      get() {
        calls++;
        return {};
      },
    });
    assert.throws(() => C.restore(project, s));
    assert.equal(calls, 0);
  },
);
test("H04-boundary", "same-time pending timer in a successful prefix is a valid import", () => {
  const { project, r } = setup((x) => {
    x.animations = [anim("f", { count: 1, durationUs: 1000 })];
    x.states[0].entry = [schedule("first", "go", 1000), { op: "start", id: "f" }];
    x.budget = { boundaries: 1 };
  });
  assert.throws(
    () => r.advanceTo(1000),
    (e) => e.code === "runtime.budget",
  );
  const b = C.restore(project, r.snapshot());
  assert.deepEqual(b.advanceTo(1000).trace, ["animation.complete"]);
  assert.equal(b.snapshot().state.t, 1000);
});
test(
  "M01-all",
  "root-only controls and Runtime completion cannot be synthesized by project actions",
  () => {
    for (const type of [
      "back",
      "pause-content",
      "resume-content",
      "emergency-stop",
      "hold-progression",
      "animation.complete",
    ])
      for (const op of ["raise", "schedule"]) {
        assert.throws(
          () =>
            setup((x) => {
              const event =
                type === "hold-progression"
                  ? { type, payload: { held: true } }
                  : type === "animation.complete"
                    ? { type, payload: { uid: "a1", definitionId: "f" } }
                    : ev(type);
              x.states[0].entry = [
                op === "raise" ? { op, event } : { ...schedule("x", "go"), event },
              ];
            }),
          (e) => e.code === "event.internal",
        );
      }
    const { r } = setup();
    assert.throws(
      () =>
        r.dispatch({
          type: "animation.complete",
          payload: { uid: "a1", definitionId: "f" },
          timeUs: 0,
          rootSeq: 1,
        }),
      (e) => e.code === "event.root",
    );
  },
);
test(
  "M03-combination",
  "far-future Content deadline does not block resume, cancel, Back or Restore",
  () => {
    const { project, r } = setup((x) => {
      x.states[0].entry = [schedule("far", "tick", Number.MAX_SAFE_INTEGER)];
      for (const s of x.states) s.on = [{ event: "go", actions: [{ op: "cancel", id: "far" }] }];
    });
    send(r, "pause-content", 1);
    send(r, "resume-content", 2);
    send(r, "next", 3);
    send(r, "back", 4);
    const b = C.restore(project, r.snapshot());
    send(r, "go", 5);
    send(b, "go", 5);
    assert.deepEqual(r.snapshot(), b.snapshot());
    assert.equal(r.snapshot().state.content.timers.length, 0);
  },
);
test(
  "M05-edit",
  "dotted custom event add/set/remove, builtin restriction and Patch atomicity",
  () => {
    const { project } = setup();
    const add = {
      baseHash: project.hash,
      operations: [
        {
          collection: "events",
          id: "custom.event",
          op: "add",
          value: { id: "custom.event", fields: {} },
        },
      ],
    };
    const p = P.applyPatch(project, add, { dryRun: true }).project;
    assert.equal(
      project.definition.events.some((e) => e.id === "custom.event"),
      false,
    );
    const q = P.applyPatch(p, {
      baseHash: p.hash,
      operations: [{ collection: "events", id: "custom.event", op: "remove" }],
    }).project;
    assert.equal(q.hash, project.hash);
    const before = C.copy(project);
    assert.throws(() =>
      P.applyPatch(project, {
        baseHash: project.hash,
        operations: [
          {
            collection: "events",
            id: "animation.complete",
            op: "set",
            value: { id: "animation.complete", fields: {} },
          },
        ],
      }),
    );
    assert.deepEqual(project, before);
    for (const id of ["constructor", "__proto__", "x y", ".bad"])
      assert.throws(() => setup((x) => x.events.push({ id, fields: {} })));
  },
);
test("M06-noop", "500001 no-op advances remain compact, exportable and replayable", () => {
  const { project, r } = setup();
  for (let i = 0; i < 500001; i++) r.advanceTo(0);
  const log = r.exportLog();
  assert.equal(log.operations.length, 0);
  assert.equal(C.replay(project, log).stateHash(), r.stateHash());
});
test(
  "M06-growing",
  "500001 progressing advances preserve watermark with bounded record count",
  () => {
    const { project, r } = setup();
    for (let i = 0; i < 500001; i++) r.advanceTo(i);
    const log = r.exportLog();
    assert.equal(log.operations.length, 1);
    assert.equal(log.operations[0].timeUs, 500000);
    const b = C.replay(project, log);
    assert.equal(b.stateHash(), r.stateHash());
    assert.equal(b.snapshot().state.t, 500000);
  },
);
test(
  "M06-segments",
  "mixed long sessions use bounded chunks and JSON Lines without losing Back or prefixes",
  () => {
    const { project, r } = setup((x) => {
      x.states[0].entry = [schedule("timer", "tick", 10)];
      for (const s of x.states)
        s.on = [
          { event: "go", actions: [inc(), schedule("pulse", "tick", 5, { domain: "session" })] },
        ];
    });
    for (let i = 0; i < 5000; i++) {
      send(r, "next", i * 10);
      send(r, "back", i * 10);
      send(r, "go", i * 10);
    }
    const log = r.exportLog();
    assert.equal(log.formatVersion, 3);
    assert.ok(log.chunks.length >= 3);
    const b = C.replay(project, log);
    assert.equal(b.stateHash(), r.stateHash());
    const c = C.replayLogLines(project, r.exportLogLines());
    assert.equal(c.stateHash(), r.stateHash());
    assert.deepEqual(c.snapshot().state.content, r.snapshot().state.content);
    log.chunks[0] = "[]";
    assert.throws(() => C.replay(project, log));
  },
);
test(
  "M06-immutability",
  "captured export lines and untrusted segmented inputs cannot alias or execute accessors",
  () => {
    const { project, r } = setup();
    send(r, "go", 10);
    const lines = r.exportLogLines();
    send(r, "next", 20);
    assert.equal(C.replayLogLines(project, lines).snapshot().state.t, 10);
    let calls = 0;
    const log = {
      formatVersion: 3,
      runtimeVersion: 1,
      projectHash: project.hash,
      initial: r.snapshot(),
      end: r.exportLog().end,
      chunks: [],
    };
    Object.defineProperty(log, "chunks", {
      enumerable: true,
      get() {
        calls++;
        return [];
      },
    });
    assert.throws(() => C.replay(project, log));
    assert.equal(calls, 0);
    const malformed = {
      formatVersion: 3,
      runtimeVersion: 1,
      projectHash: project.hash,
      initial: r.snapshot(),
      end: r.exportLog().end,
      chunks: ['[{"kind":"unknown"}]'],
    };
    assert.throws(() => C.replay(project, malformed));
  },
);

test(
  "M04-sharing",
  "writes to existing objects, streams and animations cannot mutate history or escape rollback",
  () => {
    const { r } = setup((x) => {
      x.animations = [anim("f")];
      x.states[0].entry = [{ op: "start", id: "f" }];
      for (const s of x.states)
        s.on = [
          {
            event: "go",
            actions: [
              { op: "set-object", id: "obj", property: "x", value: { literal: 42 } },
              { op: "random", variable: "r", stream: "packets" },
              { op: "control", uid: "a1", rate: [2, 1] },
            ],
          },
          {
            event: "bad",
            actions: [
              { op: "set-object", id: "obj", property: "x", value: { literal: 999 } },
              { op: "random", variable: "r", stream: "packets" },
              { op: "control", uid: "a1", paused: true },
              { op: "assert", guard: { op: "not", arg: { op: "true" } } },
            ],
          },
        ];
    });
    send(r, "go", 100);
    send(r, "next", 200);
    const before = r.snapshot(),
      log = r.exportLog();
    assert.throws(() => send(r, "bad", 200));
    assert.deepEqual(r.snapshot(), before);
    assert.deepEqual(r.exportLog(), log);
    send(r, "back", 300);
    assert.equal(r.evaluate().objects.obj.base.x, 42);
    assert.deepEqual(r.snapshot().state.content.random, before.state.history[0].content.random);
  },
);

test(
  "M06-prefix",
  "segmented Replay preserves a successful boundary prefix after budget failure",
  () => {
    const { project, r } = setup((x) => {
      x.budget = { boundaries: 1 };
      x.simulation = { stepUs: 10, actions: [inc()] };
      x.states[0].on = [{ event: "go", actions: [inc()] }];
    });
    for (let i = 0; i < 4500; i++) send(r, "go", 0);
    assert.throws(
      () => r.advanceTo(30),
      (e) => e.code === "runtime.budget",
    );
    assert.equal(r.snapshot().state.t, 10);
    const log = r.exportLog();
    assert.equal(log.formatVersion, 3);
    assert.equal(C.replay(project, log).stateHash(), r.stateHash());
    assert.equal(C.replayLogLines(project, r.exportLogLines()).stateHash(), r.stateHash());
  },
);

test(
  "H04-own-records",
  "prototype-named IDs and streams use own entries, absent stop/remove reject",
  () => {
    const { r } = setup((x) => {
      x.objects.push({ id: "toString", kind: "shape", initial: false });
      x.states[0].on = [
        { event: "go", actions: [{ op: "random", variable: "r", stream: "toString" }] },
        { event: "stop", actions: [{ op: "stop", uid: "toString" }] },
        { event: "bad", actions: [{ op: "remove", id: "toString" }] },
      ];
    });
    send(r, "go");
    assert.equal(r.snapshot().state.content.random.toString.calls, 1);
    const before = r.snapshot();
    assert.throws(
      () => send(r, "stop"),
      (e) => e.code === "reference.animation",
    );
    assert.throws(
      () => send(r, "bad"),
      (e) => e.code === "reference.object",
    );
    assert.deepEqual(r.snapshot(), before);
  },
);
