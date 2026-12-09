import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { CatchUpDriver, ViewController, validateSvg } from "../packages/browser/dist/index.js";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

const doc = () => ({
  schemaVersion: 1,
  projectId: "fixes",
  entryStateId: "a",
  logicalViewport: { width: 320, height: 180 },
  variables: [{ id: "n", type: "number", initial: 0 }],
  events: [
    { id: "go", fields: {} },
    { id: "bad", fields: {} },
  ],
  objects: [{ id: "o", kind: "shape", base: { x: 0, y: 0, width: 100, height: 20 } }],
  states: [{ id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] }, { id: "b" }],
});
const track = (property, a, b, composition = "Replace", D = 1000) => ({
  property,
  composition,
  keys: [
    { offsetUs: 0, value: a },
    { offsetUs: D, value: b },
  ],
});
const anim = (id = "f", tracks = [track("x", 0, 100)]) => ({
  id,
  targetId: "o",
  durationUs: 1000,
  count: 1,
  scope: "Session",
  tracks,
});
function setup(edit = () => {}) {
  const d = doc();
  edit(d);
  const p = compileProject(d),
    r = C.createRuntime(p, { seed: 17 });
  return { d, p, r, v: new ViewController(p, r) };
}
const send = (r, type, timeUs = r.status().sessionUs, extra = {}) =>
  r.dispatch({ type, timeUs, payload: {}, rootSeq: r.status().rootSeq + 1, ...extra });
// Independent canonical serializer and Node crypto, not the product digest helper.
const canonical = (v) =>
  v === null || typeof v !== "object"
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? `[${v.map(canonical).join(",")}]`
      : `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
          .join(",")}}`;
const digest = (s) =>
  createHash("sha256")
    .update(canonical({ ...s, commitSeq: 0 }))
    .digest("hex");
const forged = (r, mutate) => {
  const s = r.snapshot();
  mutate(s.state);
  s.stateHash = digest(s.state);
  return s;
};
const captureSetup = () =>
  setup((d) => {
    d.animations = [anim()];
    d.states[0].entry = [{ op: "start", id: "f" }];
  });
const mutations = {
  "x range": (a) => {
    a.captures = [{ trackIndex: 0, offsetUs: 0, value: 100001 }];
    a.tracks[0].keys[0].value = 100001;
  },
  "wrong offset": (a) => {
    a.captures = [{ trackIndex: 0, offsetUs: 59, value: 25 }];
    a.tracks[0].keys.splice(1, 0, { offsetUs: 59, value: 25, easing: "linear" });
  },
  "capture false": (a) => {
    a.captures = false;
  },
  "capture null": (a) => {
    a.captures = null;
  },
  "capture record": (a) => {
    a.captures = {};
  },
  "capture primitive": (a) => {
    a.captures = [false];
  },
  "capture unknown": (a) => {
    a.captures = [{ trackIndex: 0, offsetUs: 0, value: 0, extra: 0 }];
  },
  "capture missing": (a) => {
    a.captures = [{ trackIndex: 0, offsetUs: 0 }];
  },
  "released false": (a) => {
    a.released = false;
  },
  "released null": (a) => {
    a.released = null;
  },
  "released object": (a) => {
    a.released = {};
  },
  "released negative": (a) => {
    a.released = [-1];
  },
  "released fractional": (a) => {
    a.released = [0.5];
  },
  "released full": (a) => {
    a.released = [0];
  },
  "target binding": (a) => {
    a.targetUid = "o999";
  },
  "owner binding": (a) => {
    a.owner.uid = "v1";
  },
  generation: (a) => {
    a.generation = 999;
  },
  allocator: (a) => {
    a.startOrdinal = 999;
  },
};
for (const [name, mutate] of Object.entries(mutations))
  test(`H01 rehashed ${name} rejects Snapshot, complete Log and JSON Lines`, () => {
    const { p, r } = captureSetup(),
      s = forged(r, (d) => mutate(d.content.animations.a1));
    assert.throws(() => C.restore(p, s));
    const log = r.exportLog();
    log.initial = s;
    log.end.hash = s.stateHash;
    assert.throws(() => C.replay(p, log));
    const lines = [...r.exportLogLines()];
    const header = JSON.parse(lines[0]);
    header.initial = s;
    lines[0] = JSON.stringify(header);
    const end = JSON.parse(lines.at(-1));
    end.hash = s.stateHash;
    lines[lines.length - 1] = JSON.stringify(end);
    assert.throws(() => C.replayLogLines(p, lines));
  });
