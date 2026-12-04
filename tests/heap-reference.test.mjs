import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

// Linear reference over the authoritative pending array; does not read product heap/index internals.
let boundaries = 0,
  operations = 0,
  hashChecks = 0;
const scenario = (name, _category, run) =>
  test(name, (context) => {
    const before = { boundaries, operations, hashChecks };
    run();
    if (operations !== before.operations)
      context.diagnostic(
        JSON.stringify({
          boundaries: boundaries - before.boundaries,
          operations: operations - before.operations,
          hashChecks: hashChecks - before.hashChecks,
        }),
      );
  });
const ev = (type, payload = {}) => ({ type, payload });
const inc = (variable = "n", by = 1) => ({ op: "increment", variable, by });
const sch = (id, type = "hit", delayUs = 1, scope = "Session", domain = "content", extra = {}) => ({
  op: "schedule",
  id,
  event: ev(type),
  delayUs,
  scope,
  domain,
  ...extra,
});
const anim = (id = "f", extra = {}) => ({
  id,
  targetId: "obj",
  scope: "Session",
  durationUs: 100,
  tracks: [
    {
      property: "x",
      keys: [
        { offsetUs: 0, value: 0 },
        { offsetUs: 100, value: 10 },
      ],
    },
  ],
  ...extra,
});
function doc() {
  return {
    schemaVersion: 1,
    projectId: "audit2",
    entryStateId: "a",
    variables: [
      { id: "n", type: "number", initial: 0 },
      { id: "r", type: "number", initial: 0 },
    ],
    events: ["go", "hit", "one", "two", "three", "start", "stop", "speed", "bad", "blocked"].map(
      (id) => ({ id, fields: {} }),
    ),
    objects: [{ id: "obj", kind: "shape", base: { x: 0 } }],
    notes: [
      { id: "na", script: "alpha" },
      { id: "nb", script: "beta" },
    ],
    states: [
      { id: "a", notesRef: "na", transitions: [{ id: "ab", event: "next", target: "b" }] },
      { id: "b", notesRef: "nb", transitions: [{ id: "bc", event: "next", target: "c" }] },
      { id: "c", transitions: [{ id: "ca", event: "next", target: "a" }] },
    ],
  };
}
function setup(edit = () => {}, seed = 73) {
  const d = doc();
  edit(d);
  const project = compileProject(d);
  return { d, project, r: C.createRuntime(project, { seed }) };
}
const send = (r, type, t = r.snapshot().state.t, payload = {}) =>
  r.dispatch({ type, payload, timeUs: t, rootSeq: r.snapshot().state.rootSeq + 1 });
// Independent canonical serializer + Node standard SHA-256. No product canonical/cache is used.
function jcs(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(jcs).join(",")}]`;
  return (
    "{" +
    Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${jcs(v[k])}`)
      .join(",") +
    "}"
  );
}
const independentHash = (s) =>
  createHash("sha256")
    .update(jcs({ ...s, commitSeq: 0 }))
    .digest("hex");
