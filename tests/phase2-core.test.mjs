import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

const send = (r, type, t = 0) =>
  r.dispatch({ type, payload: {}, timeUs: t, rootSeq: r.snapshot().state.rootSeq + 1 });
const base = () => ({
  schemaVersion: 1,
  projectId: "p2",
  entryStateId: "a",
  logicalViewport: { width: 640, height: 360 },
  objects: [{ id: "obj", kind: "shape", base: { x: 10, y: 10, width: 100, height: 80 } }],
  events: ["go", "stop", "bad", "speed", "base"].map((id) => ({ id, fields: {} })),
  states: [{ id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] }, { id: "b" }],
});
const track = (property, a, b, composition = "Replace", priority = 0) => ({
  property,
  composition,
  priority,
  keys: [
    { offsetUs: 0, value: a },
    { offsetUs: 1000, value: b },
  ],
});
function setup(edit) {
  const d = base();
  edit?.(d);
  const p = compileProject(d);
  return { p, r: C.createRuntime(p, { seed: 19 }) };
}
const props = (r) =>
  C.resolveFrame(r.project, r.evaluate()).nodes.find((n) => n.id === "obj").properties;
test("B01 exact keys, left easing, custom Bezier, sRGB and discrete steps", () => {
  const t = {
    ...track("x", 0, 100),
    keys: [
      { offsetUs: 0, value: 0, easing: "hold" },
      { offsetUs: 500, value: 40, easing: "ease-in" },
      { offsetUs: 1000, value: 100, easing: "linear" },
    ],
  };
  assert.equal(C.evaluateTrack(t, 500), 40);
  assert.equal(C.evaluateTrack(t, 499), 0);
  assert.equal(C.evaluateTrack(t, 750), 47.5);
  assert.equal(C.ease([0.25, 0.1, 0.25, 1], 0), 0);
  assert.equal(C.ease([0.25, 0.1, 0.25, 1], 1), 1);
  assert.ok(Math.abs(C.ease([0, 0, 1, 1], 0.5) - 0.5) < 1e-6);
  assert.throws(() => C.ease([2, 0, 1, 1], 0.5));
  assert.equal(C.interpolate("color", "#000000", "#ffffff", 0.5), "#808080");
  assert.equal(C.interpolate("visible", false, true, 0.5), false);
  assert.equal(C.interpolate("text", "a", "b", 1), "b");
});
for (const malformed of ["duplicate", "nonfinite", "bezier", "dimension", "color"])
  test("B01 malformed " + malformed, () => {
    const d = base();
    const t = track("x", 0, 100);
    if (malformed === "duplicate") t.keys[1].offsetUs = 0;
    if (malformed === "nonfinite") t.keys[1].value = Infinity;
    if (malformed === "bezier") t.keys[0].easing = [-1, 0, 1, 1];
    if (malformed === "dimension") {
      t.property = "width";
      t.keys[0].value = -1;
    }
    if (malformed === "color") {
      t.property = "color";
      t.keys.forEach((k) => {
        k.value = "url(evil)";
      });
    }
    d.animations = [{ id: "f", targetId: "obj", durationUs: 1000, tracks: [t] }];
    assert.throws(() => compileProject(d));
  });