for (const [property, value] of [
  ["width", -1],
  ["color", "not-a-color"],
])
  test(`H01 capture ${property} constraint in current and immutable history`, () => {
    const { p, r } = setup((d) => {
      d.animations = [
        anim("f", [
          track(
            property,
            property === "color" ? "#000000" : 10,
            property === "color" ? "#ffffff" : 100,
          ),
        ]),
      ];
      d.states[0].entry = [{ op: "start", id: "f" }];
    });
    for (const history of [false, true]) {
      if (history) send(r, "next");
      const s = forged(r, (d) => {
        const a = (history ? d.history[0].content : d.content).animations.a1;
        a.captures = [{ trackIndex: 0, offsetUs: 0, value }];
        a.tracks[0].keys[0].value = value;
      });
      assert.throws(() => C.restore(p, s));
    }
  });
for (const [property, mode, value] of [
  ["width", "Add", -20],
  ["zoom", "Multiply", -1],
  ["opacity", "Replace", 2],
])
  test(`H01 valid intermediate ${property}/${mode} Retarget survives Back, Exact and Replay`, () => {
    const { p, r } = setup((d) => {
      d.objects[0].base[property] = property === "width" ? 100 : 1;
      d.animations = [
        anim("old", [track(property, value, value, mode)]),
        anim("new", [track(property, value, value, mode)]),
      ];
      d.states[0].entry = [{ op: "start", id: "old" }];
      if (property === "zoom") {
        d.animations.push(anim("other", [track(property, -1, -1, "Multiply")]));
        d.states[0].entry.push({ op: "start", id: "other" });
      }
      d.states[0].on = [
        { event: "go", actions: [{ op: "retarget", id: "new", sourceUid: "a1", paused: true }] },
      ];
    });
    r.advanceTo(59);
    send(r, "go");
    send(r, "next", 60);
    send(r, "back", 61);
    assert.equal(C.restore(p, r.snapshot()).stateHash(), r.stateHash());
    assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
    assert.equal(C.replayLogLines(p, r.exportLogLines()).stateHash(), r.stateHash());
    assert.equal(digest(r.snapshot().state), r.stateHash());
  });
for (const kind of ["actions", "events", "assertion"])
  test(`H02 ${kind} failure stops automatic frames and preserves prefix/rollback`, () => {
    const { p, r, v } = setup((d) => {
      d.events.push({ id: "again", fields: {} });
      d.budget = kind === "actions" ? { actions: 1 } : kind === "events" ? { events: 1 } : {};
      d.simulation = {
        stepUs: 1,
        actions:
          kind === "actions"
            ? [
                { op: "increment", variable: "n", by: 1 },
                { op: "increment", variable: "n", by: 1 },
              ]
            : kind === "events"
              ? [
                  { op: "raise", event: { type: "again", payload: {} } },
                  { op: "raise", event: { type: "again", payload: {} } },
                ]
              : [
                  { op: "random", variable: "n", stream: "s" },
                  {
                    op: "assert",
                    guard: { op: "lt", left: { clock: "session" }, right: { literal: 3 } },
                  },
                ],
      };
    });
    const driver = new CatchUpDriver(v);
    assert.throws(() => driver.advanceTo(10));
    const s = r.snapshot(),
      log = r.exportLog();
    assert.equal(s.state.t, kind === "assertion" ? 2 : 0);
    assert.ok(driver.failure);
    assert.equal(driver.stopped, true);
    for (let i = 0; i < 5; i++) driver.advanceTo(10000);
    assert.deepEqual(r.snapshot(), s);
    assert.deepEqual(r.exportLog(), log);
    assert.equal(C.restore(p, s).stateHash(), r.stateHash());
    assert.equal(C.replay(p, log).stateHash(), r.stateHash());
    driver.resume(true);
    assert.throws(() => driver.advanceTo(10));
    assert.deepEqual(r.snapshot(), s);
    driver.dispatch({
      type: "emergency-stop",
      timeUs: r.status().sessionUs,
      rootSeq: r.status().rootSeq + 1,
      payload: {},
    });
    assert.equal(driver.lastCommand.status, "executed");
    assert.equal(r.snapshot().state.content.clock.paused, true);
    assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  });