const checkHash = (r) => assert.equal(r.stateHash(), independentHash(r.snapshot().state));
function choices(s, target) {
  const clock = s.content.clock;
  return s.content.timers
    .flatMap((t) => {
      if (t.domain === "content" && clock.paused) return [];
      const time =
        t.domain === "session"
          ? BigInt(t.dueUs)
          : BigInt(clock.anchorT) + BigInt(t.dueUs) - BigInt(clock.anchorC);
      return time <= BigInt(target) ? [{ t, time }] : [];
    })
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : a.t.ordinal - b.t.ordinal));
}
for (const seed of [1, 7, 73, 177, 65537])
  scenario(`heap-linear-seed-${seed}`, "heap/cache", () => {
    const { r, project } = setup((d) => {
      d.animations = [anim("finite", { count: 4, gapUs: 7 }), anim("loop")];
      d.states[0].entry = [
        { op: "start", id: "finite" },
        { op: "start", id: "loop" },
      ];
      d.simulation = { stepUs: 31, actions: [inc()] };
      d.events.push({ id: "arm", fields: { delay: "number" } }, { id: "cancel", fields: {} });
      for (const s of d.states) {
        s.on = [
          {
            event: "arm",
            actions: [
              { op: "cancel", id: "slot" },
              { ...sch("slot", "hit", 1, "Session"), delayUs: 7 },
            ],
          },
          { event: "cancel", actions: [{ op: "cancel", id: "slot" }] },
          { event: "speed", actions: [{ op: "control", uid: "a2", rate: [2, 3] }] },
          { event: "hit", actions: [inc("n", 3)] },
        ];
        s.entry = [
          ...(s.entry || []),
          sch(`wall${s.id}`, "one", 13, "State", "session"),
          sch(`local${s.id}`, "two", 13, "State", "content"),
        ];
      }
    }, seed);
    let x = seed >>> 0;
    const rand = () => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x >>> 8;
    };
    function advance(t) {
      for (let guard = 0; ; guard++) {
        assert.ok(guard < 1000);
        const s = r.snapshot().state,
          c = choices(s, t)[0];
        if (!c) break;
        assert.ok(c.time >= BigInt(s.t));
        r.replayBoundary(Number(c.time), c.t.uid);
        boundaries++;
        checkHash(r);
        hashChecks++;
      }
      const out = r.advanceTo(t);
      assert.deepEqual(out.trace, []);
      operations++;
      checkHash(r);
      hashChecks++;
    }
    for (let i = 0; i < 160; i++) {
      advance(r.snapshot().state.t + (rand() % 23));
      const s = r.snapshot().state;
      let type = [
        "arm",
        "cancel",
        "next",
        "back",
        "pause-content",
        "resume-content",
        "speed",
        "go",
      ][rand() % 8];
      if (type === "back" && !s.history.length) type = "go";
      if (type === "speed" && !s.content.animations.a2) type = "go";
      send(r, type, s.t, type === "arm" ? { delay: 7 } : {});
      operations++;
      checkHash(r);
      hashChecks++;
      if (i % 20 === 0) {
        const q = C.restore(project, r.snapshot());
        assert.deepEqual(q.snapshot(), r.snapshot());
        const a = r.evaluate(s.t),
          b = q.evaluate(s.t);
        assert.deepEqual(a, b);
        hashChecks++;
      }
    }
    const snap = r.snapshot(),
      replayed = C.replay(project, r.exportLog());
    assert.equal(replayed.stateHash(), r.stateHash());
    checkHash(replayed);
    const copy = C.restore(project, snap);
    send(copy, "go");
    send(r, "go");
    assert.deepEqual(copy.snapshot(), r.snapshot());
    return { operations: 320, finalTime: r.snapshot().state.t };
  });
scenario("partition-seeds", "determinism", () => {
  for (const seed of [1, 17, 73, 101]) {
    const edit = (d) => {
      d.animations = [anim("loop")];
      d.states[0].entry = [{ op: "start", id: "loop" }, sch("t", "hit", 77)];
      d.states[0].on = [
        { event: "hit", actions: [{ op: "random", variable: "r", stream: "named" }, inc()] },
      ];
      d.simulation = { stepUs: 19, actions: [inc()] };
    };
    const a = setup(edit, seed),
      b = setup(edit, seed);
    a.r.advanceTo(250);
    for (const t of [0, 7, 19, 34, 77, 78, 101, 150, 249, 250]) {
      b.r.advanceTo(t);
      b.r.evaluate(t);
      b.r.evaluate(0);
      checkHash(b.r);
    }
    assert.equal(a.r.stateHash(), b.r.stateHash());
    assert.notEqual(a.r.snapshot().state.commitSeq, b.r.snapshot().state.commitSeq);
    checkHash(a.r);
  }
});