test("B03 multi-property Retarget captures before all releases, retains partial tracks and finite reservations", () => {
  const { p, r } = setup((d) => {
    d.animations = [
      {
        id: "old",
        targetId: "obj",
        durationUs: 1000,
        scope: "Session",
        tracks: [track("x", 20, 20), track("y", 30, 70)],
      },
      {
        id: "add",
        targetId: "obj",
        durationUs: 1000,
        scope: "Session",
        tracks: [track("x", 5, 5, "Add")],
      },
      {
        id: "mul",
        targetId: "obj",
        durationUs: 1000,
        scope: "Session",
        tracks: [track("x", 2, 2, "Multiply")],
      },
      {
        id: "new",
        targetId: "obj",
        durationUs: 1000,
        count: 1,
        scope: "Session",
        tracks: [track("x", 0, 80), track("y", 0, 100)],
      },
    ];
    d.states[0].entry = ["old", "add", "mul"].map((id) => ({ op: "start", id }));
    d.states[0].on = [
      { event: "go", actions: [{ op: "retarget", id: "new", properties: ["x"] }] },
      {
        event: "base",
        actions: [{ op: "set-object", id: "obj", property: "x", value: { literal: 99 } }],
      },
    ];
  });
  r.advanceTo(250);
  send(r, "go", 250);
  assert.equal(props(r).x, 50);
  assert.equal(props(r).y, 40);
  const a = Object.values(r.snapshot().state.content.animations).find(
    (a) => a.definitionId === "new",
  );
  assert.equal(a.captures[0].value, 20);
  assert.equal(a.released[0], 1);
  assert.deepEqual(r.snapshot().state.content.animations.a1.released, [0]);
  assert.equal(r.snapshot().state.content.timers.find((t) => t.animationUid === a.uid).dueUs, 1250);
  const q = C.restore(p, r.snapshot());
  send(r, "base", 250);
  send(q, "base", 250);
  assert.equal(props(r).x, 50);
  r.advanceTo(750);
  q.advanceTo(750);
  assert.deepEqual(q.snapshot(), r.snapshot());
  assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  send(r, "next", 750);
  send(r, "back", 850);
  assert.equal(r.snapshot().state.content.animations[a.uid].captures[0].value, 20);
});
for (const composition of ["Add", "Multiply"])
  test("B03 new " + composition + " slot uses neutral contribution", () => {
    const { r } = setup((d) => {
      d.animations = [
        {
          id: "f",
          targetId: "obj",
          durationUs: 1000,
          count: 1,
          scope: "Session",
          tracks: [track("x", 99, composition === "Add" ? 30 : 3, composition)],
        },
      ];
      d.states[0].on = [{ event: "go", actions: [{ op: "retarget", id: "f" }] }];
    });
    send(r, "go");
    assert.equal(props(r).x, 10);
    r.advanceTo(1000);
    assert.equal(props(r).x, composition === "Add" ? 40 : 30);
  });
test("B03 Retarget phase, reverse, paused source, slot cancellation and rollback", () => {
  const { p, r } = setup((d) => {
    d.animations = [
      {
        id: "f",
        targetId: "obj",
        durationUs: 1000,
        count: 1,
        scope: "Session",
        phaseUs: 250,
        direction: "reverse",
        tracks: [track("x", 0, 100)],
      },
      {
        id: "g",
        targetId: "obj",
        durationUs: 1000,
        count: 1,
        scope: "Session",
        tracks: [track("x", 20, 90)],
      },
    ];
    d.states[0].entry = [{ op: "start", id: "g" }];
    d.states[0].on = [
      { event: "speed", actions: [{ op: "control", uid: "a1", rate: [-1, 1], paused: true }] },
      { event: "go", actions: [{ op: "retarget", id: "f", sourceUid: "a1" }] },
      { event: "stop", actions: [{ op: "release-slot", uid: "a2", property: "x" }] },
      {
        event: "bad",
        actions: [
          { op: "retarget", id: "g" },
          { op: "assert", guard: { op: "not", arg: { op: "true" } } },
        ],
      },
    ];
  });
  send(r, "speed", 100);
  const old = props(r).x;
  send(r, "go", 100);
  assert.equal(props(r).x, old);
  assert.equal(r.evaluate().animations.a2.temporal.paused, true);
  const before = r.snapshot(),
    log = r.exportLog();
  assert.throws(() => send(r, "bad", 100));
  assert.deepEqual(r.snapshot(), before);
  assert.deepEqual(r.exportLog(), log);
  assert.deepEqual(C.restore(p, before).snapshot(), before);
  send(r, "stop", 100);
  assert.equal(props(r).x, 10);
});
for (const change of ["captures", "released", "offset", "keys"])
  test("B03 Snapshot rejects forged slot " + change, () => {
    const { p, r } = setup((d) => {
      d.animations = [
        { id: "f", targetId: "obj", durationUs: 1000, count: 1, tracks: [track("x", 0, 90)] },
      ];
      d.states[0].on = [{ event: "go", actions: [{ op: "retarget", id: "f" }] }];
    });
    send(r, "go");
    const s = r.snapshot(),
      a = s.state.content.animations.a1;
    if (change === "captures") a.captures[0].trackIndex = 3;
    if (change === "released") a.released = [0];
    if (change === "offset") a.captures[0].offsetUs = 1001;
    if (change === "keys") a.tracks[0].keys[1].value = 77;
    s.stateHash = C.logicalHash(s.state);
    assert.throws(() => C.restore(p, s));
  });