for (const type of ["back", "pause-content", "emergency-stop"])
  test(`H03 ${type} at committed prefix cancels only host intent and resumes explicitly`, () => {
    const { p, r, v } = setup((d) => {
      d.simulation = { stepUs: 1, actions: [{ op: "increment", variable: "n", by: 1 }] };
    });
    send(r, "next");
    const driver = new CatchUpDriver(v);
    driver.advanceTo(10000);
    assert.equal(r.status().sessionUs, 32);
    assert.throws(() => driver.dispatch({ type: "next", timeUs: 10000, rootSeq: 2, payload: {} }));
    assert.equal(driver.lastCommand.status, "unaccepted");
    driver.dispatch({ type, timeUs: 32, rootSeq: 2, payload: {} });
    assert.equal(driver.lastCommand.status, "executed");
    assert.equal(driver.targetUs, 32);
    assert.equal(driver.stopped, true);
    const s = r.snapshot();
    driver.advanceTo(10000);
    driver.stop();
    driver.stop();
    assert.deepEqual(r.snapshot(), s);
    assert.equal(C.restore(p, s).stateHash(), r.stateHash());
    assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
    assert.equal(C.replayLogLines(p, r.exportLogLines()).stateHash(), r.stateHash());
    driver.resume();
    driver.advanceTo(33);
    assert.equal(r.status().sessionUs, 33);
    assert.equal(r.status().rootSeq, 2);
    if (type === "back") {
      assert.equal(r.status().stateId, "a");
      assert.equal(r.snapshot().state.content.variables.n, 1);
    }
  });
