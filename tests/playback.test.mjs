import assert from "node:assert/strict";
import test from "node:test";
import {
  frameAt,
  hasMotion,
  initial,
  inverse,
  move,
  point,
  stepTiming,
  viewportMatrix,
} from "@simpresentary/core";
import { compileProject, parseProject } from "@simpresentary/project";
import { loadDirectory, validatePacketFonts } from "@simpresentary/tools";
import { Authority } from "../packages/session/authority.mjs";
import { registerScene, validCursor } from "../packages/session/display-validation.mjs";
import { displaySample, publicScene } from "../packages/session/projection.mjs";
import { handoutData } from "../packages/tools/dist/handout.js";

const { project } = await loadDirectory("examples/network");
const deck = project.definition;
const box = { id: "box", kind: "rect", width: 40, height: 20 };
const click = { target: "box", start: "click", durationMs: 100, to: { x: 100 } };
function make(steps = [], objects = [box]) {
  return compileProject({
    projectId: "test",
    scenes: [{ id: "intro", objects, steps: steps.map((animations) => ({ animations })) }],
  }).definition;
}
function at(d, step, ms) {
  return frameAt(d, { scene: 0, step }, ms * 1000).nodes[0];
}
test("one static scene, start/end and no phantom click", () => {
  const d = make(),
    p = initial();
  assert.deepEqual(d.viewport, { width: 1600, height: 900 });
  assert.equal(move(d, p, "back"), p);
  const end = move(d, p, "next");
  assert.ok(end.ended);
  assert.deepEqual(move(d, end, "next"), end);
  assert.equal(frameAt(d, end, 0).nodes.length, 1);
});
test("click / with / after use the immediate predecessor including delay and finite repeats", () => {
  const d = make([
    [
      { ...click, delayMs: 50, repeat: 2 },
      { ...click, start: "with", delayMs: 25, to: { y: 70 }, durationMs: 50 },
      { ...click, start: "after", to: { scale: 2 }, durationMs: 25 },
    ],
    [{ ...click, to: { x: 200 } }],
  ]);
  for (const [ms, x, y, scale] of [
    [0, 0, 0, 1],
    [50, 0, 0, 1],
    [100, 50, 35, 1],
    [125, 75, 70, 1],
    [150, 0, 70, 2],
    [250, 100, 70, 2],
  ]) {
    const n = at(d, 1, ms);
    assert.deepEqual(n.screen, [scale, 0, 0, scale, x, y]);
  }
  const skipped = move(d, { ...initial(), step: 1, elapsedUs: 95000 }, "next");
  assert.equal(skipped.step, 2);
  assert.equal(at(d, skipped.step, 0).screen[4], 100);
  assert.equal(at(d, 2, 50).screen[4], 150);
  assert.equal(move(d, skipped, "next").elapsedUs, 100000);
  assert.equal(move(d, skipped, "back").elapsedUs, 250000);
});
test("loop exit discards transient pose, finite values survive; repeated seeks are independent", () => {
  const d = make([
    [
      { ...click, repeat: "forever" },
      { ...click, start: "with", to: { y: 20 }, durationMs: 150 },
    ],
    [],
  ]);
  assert.equal(at(d, 1, 250).screen[4], 50);
  assert.equal(at(d, 2, 0).screen[4], 0);
  assert.equal(at(d, 2, 0).screen[5], 20);
  const back = move(d, { ...initial(), step: 2 }, "back");
  assert.equal(back.elapsedUs, 150000);
  const ref = at(d, 1, 150);
  for (const fps of [30, 60, 144])
    for (let i = 0; i <= fps; i++) frameAt(d, back, Math.round((1000000 * i) / fps));
  assert.deepEqual(at(d, 1, 150), ref);
});
test("camera, nested group, easing, rotation, opacity and screen coordinates", () => {
  const d = make(
    [
      [
        { target: "camera", start: "click", durationMs: 100, to: { x: 820, scale: 2 } },
        {
          ...click,
          target: "g",
          start: "with",
          easing: "ease-in",
          to: { rotation: 90, opacity: 0.5, scale: 2 },
        },
      ],
    ],
    [
      { id: "g", kind: "group", x: 820, y: 450 },
      { ...box, parent: "g", x: 10, opacity: 0.5 },
      { ...box, id: "label", space: "screen", x: -900000 },
    ],
  );
  assert.equal(at(d, 1, 50).opacity, 0.46875);
  const [child, label] = frameAt(d, { scene: 0, step: 1 }, 100000).nodes;
  assert.equal(child.opacity, 0.25);
  assert.deepEqual(point(child.screen, { x: 0, y: 0 }), { x: 800, y: 490 });
  assert.equal(label.screen[4], -900000);
  const m = viewportMatrix(d.viewport, { width: 800, height: 800 }).matrix;
  assert.deepEqual(point(m, { x: 0, y: 0 }), { x: 0, y: 175 });
  assert.deepEqual(point(inverse(m), { x: 400, y: 400 }), { x: 800, y: 450 });
});
test("exact clone lifetimes, path and linear motion, group members and finite tail", () => {
  for (const group of [false, true]) {
    const objects = group
      ? [
          { id: "box", kind: "group", template: true },
          { ...box, id: "a", parent: "box" },
          { ...box, id: "b", x: 5, parent: "box" },
        ]
      : [{ ...box, template: true }];
    const d = make([[{ ...click, durationMs: 2000, cloneEveryMs: 400, repeat: 6 }]], objects);
    for (const ms of [0, 399, 400, 1999.999, 2000, 2000.001, 3600, 3999.999, 4000]) {
      const nodes = frameAt(d, { scene: 0, step: 1 }, Math.round(ms * 1000)).nodes;
      const ids = Array.from({ length: 6 }, (_, i) => i).filter(
        (i) => ms >= 400 * i && ms < 400 * i + 2000,
      );
      assert.deepEqual(
        nodes.map((n) => n.clone),
        ids.flatMap((i) => (group ? [i, i] : [i])),
      );
      for (const n of nodes)
        assert.ok(
          Math.abs(n.screen[4] - (ms - 400 * n.clone) / 20 - (n.object.id === "b" ? 5 : 0)) < 1e-9,
        );
    }
  }
  const packets = frameAt(deck, { scene: 1, step: 1 }, 2280000).nodes.filter(
    (n) => n.object.id === "outer",
  );
  assert.deepEqual(
    packets.map((n) => n.clone),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(packets.at(-1).screen.slice(4), [193, 493]);
});
test("all sample boundaries, early Next, settled Back, paused projection and checkpoint", () => {
  let time = 0;
  const a = new Authority(project, () => time);
  const act = (op) => {
    const { epoch, visit } = a.projectRoles().remote;
    return a.command({ epoch, visit, op, choice: op === "back" ? "Instant" : "" }, "presenter")
      .status;
  };
  assert.equal(act("back"), "unaccepted");
  assert.equal(act("start"), "executed");
  const positions = [
    [0, 0],
    [1, 0],
    [1, 1],
    [1, 2],
    [1, 3],
    [1, 4],
    [2, 0],
  ];
  for (const [i, [scene, step]] of positions.entries()) {
    if (i) assert.equal(act("next"), "executed");
    time += 10000;
    a.advance();
    const { audience, presenter, remote } = a.projectRoles();
    assert.deepEqual([presenter.view.scene, presenter.view.step], [scene, step]);
    assert.deepEqual(
      displaySample({ definition: a.scene.definition }, audience, 5000).frame(),
      displaySample(project, presenter, 5000).frame(),
    );
    assert.equal(remote.note.script, deck.scenes[scene].notes);
    assert.ok(!("view" in remote));
  }
  assert.equal(act("next"), "executed");
  assert.equal(a.projectRoles().remote.stateId, "End");
  for (const [scene, step] of positions.slice(0, -1).reverse()) {
    assert.equal(act("back"), "executed");
    const view = a.state.view;
    assert.deepEqual([view.scene, view.step], [scene, step]);
    if (step) assert.equal(view.elapsedUs, 550000);
    if (step === 4) {
      assert.equal(act("pause-content"), "executed");
      const before = a.checkpoint();
      time += 100000;
      a.advance();
      assert.deepEqual(a.state.view, before.state.view);
      const restored = new Authority(project, () => time, { checkpoint: before });
      assert.deepEqual(restored.state, before.state);
      assert.equal(restored.running, false);
      assert.throws(
        () => new Authority(project, () => time, { checkpoint: { ...before, projectHash: "bad" } }),
      );
      before.state.view.scene = -1;
      assert.throws(() => new Authority(project, () => time, { checkpoint: before }));
      assert.equal(act("resume-content"), "executed");
    }
  }
});
test("presentation payload excludes script, unused media, metadata and step names", () => {
  const publicData = publicScene(project).definition;
  assert.ok(registerScene(publicData));
  for (const scene of deck.scenes) assert.ok(!JSON.stringify(publicData).includes(scene.notes));
  assert.ok(!JSON.stringify(publicData).includes("障害発生"));
  assert.ok(!JSON.stringify(publicData).includes("assets/"));
  assert.equal(registerScene({ ...publicData, projectId: "leak" }), false);
  for (const patch of [
    { scene: 3 },
    { step: 1 },
    { ended: true },
    { secret: 1 },
    { elapsedUs: -1 },
  ])
    assert.equal(validCursor({ ...initial(), ...patch }, deck), false);
});
test("reject ambiguous, unbounded and invalid definitions before playback", () => {
  assert.throws(() => parseProject('{"scenes":[],"scenes":[]}'));
  assert.throws(() => compileProject({ projectId: "a", states: [] }));
  assert.throws(() => make([], [{ id: "g", kind: "group", parent: "g" }]));
  assert.throws(() => make([], [box, box]));
  for (const steps of [
    [{ ...click, start: "after" }],
    [click, click],
    [
      { ...click, repeat: "forever" },
      { ...click, start: "after" },
    ],
    [click, { ...click, start: "with" }],
    [{ ...click, target: "missing" }],
    [{ ...click, to: { opacity: 2 } }],
    [{ ...click, to: { scale: 0 } }],
    [{ ...click, cloneEveryMs: 2 }],
    [{ ...click, durationMs: 1.5 }],
    [{ ...click, easing: "unknown" }],
    [
      {
        ...click,
        to: {},
        path: [
          { x: 1, y: 2 },
          { x: 1, y: 2 },
        ],
      },
    ],
  ])
    assert.throws(() => make([steps]));
  assert.throws(
    () =>
      make(
        [[{ ...click, cloneEveryMs: 1, durationMs: 257, repeat: "forever" }]],
        [{ ...box, template: true }],
      ),
    { code: "clone.budget" },
  );
});

test("layer overrides, style precedence and independent cameras across scenes", () => {
  const d = compileProject({
    projectId: "layers",
    viewport: { width: 640, height: 480 },
    styles: [{ id: "plain", fill: "#0F33AB", strokeWidth: 4 }],
    layers: ["back", "front"].map((placement) => ({
      id: placement,
      placement,
      objects: [{ ...box, id: placement, x: 8 }],
    })),
    scenes: [
      {
        id: "one",
        camera: { x: -8000, scale: 2 },
        layers: [{ id: "front", visible: false }],
        objects: [{ ...box, style: "plain", fill: "#AABBCC", x: -8000 }],
        steps: [],
      },
      { id: "two", objects: [{ ...box, style: "plain" }], steps: [] },
    ],
  }).definition;
  const a = frameAt(d, initial(), 0),
    b = frameAt(d, move(d, initial(), "next"), 0);
  assert.deepEqual(
    a.nodes.map((n) => n.object.id),
    ["back", "box"],
  );
  assert.equal(a.nodes[0].screen[4], 8);
  assert.equal(a.nodes[1].screen[4], 320);
  assert.equal(a.nodes[1].paint.fill, "#AABBCC");
  assert.equal(a.nodes[1].paint.strokeWidth, 4);
  assert.deepEqual(
    b.nodes.map((n) => n.object.id),
    ["back", "box", "front"],
  );
  assert.equal(b.nodes[1].screen[4], 0);
  assert.equal(b.nodes[1].paint.fill, "#0F33AB");
});
test("linear route oracle covers every boundary for 120 single and multi-scene decks", () => {
  for (let code = 1; code <= 120; code++) {
    let n = code;
    const scenes = [],
      positions = [];
    while (n > 0) {
      const scene = scenes.length,
        steps = Array.from({ length: n % 4 }, () => ({
          animations: [{ ...click, to: { x: 10 } }],
        }));
      scenes.push({ id: "s" + scene, objects: [box], steps });
      for (let step = 0; step <= steps.length; step++) positions.push([scene, step]);
      n = Math.floor(n / 4);
    }
    const d = compileProject({ projectId: "deck", scenes }).definition;
    let p = initial();
    for (const expected of positions) {
      assert.deepEqual([p.scene, p.step], expected);
      assert.equal(frameAt(d, p, p.elapsedUs).nodes[0].screen[4], p.step >= 2 ? 10 : 0);
      p = move(d, { ...p, elapsedUs: 1 }, "next");
    }
    assert.ok(p.ended);
    for (const expected of positions.reverse()) {
      assert.deepEqual([p.scene, p.step], expected);
      assert.equal(frameAt(d, p, p.elapsedUs).nodes[0].screen[4], p.step ? 10 : 0);
      p = move(d, p, "back");
    }
  }
});
test("zero length, easing endpoints and finite clone completion before an after animation", () => {
  const d = make([
    [
      { ...click, durationMs: 0 },
      { ...click, start: "after", easing: "hold", to: { x: 200 } },
    ],
  ]);
  assert.equal(at(d, 1, 0).screen[4], 100);
  assert.equal(at(d, 1, 99.999).screen[4], 100);
  assert.equal(at(d, 1, 100).screen[4], 200);
  const f = make(
    [
      [
        { ...click, cloneEveryMs: 30, repeat: 4 },
        { ...click, target: "other", start: "after" },
      ],
    ],
    [
      { ...box, template: true },
      { ...box, id: "other" },
    ],
  );
  assert.equal(frameAt(f, { scene: 0, step: 1 }, 189999).nodes.length, 2);
  assert.equal(at(f, 1, 190).screen[4], 0);
  assert.equal(at(f, 1, 240).screen[4], 50);
});
test("Audience omits always hidden layers, text and media while keeping dependent start times", () => {
  const d = structuredClone(deck);
  const secret = { id: "secret", kind: "text", text: "NEVER_VISIBLE" };
  d.layers = [{ id: "hidden", placement: "back", visible: false, objects: [secret] }];
  const asset = d.assets.find((a) => a.mime.startsWith("image/"));
  d.scenes = [
    {
      id: "main",
      layers: [{ id: "hidden", visible: false }],
      objects: [
        { ...secret, opacity: 0 },
        { kind: "image", id: "unseen", asset: asset.id, width: 50, height: 50, opacity: 0 },
        box,
      ],
      steps: [
        {
          animations: [
            { ...click, target: "secret" },
            { ...click, start: "after" },
          ],
        },
      ],
    },
  ];
  const projection = publicScene(compileProject(d)).definition;
  assert.equal(projection.layers.length, 0);
  assert.equal(projection.assets.length, 0);
  assert.ok(!JSON.stringify(projection).includes("NEVER_VISIBLE"));
  assert.ok(registerScene(projection));
  assert.deepEqual(
    frameAt(projection, { scene: 0, step: 1 }, 150000),
    frameAt(d, { scene: 0, step: 1 }, 150000),
  );
});
test("reused font packets validate shared and explicit fonts before editing", () => {
  const d = structuredClone(deck);
  const packets = [
    { id: "latin", glyphs: [65] },
    { id: "jp", glyphs: [65, 0x3042] },
  ];
  d.styles = [{ id: "body", fontId: "latin" }];
  d.layers = [];
  const item = { id: "text", kind: "text", style: "body", text: "A" };
  d.scenes = [{ id: "s", objects: [item], steps: [] }];
  const check = () => validatePacketFonts({ definition: d }, packets);
  check();
  item.text = "A\nあ";
  assert.throws(check, /U\+3042/);
  item.fontId = "jp";
  check();
  item.fontId = "latin";
  assert.throws(check, /U\+3042/);
});

test("common notes are private and optional, motion ends at the last track boundary", () => {
  const d = make([[click], [{ ...click, repeat: "forever" }]]);
  const base = compileProject(d);
  assert.ok(!Object.hasOwn(base.definition, "commonNotes"));
  const commonNotes = "Q".repeat(100000);
  const project = compileProject({ ...d, commonNotes });
  assert.equal(project.definition.commonNotes, commonNotes);
  assert.notEqual(project.hash, base.hash);
  assert.deepEqual(publicScene(project), publicScene(base));
  assert.throws(() => compileProject({ ...d, commonNotes: commonNotes + "x" }));
  assert.throws(() => compileProject({ ...d, commonNotes: {} }));
  const at = (step, elapsed) => hasMotion(d, { scene: 0, step }, elapsed);
  assert.equal(at(0, 0), false);
  assert.equal(at(1, 99999), true);
  assert.equal(at(1, 100000), false);
  assert.equal(at(2, 1200000), true);
});

test("shared scenes start camera motion at each viewport center", () => {
  const d = make([[{ ...click, target: "camera" }]]);
  const small = { ...d, viewport: { width: 400, height: 300 } };
  const halfway = (project) => frameAt(project, { scene: 0, step: 1 }, 50000).camera.x;
  assert.equal(halfway(d), 450);
  assert.equal(halfway(small), 150);
  assert.equal(halfway(d), 450);
});
test("step timing distinguishes loop playback from the finite Back position", () => {
  const d = make([[click, { ...click, start: "with", repeat: "forever", to: { y: 30 } }]]);
  assert.deepEqual(stepTiming(d, initial()), { end: 0, finiteEnd: 0 });
  assert.deepEqual(stepTiming(d, { scene: 0, step: 1 }), { end: Infinity, finiteEnd: 100000 });
});

test("Audience and Handout include only fonts used by text, including inherited layer fonts", () => {
  const assets = ["unused", "direct", "shared"].map((id, index) => {
    const sha256 = String(index).repeat(64);
    return { id, sha256, path: "assets/" + sha256 + ".ttf", bytes: 1, mime: "font/ttf" };
  });
  const d = compileProject({
    projectId: "fonts",
    assets,
    styles: [
      { id: "body", fontId: "unused", fill: "#111111" },
      { id: "footer", fontId: "shared" },
    ],
    layers: [
      {
        id: "layer",
        placement: "front",
        objects: [{ id: "label", kind: "text", text: "B", style: "footer" }],
      },
    ],
    scenes: [
      {
        id: "scene",
        objects: [
          { ...box, fontId: "unused", style: "body" },
          { id: "title", kind: "text", text: "A", style: "body", fontId: "direct" },
        ],
        steps: [],
      },
    ],
  });
  const projection = publicScene(d).definition;
  assert.deepEqual(
    projection.assets.map((a) => a.id),
    ["direct", "shared"],
  );
  const handout = handoutData({
    project: d,
    packets: assets.map((a) => ({ ...a, base64: "AA==" })),
  });
  assert.deepEqual(
    handout.packets.map((a) => a.sha256),
    projection.assets.map((a) => a.sha256),
  );
  assert.equal(handout.definition.scenes[0].objects[1].fontId, "a0");
  assert.equal(handout.definition.layers[0].objects[0].fontId, "a1");
  assert.ok(!JSON.stringify(projection).includes("unused"));
  assert.ok(registerScene(projection));
  const paint = frameAt(projection, initial(), 0).nodes.map((n) => n.paint);
  assert.equal(paint[1].fill, "#111111");
  assert.equal(paint[1].fontId, "direct");
  assert.equal(paint[2].fontId, "shared");
  assert.equal(d.definition.scenes[0].objects[0].fontId, "unused");
});

test("display samples settle on the last frame, freeze on pause and keep live loops moving", () => {
  const definition = make([[click], [{ ...click, repeat: "forever" }]]);
  const view = { ...initial(), step: 1, elapsedUs: 90000 };
  const sample = (delta, overrides = {}) =>
    displaySample({ definition }, { view, running: true, paused: false, ...overrides }, delta);
  assert.ok(sample(9999).moving);
  const settled = sample(10000);
  assert.equal(settled.moving, false);
  assert.equal(settled.time, 100000);
  assert.deepEqual(sample(700000).frame(), frameAt(definition, view, 790000));
  for (const mode of [{ paused: true }, { running: false }]) {
    const frozen = sample(500000, mode);
    assert.equal(frozen.time, view.elapsedUs);
    assert.equal(frozen.moving, false);
  }
  const loop = { ...view, step: 2 };
  assert.ok(sample(500000, { view: loop }).moving);
  assert.equal(sample(500000, { view: { ...loop, ended: true } }).moving, false);
});

test("Sparse endpoints compose simultaneous tracks, skipped steps and independent backward seeks", () => {
  const steps = Array.from({ length: 100 }, () => []);
  steps[0] = [
    click,
    { ...click, start: "with", to: { y: 50 } },
    { ...click, start: "after", to: { x: 200 } },
  ];
  steps[33] = [{ ...click, to: { x: 400 } }];
  steps[60] = [{ ...click, to: { y: 0 }, repeat: "forever" }];
  steps[99] = [{ ...click, to: { x: 600 }, delayMs: 100 }];
  const d = make(steps);
  for (const [step, time, x, y] of [
    [100, 150, 500, 50],
    [1, 50, 50, 25],
    [34, 50, 300, 50],
    [61, 50, 400, 25],
    [62, 0, 400, 50],
    [2, 0, 200, 50],
    [100, 0, 400, 50],
    [0, 0, 0, 0],
  ]) {
    assert.deepEqual(at(d, step, time).screen.slice(4), [x, y]);
  }
});