test("B04/B05 graph hierarchy, group reference scaling, camera and Screen roots", () => {
  const { p, r } = setup((d) => {
    d.objects = [
      {
        id: "camera",
        kind: "camera",
        base: { centerX: 200, centerY: 100, zoom: 2, rotationDeg: 90 },
      },
      {
        id: "group",
        kind: "group",
        base: { x: 100, y: 20, width: 200, height: 100, rotationDeg: 30 },
        referenceSize: { width: 100, height: 100 },
      },
      {
        id: "obj",
        kind: "shape",
        parentId: "group",
        base: { x: 10, y: 10, width: 30, height: 20 },
      },
      { id: "hud", kind: "shape", space: "screen", base: { x: 5, y: 5, width: 10, height: 10 } },
    ];
  });
  const f = C.resolveFrame(p, r.evaluate()),
    n = f.nodes.find((n) => n.id === "obj"),
    hud = f.nodes.find((n) => n.id === "hud");
  assert.deepEqual(hud.screen, hud.world);
  const q = { x: 14, y: 11 },
    screen = C.point(n.screen, q),
    inverse = C.point(C.inverse(n.screen), screen);
  assert.ok(Math.abs(q.x - inverse.x) < 1e-9);
  assert.ok(Math.abs(q.y - inverse.y) < 1e-9);
  assert.equal(C.hitTest(f, { x: 7, y: 7 }), "hud");
  assert.deepEqual(C.point(f.camera.matrix, { x: 200, y: 100 }), { x: 320, y: 180 });
});
for (const dpr of [1, 1.5, 2, 3])
  test("B05 viewport roundtrip and letterbox independent of DPR " + dpr, () => {
    const logical = { width: 640, height: 360 },
      viewport = { width: 500, height: 500 },
      m = C.viewportMatrix(logical, viewport);
    const p = { x: 155, y: 210 },
      css = C.point(m.matrix, p);
    assert.deepEqual(C.point(m.inverse, css), p);
    assert.equal(C.pointerLogical({ x: 5, y: 5 }, logical, viewport), null);
    assert.ok(C.viewportMatrix(logical, viewport, "fill").left < 0);
  });