test("H03 same-time successful prefix is rescued ahead of pending failure; no later boundary is skipped", () => {
  const { p, r, v } = setup((d) => {
    d.states[0].entry = [
      {
        op: "schedule",
        id: "first",
        domain: "session",
        scope: "Session",
        delayUs: 1,
        event: { type: "go", payload: {} },
      },
      {
        op: "schedule",
        id: "second",
        domain: "session",
        scope: "Session",
        delayUs: 1,
        event: { type: "bad", payload: {} },
      },
    ];
    d.states[0].on = [
      { event: "go", actions: [{ op: "increment", variable: "n", by: 1 }] },
      {
        event: "bad",
        actions: [
          { op: "assert", guard: { op: "eq", left: { literal: 0 }, right: { literal: 1 } } },
        ],
      },
    ];
  });
  const driver = new CatchUpDriver(v);
  assert.throws(() => driver.advanceTo(10));
  assert.equal(r.status().sessionUs, 1);
  assert.equal(r.snapshot().state.content.variables.n, 1);
  driver.dispatch({ type: "pause-content", timeUs: 1, rootSeq: 1, payload: {} });
  assert.equal(r.snapshot().state.content.timers.length, 1);
  assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  const before = r.snapshot();
  assert.throws(() => send(r, "pause-content", 2, { atCommitted: true }));
  assert.deepEqual(r.snapshot(), before);
  driver.resume();
  assert.throws(() => driver.advanceTo(10));
  assert.equal(r.status().sessionUs, 1);
});
for (const D of [1000, 1009, 65537])
  test(`H04 Reverse integer oracle ${D}, endpoints, pause and interruption`, () => {
    const { r, v } = setup((d) => {
      const a = anim();
      a.durationUs = D;
      a.scope = "State";
      a.tracks = [track("x", 0, 100, "Replace", D)];
      d.animations = [a];
      d.states[1].entry = [{ op: "start", id: "f" }];
    });
    v.dispatch({ type: "next", timeUs: 0, rootSeq: 1, payload: {} });
    v.advanceTo(D);
    v.dispatch({ type: "back", timeUs: D, rootSeq: 2, payload: {} }, { mode: "Reverse" });
    assert.equal(v.effectMetadata().mode, "Reverse");
    for (let i = 0; i < 1000; i++) {
      const elapsed = Math.floor((i * D) / 1000);
      const frame = v.frame(D + elapsed);
      const actual = frame.nodes[0].properties.x;
      assert.ok(Math.abs(actual - (100 * (D - elapsed)) / D) < 1e-10);
    }
    assert.equal(v.frame(D + 59).nodes[0].properties.x, (100 * (D - 59)) / D);
    v.dispatch({ type: "pause-content", timeUs: D, rootSeq: 3, payload: {} });
    v.advanceTo(D + Math.floor(D / 3));
    assert.equal(r.status().contentUs, 0);
    assert.ok(v.frame().nodes[0].properties.x < 100);
    v.dispatch({ type: "next", timeUs: r.status().sessionUs, rootSeq: 4, payload: {} });
    assert.equal(v.effectMetadata(), null);
  });
test("H04 Reverse near maximum safe integer uses exact integer subtraction", () => {
  const start = Number.MAX_SAFE_INTEGER - 4000,
    D = 1009;
  const { v } = setup((d) => {
    const a = anim();
    a.durationUs = D;
    a.scope = "State";
    a.tracks = [track("x", 0, 100, "Replace", D)];
    d.animations = [a];
    d.states[1].entry = [{ op: "start", id: "f" }];
  });
  v.advanceTo(start);
  v.dispatch({ type: "next", timeUs: start, rootSeq: 1, payload: {} });
  v.advanceTo(start + D);
  v.dispatch({ type: "back", timeUs: start + D, rootSeq: 2, payload: {} }, { mode: "Reverse" });
  assert.equal(v.effectMetadata().mode, "Reverse");
  assert.ok(Math.abs(v.frame(start + D + 59).nodes[0].properties.x - (100 * 950) / 1009) < 1e-10);
  assert.equal(v.frame(start + 2 * D).nodes[0].properties.x, 0);
});
test("M01 dynamic camera uniqueness and saved state reject, successful replacement/Back/Replay", () => {
  const { p, r } = setup((d) => {
    d.objects.push({ id: "c1", kind: "camera" }, { id: "c2", kind: "camera", initial: false });
    d.states[0].on = [
      { event: "bad", actions: [{ op: "create", id: "c2", templateId: "c2" }] },
      {
        event: "go",
        actions: [
          { op: "remove", id: "c1" },
          { op: "create", id: "c2", templateId: "c2" },
        ],
      },
    ];
  });
  const before = r.snapshot();
  assert.throws(() => send(r, "bad"));
  assert.deepEqual(r.snapshot(), before);
  send(r, "next");
  send(r, "back");
  send(r, "go");
  assert.equal(C.resolveFrame(p, r.evaluate()).camera.id, "c2");
  assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  const s = forged(r, (d) => {
    d.content.objects.c1 = { ...before.state.content.objects.c1 };
  });
  assert.throws(() => C.restore(p, s));
});
test("M02 constants reject at compile; dynamic color rollback, alpha and interpolation", () => {
  const d = doc();
  d.states[0].on = [
    {
      event: "go",
      actions: [{ op: "set-object", id: "o", property: "color", value: { literal: "bad" } }],
    },
  ];
  assert.throws(() => compileProject(d));
  const { p, r } = setup((d) => {
    d.variables.push({ id: "color", type: "string", initial: "bad" });
    d.states[0].on = [
      {
        event: "go",
        actions: [
          { op: "increment", variable: "n", by: 1 },
          { op: "set-object", id: "o", property: "color", value: { variable: "color" } },
        ],
      },
    ];
  });
  const s = r.snapshot();
  assert.throws(() => send(r, "go"));
  assert.deepEqual(r.snapshot(), s);
  assert.equal(C.replay(p, r.exportLog()).stateHash(), r.stateHash());
  for (const color of ["#00000000", "#aAbBcC", "#ffffff80"])
    assert.doesNotThrow(() => C.validateProperty("color", color));
  assert.equal(C.interpolate("color", "#00000000", "#ffffff80", 0.5), "#80808040");
});
for (const [path, expected] of [
  ["M60 30 L100 30 L100 60 L60 60 Z", { x: 60, y: 30, width: 40, height: 30 }],
  ["M-30 -20h10v10h-10z", { x: -30, y: -20, width: 10, height: 10 }],
  ["M0 0Q10 20 20 0", { x: 0, y: 0, width: 20, height: 20 }],
  ["M0 0C10 30 20 -10 30 0", { x: 0, y: -10, width: 30, height: 40 }],
])
  test(`M04 independent bounds ${path}`, () => assert.deepEqual(C.pathBounds(path), expected));