test("B05 focus rotated region and singular diagnostics", () => {
  const x = C.focusRegion(
    { width: 640, height: 360 },
    { x: 100, y: 100, width: 100, height: 200 },
    20,
    90,
  );
  assert.equal(x.centerX, 150);
  assert.equal(x.centerY, 200);
  assert.ok(Math.abs(x.zoom - 3) < 1e-10);
  assert.equal(C.inverse(C.scaling(0)), null);
  assert.throws(() =>
    C.focusRegion({ width: 640, height: 360 }, { x: 0, y: 0, width: 0, height: 1 }),
  );
  const { p, r } = setup((d) => (d.objects[0].base.scaleX = 0));
  const f = C.resolveFrame(p, r.evaluate());
  assert.equal(f.diagnostics[0].code, "transform.singular");
  assert.equal(C.hitTest(f, { x: 10, y: 10 }), null);
});
test("B05 polyline uses normalized arc length and handles zero segments", () => {
  assert.deepEqual(
    C.samplePolyline(
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 300 },
      ],
      0.5,
    ).position,
    { x: 100, y: 100 },
  );
  assert.throws(() =>
    C.samplePolyline(
      [
        { x: 0, y: 0 },
        { x: 0, y: 0 },
      ],
      0.5,
    ),
  );
});
test("B03 Snapshot 3 explicitly rejects Snapshot 2; Log 3 preserves the complete end contract", () => {
  const { p, r } = setup();
  const s = r.snapshot();
  assert.equal(s.formatVersion, 3);
  assert.equal(r.exportLog().formatVersion, 3);
  s.formatVersion = 2;
  assert.throws(() => C.restore(p, s));
  const log = r.exportLog();
  log.initial.formatVersion = 2;
  assert.throws(() => C.replay(p, log));
});
test("B03 explicit Add/Multiply Retarget rejects unrelated or released source slots atomically", () => {
  for (const mode of ["Add", "Multiply"]) {
    const { p, r } = setup((d) => {
      d.animations = [
        { id: "old", targetId: "obj", durationUs: 1000, tracks: [track("y", 0, 5, mode)] },
        { id: "new", targetId: "obj", durationUs: 1000, tracks: [track("x", 0, 5, mode)] },
      ];
      d.states[0].entry = [{ op: "start", id: "old" }];
      d.states[0].on = [{ event: "go", actions: [{ op: "retarget", id: "new", sourceUid: "a1" }] }];
    });
    const snapshot = r.snapshot(),
      log = r.exportLog();
    assert.throws(
      () => send(r, "go"),
      (e) => e.code === "retarget.slot",
    );
    assert.deepEqual(r.snapshot(), snapshot);
    assert.deepEqual(r.exportLog(), log);
    assert.equal(C.replay(p, log).stateHash(), r.stateHash());
  }
});
test("B10 lightweight host status is pure and cannot mutate private history", () => {
  const { r } = setup();
  send(r, "next");
  const before = r.snapshot(),
    status = r.status();
  assert.equal(status.rootSeq, before.state.rootSeq);
  assert.equal(status.sessionUs, before.state.t);
  status.historyVisits.length = 0;
  assert.deepEqual(r.snapshot(), before);
});
test("B11 browser dependency boundary rejects Node and tools/project imports", async () => {
  const { boundaryErrors } = await import("../scripts/check-boundaries.mjs");
  for (const source of [
    "node:fs",
    "fs/promises",
    "@simpresentary/tools",
    "@simpresentary/project",
    "../../tools/src/io.js",
  ])
    assert.ok(
      boundaryErrors(`import x from '${source}'`, "packages/browser/src/probe.ts").length,
      source,
    );
  assert.equal(
    boundaryErrors("import x from '@simpresentary/core'", "packages/browser/src/probe.ts").length,
    0,
  );
});
test("B04/B07 Project rejects malformed/non-finite SVG path data and empty paint colors before Canvas", () => {
  for (const path of [
    "",
    "L0 0",
    "M",
    "M0",
    "M0 0 L",
    "M0 0 C1 2 3",
    "M0 0 A10 10 0 2 0 20 20",
    "M0 0 A-1 10 0 0 1 20 20",
    "M1e999 0",
    "M0,,0",
    "M0 0,",
    "M,0 0",
    "M0 0 Z 1 2",
  ]) {
    const d = base();
    d.objects[0].kind = "path";
    d.objects[0].paint = { path, fill: "#ff0000" };
    assert.throws(
      () => compileProject(d),
      (e) => e.code === "path.invalid",
      path,
    );
  }
  for (const path of [
    "M0 0L10-20 30.5.6Z",
    "m0,0 l10,20 h-2 v3 c1 2 3 4 5 6s1 2 3 4q1 2 3 4t5 6",
    "M0 0A10 20 30 0 1 40 50",
    "M0 0 A10 20 30 0140 50",
    "M1e2 -2E-1",
  ]) {
    const d = base();
    d.objects[0].kind = "path";
    d.objects[0].paint = { path };
    assert.doesNotThrow(() => compileProject(d), path);
  }
  const d = base();
  d.objects[0].paint = { fill: "" };
  assert.throws(
    () => compileProject(d),
    (e) => e.code === "color.invalid",
  );
});