test("M04 arc conservative full ellipse covers hand-calculated semicircle", () => {
  assert.deepEqual(C.pathBounds("M0 0 A10 10 0 0 1 20 0"), { x: 0, y: -10, width: 20, height: 20 });
});
for (const fragment of [
  '<path d="M0 0 L NaN 10"/>',
  '<path d="M0 0L1"/>',
  '<path d="M0 0A1 1 0 2 0 5 5"/>',
  '<rect width="NaN"/>',
  '<rect width="-1"/>',
  '<svg viewBox="0 0 0 1"/>',
  '<g transform="scale(1e999)"/>',
  '<g transform="rotate(1 2)"/>',
  '<rect fill="not-a-color"/>',
  '<rect x="1em"/>',
  '<polyline points="0 0 1"/>',
])
  test(`M06 semantic SVG rejects ${fragment}`, () =>
    assert.throws(() => validateSvg(`<svg xmlns="http://www.w3.org/2000/svg">${fragment}</svg>`)));
test("M06 supported SVG numbers, curves, arc, transforms, local paint and bounded resources", () => {
  validateSvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100px" height="100" viewBox="-5 -5 100 100"><g transform="translate(5,6) rotate(30) scale(2)"><path d="M0 0 C1 2 3 4 5 6 A2 3 45 0 1 10 10" fill="#ff000080"/></g></svg>',
  );
  assert.throws(() => C.validatePath("M0 0" + "L1 1".repeat(10001)));
  assert.throws(() =>
    validateSvg(
      '<svg xmlns="http://www.w3.org/2000/svg">' + "<g>".repeat(40) + "</g>".repeat(40) + "</svg>",
    ),
  );
});
test("H01 rehashed valid Add capture with invalid composed width rejects import", () => {
  const { p, r } = setup((d) => {
    d.animations = [anim("f", [track("width", 0, 0, "Add")])];
    d.states[0].entry = [{ op: "start", id: "f" }];
  });
  const s = forged(r, (d) => {
    const a = d.content.animations.a1;
    a.captures = [{ trackIndex: 0, offsetUs: 0, value: -200 }];
    a.tracks[0].keys[0].value = -200;
  });
  assert.throws(() => C.restore(p, s));
});
test("M06 composed SVG transforms cannot overflow through individually finite operands", () =>
  assert.throws(() =>
    validateSvg(
      '<svg xmlns="http://www.w3.org/2000/svg"><g transform="scale(1e9) scale(1e9)"/></svg>',
    ),
  ));
