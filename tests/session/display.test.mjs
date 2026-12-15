import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effectiveImageId, frameSignature } from "@simpresentary/browser";
import { hash } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { Authority } from "../../packages/session/authority.mjs";
import { displayAt } from "../../packages/session/projection.mjs";
import { Replica } from "../../packages/session/protocol.mjs";
import { receiveFrame } from "../../packages/session/receive.mjs";
import { fadeProject, mediaProject, reverseProject } from "./media.mjs";

const sample = (name) =>
  JSON.parse(
    readFileSync(
      "examples/" + name.replace(/\/project$/, "") + "/project.simpresentary.json",
      "utf8",
    ),
  );
const session = "S".repeat(43),
  connection = "C".repeat(43),
  token = "a".repeat(43);
const ctx = {
  session,
  connection,
  role: "presenter",
  ready: true,
  synced: true,
  relay: "https://127.0.0.2",
};
const decode = (m, changes = {}) =>
  receiveFrame(JSON.stringify({ v: 1, session, connection, ...m }), { ...ctx, ...changes });
const welcome = (scene, role = "presenter") =>
  decode(
    {
      type: "welcome",
      role,
      scene,
      identity: hash(scene),
      client: token,
      token,
      media: token,
      last: 0,
      ...(role === "presenter"
        ? {
            audience: "http://127.0.0.1:8080/audience/" + session + "#" + token,
            relay: "https://127.0.0.2",
          }
        : {}),
    },
    { connection: null, role },
  ).scene;
const frame = (
  state,
  scene,
  type = "snapshot",
  role = "presenter",
  seq = 1,
  digest = hash(state),
) => decode({ type, state, digest, seq }, { scene, role });
function setup(doc, checkpoint) {
  let t = 0;
  const a = new Authority(compileProject(doc), () => t, { checkpoint });
  const scene = welcome(a.scene.definition);
  const send = (op, choice = "") => {
    const r = a.command(
      { op, choice, epoch: a.runtime.sessionInfo().epoch, visit: a.runtime.status().visitUid },
      "presenter",
    );
    assert.equal(r.status, "executed", op + " " + choice);
  };
  const inspect = () => {
    const states = a.projectRoles();
    states.presenter.devices = [];
    for (const [role, state] of Object.entries(states)) {
      const replica = new Replica();
      for (const seq of [1, 2]) {
        const m = frame(
          state,
          role === "remote" ? undefined : scene,
          seq === 1 ? "snapshot" : "update",
          role,
          seq,
        );
        assert.equal(replica.accept(m), "applied");
      }
    }
    return states.presenter;
  };
  return {
    a,
    scene,
    send,
    inspect,
    tick: (n) => {
      t += n;
      a.advance();
    },
  };
}
function rejectMutations(state, scene, edits) {
  for (const [label, edit] of Object.entries(edits)) {
    const bad = structuredClone(state);
    edit(bad, bad.view.objects, bad.view.animations);
    for (const type of ["snapshot", "update"]) assert.throws(() => frame(bad, scene, type), label);
  }
}
test("N01 label boundaries and reserved collection keys", () => {
  const doc = sample("phase3/project");
  for (const projectId of ["normal", "prototype", "constructor", "0", "0_a-Z", "x".repeat(80)])
    assert.equal(setup({ ...doc, projectId }).inspect().projectId, projectId);
  const { scene, inspect } = setup(doc);
  const s = inspect();
  for (const projectId of ["", "a".repeat(81), "_a", "a.b", "a ", "発表", 23]) {
    assert.throws(() => compileProject({ ...doc, projectId }));
    assert.throws(() => frame({ ...s, projectId }, scene));
  }
  for (const id of ["constructor", "prototype", "__proto__"]) {
    assert.throws(() =>
      compileProject({ ...doc, objects: [...doc.objects, { id, kind: "group" }] }),
    );
    assert.throws(() => frame({ ...s, stateId: id }, scene));
  }
});
test("N02 only validated immutable scene definitions bind later frames", () => {
  const { a, scene, inspect } = setup(sample("phase3/project"));
  const s = inspect();
  assert.throws(() => {
    scene.objects[0].kind = "group";
  });
  assert.throws(() => frame(s, structuredClone(scene)));
  for (const edit of [
    (d) => {
      d.objects.find((o) => o.id === "camera").kind = "other";
    },
    (d) => {
      d.objects.find((o) => o.id === "camera").space = "screen";
    },
    (d) => {
      d.objects.find((o) => o.id === "camera").extra = 1;
    },
    (d) => {
      d.objects.find((o) => o.id === "camera").parentId = "paper";
    },
    (d) => {
      d.objects.push(d.objects.find((o) => o.id === "camera"));
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").paint.fill = "#bad";
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").paint.path = "M -";
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").paint.fontId = "none";
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").assetId = "jp";
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").pathBinding = { pathId: "paper", rotate: true };
    },
    (d) => {
      d.objects.find((o) => o.id === "paper").semantic = { role: "a", order: 0 };
    },
    (d) => {
      d.assets[0].mime = "text/html";
    },
    (d) => {
      delete d.assets[0].fontFamily;
    },
    (d) => {
      d.logicalViewport.width = 16385;
    },
    (d) => {
      d.animations[0].targetId = "absent";
    },
    (d) => {
      d.animations[0].slots[0].property = "absent";
    },
    (d) => {
      d.animations[0].durationUs = 0;
    },
    (d) => {
      d.animations[0].count = Number.MAX_SAFE_INTEGER;
    },
    (d) => {
      delete d.animations[0].fixedKeys;
    },
  ]) {
    const d = structuredClone(a.scene.definition);
    edit(d);
    assert.throws(() => welcome(d), String(edit));
  }
});
test("N02 recomputed digest never authorizes invalid nested fields or references", () => {
  const { scene, inspect, send } = setup(sample("phase3/project"));
  send("start");
  send("next");
  const s = inspect();
  rejectMutations(s, scene, {
    unknown: (_, o) => {
      o.paper.kind = "other";
    },
    wrong: (_, o) => {
      o.paper.kind = "camera";
    },
    empty: (_, o) => {
      o.paper.uid = "";
    },
    uid: (_, o) => {
      o.paper.uid = "o01";
    },
    duplicate: (_, o) => {
      o.paper.uid = o.camera.uid;
    },
    missing: (_, o) => {
      delete o.paper.parentId;
    },
    parent: (_, o) => {
      o.paper.parentId = "missing";
    },
    extra: (_, o) => {
      o.paper.access = "public";
    },
    property: (_, o) => {
      o.paper.base.x = "1";
    },
    range: (_, o) => {
      o.paper.base.opacity = 1.1;
    },
    color: (_, o) => {
      o.paper.base.color = "red";
    },
    asset: (_, o) => {
      o.paper.base.assetId = "missing";
    },
    definition: (_, o) => {
      o.unknown = { ...o.paper, id: "unknown", uid: "o999" };
    },
    time: (x) => {
      x.view.sessionUs++;
    },
    role: (x) => {
      x.note.script = 1;
    },
    field: (x) => {
      x.private = true;
    },
    branch: (x) => {
      x.branches = ["constructor"];
    },
    effect: (x) => {
      x.effect = {};
    },
    target: (_, o, a) => {
      a.a1.targetId = "paper";
    },
    orphan: (_, o) => {
      delete o.camera;
    },
    animation: (_, o, a) => {
      a.a1.definitionId = "unknown";
    },
    ordinal: (_, o, a) => {
      a.a1.startOrdinal = 0;
    },
    wrongKey: (_, o, a) => {
      a.a1.uid = "a2";
    },
    future: (_, o, a) => {
      a.a1.temporal.anchorC++;
    },
    rate: (_, o, a) => {
      a.a1.temporal.rate = [1, 0];
    },
    sample: (_, o, a) => {
      a.a1.temporal.sample = [0, 3];
    },
    stale: (_, o, a) => {
      a.a1.temporal.status = "completed";
    },
    life: (_, o, a) => {
      a.a1.temporal.life = [-1, 1];
    },
    released: (_, o, a) => {
      a.a1.released = [0, 0];
    },
    overflow: (_, o, a) => {
      a.a1.released = [100];
    },
    capture: (_, o, a) => {
      a.a1.captures = [];
    },
    offset: (_, o, a) => {
      a.a1.tracks[0].keys[0].offsetUs = 5;
    },
    key: (_, o, a) => {
      a.a1.tracks[0].keys.at(-1).value++;
    },
    track: (_, o, a) => {
      a.a1.tracks[0].priority++;
    },
    easing: (_, o, a) => {
      a.a1.tracks[0].keys[0].easing = [1, 2, 3, 4];
    },
  });
  const r = new Replica();
  assert.equal(r.accept(frame(s, scene)), "applied");
  const last = r.state;
  assert.equal(r.accept(frame(s, scene, "update", "presenter", 2, "0".repeat(64))), "resync");
  assert.equal(r.state, last);
  assert.equal(r.seq, 1);
  assert.equal(r.accept(frame(s, scene, "snapshot", "presenter", 3)), "applied");
});
test("N02 graph cycles, live parent and private data", () => {
  const d = sample("phase2/reverse");
  d.objects.push(
    { id: "root", kind: "group" },
    { id: "group", kind: "group", parentId: "root" },
    { id: "hidden", access: "presenter", kind: "text", base: { text: "SECRET" } },
  );
  d.assets = [
    {
      id: "hiddenMedia",
      access: "presenter",
      path: "assets/" + "0".repeat(64) + ".png",
      sha256: "0".repeat(64),
      mime: "image/png",
      bytes: 1,
    },
  ];
  const { scene, inspect } = setup(d),
    s = inspect();
  assert.doesNotMatch(JSON.stringify([scene, s]), /hidden|SECRET/);
  const bad = structuredClone(scene);
  bad.objects.find((o) => o.id === "root").parentId = "group";
  assert.throws(() => welcome(bad));
  rejectMutations(s, scene, {
    cycle: (_, o) => {
      o.root.parentId = "group";
    },
    orphan: (_, o) => {
      delete o.root;
    },
  });
});
test("N02 real transitions, pause, stop, rescue and checkpoint across four samples", () => {
  for (const name of ["phase3/project", "phase2/project", "phase2/lifecycle", "phase2/reverse"]) {
    const doc = sample(name),
      { a, inspect, send, tick } = setup(doc);
    const seen = new Set([inspect().stateId]);
    send("start");
    for (let i = 0; i < (name === "phase2/reverse" ? 1 : 2); i++) {
      send("next");
      tick(50000);
      seen.add(inspect().stateId);
    }
    if (name === "phase3/project") {
      send("branch", "detail");
      seen.add(inspect().stateId);
      send("next");
      seen.add(inspect().stateId);
      assert.equal(seen.size, 5);
    }
    send("pause-content");
    tick(41000);
    inspect();
    send("resume-content");
    send("stop");
    inspect();
    setup(doc, a.checkpoint()).inspect();
    send("back", "Instant");
    inspect();
  }
});
for (const mode of ["Reverse", "custom:return"])
  test("N02 " + mode + " effect and trace", () => {
    const { inspect, scene, send, tick } = setup(sample("phase2/reverse"));
    send("start");
    send("next");
    tick(400000);
    send("back", mode);
    tick(1000);
    const s = inspect();
    assert.equal(s.effect.mode, mode === "Reverse" ? "Reverse" : "Custom");
    rejectMutations(s, scene, {
      id: (x) => {
        x.visual.viewEffectId++;
      },
      duration: (x) => {
        x.effect.durationUs = 0;
      },
      source: (x) => {
        x.effect.source.camera.matrix.pop();
      },
      target: (x) => {
        x.effect.targets.push("missing");
      },
      trace: (x) => {
        if (x.effect.trace) x.effect.trace.view.objects.box.uid = "";
        else x.effect.source.nodes[0].properties.width = 0;
      },
      cursor: (x) => {
        x.effect.cursorUs = 1;
      },
    });
  });
test("N02 Retarget inserts a captured key, releases partial tracks and preserves Back policies", () => {
  for (const historyTimePolicy of ["continue", "restore", "restart"]) {
    const doc = sample("phase2/reverse");
    const tracks = ["x", "y"].map((property) => ({
      property,
      keys: [
        { offsetUs: 0, value: 0 },
        { offsetUs: 1000, value: 100 },
      ],
    }));
    const animation = {
      targetId: "box",
      durationUs: 1000,
      scope: "Session",
      tracks,
      historyTimePolicy,
      count: 1,
    };
    doc.animations = [
      { ...animation, id: "old" },
      { ...animation, id: "fresh", phaseUs: 100, fill: "restore" },
    ];
    doc.states[0].entry = [{ op: "start", id: "old" }];
    doc.states[1].entry = [{ op: "retarget", id: "fresh", properties: ["x"] }];
    const { inspect, scene, send, tick } = setup(doc);
    send("start");
    tick(250);
    send("next");
    const s = inspect();
    assert.deepEqual(s.view.animations.a1.released, [0]);
    assert.equal(s.view.animations.a2.tracks[0].keys[1].offsetUs, 100);
    rejectMutations(s, scene, {
      insertion: (_, o, a) => {
        a.a2.tracks[0].keys[1].offsetUs++;
      },
    });
    tick(1200);
    const end = inspect();
    assert.equal(end.view.animations.a1.temporal.completed, true);
    assert.equal(end.view.animations.a2, undefined);
    send("back", "Instant");
    inspect();
  }
});
test("N03 HTTPS canonical origin, explicit default and strict alternatives", () => {
  const url = "https://127.0.0.2",
    tail = "/remote/" + session + "#" + token;
  for (const port of ["", ":443"]) decode({ type: "invite", url: url + port + tail });
  for (const host of [
    "https://127.0.0.2:0443",
    "http://127.0.0.2",
    "https://127.0.0.2@8.8.8.8",
    "https://8.8.8.8",
    "https://127.0.0.2:8443",
  ])
    assert.throws(() => decode({ type: "invite", url: host + tail }));
});

// Count one generated state once, independent of roles, packet type and pixels.
function rendered(x) {
  const state = x.inspect();
  const display = displayAt({ definition: x.scene }, state, 0);
  assert.equal(frameSignature(display), frameSignature(x.a.controller.frame()));
  return effectiveImageId(display.nodes.find((n) => n.id === "box"));
}
test("N05/N06 generated image and SVG tracks: definition/base, phase, key boundaries, restore and live display", () => {
  let generated = 0;
  for (const kind of ["image", "svg"])
    for (const placement of ["definition", "base", "both"])
      for (const fill of ["hold", "restore"])
        for (const phase of [0, 125000]) {
          const doc = mediaProject(kind, placement, fill, phase);
          const first = kind === "image" ? "raster" : "mark",
            second = first === "mark" ? "raster" : "mark";
          const x = setup(doc);
          const verify = (y, id) => {
            assert.equal(rendered(y), id);
            generated++;
          };
          verify(x, first);
          x.send("start");
          x.send("next");
          let last = 0;
          for (const time of [
            0,
            1,
            499999 - phase,
            500000 - phase,
            999999 - phase,
            1000000 - phase,
            1000001,
          ]) {
            x.tick(time - last);
            last = time;
            const expected = time + phase >= 500000 && time + phase < 1000000 ? second : first;
            verify(x, expected);
            if (time === 1) verify(setup(doc, x.a.checkpoint()), first);
          }
          x.send("back", "Instant");
          verify(x, first);
        }
  assert.equal(generated, 240);
});
test("N05 generated partial Retarget, released media, looping and interruption across Back policies", () => {
  let generated = 0;
  for (const historyTimePolicy of ["continue", "restore", "restart"]) {
    const doc = mediaProject();
    const media = doc.animations[0];
    Object.assign(media, { scope: "Session", historyTimePolicy, count: 2 });
    media.tracks.push(reverseProject().animations[0].tracks[0]);
    doc.animations.push({ ...media, id: "again", phaseUs: 250000 });
    doc.states[0].entry = [{ op: "retarget", id: "move" }];
    doc.states[1].entry = [{ op: "retarget", id: "again", properties: ["assetId"] }];
    const x = setup(doc);
    x.send("start");
    x.tick(150000);
    x.send("next");
    assert.deepEqual(x.inspect().view.animations.a1.released, [0]);
    for (const step of [1, 249999, 750000, 1, 1000000]) {
      x.tick(step);
      rendered(x);
      generated++;
    }
    x.send("back", "custom:return");
    rendered(x);
    generated++;
    x.send("next");
    rendered(x);
    generated++;
  }
  assert.equal(generated, 21);
});
test("N05/N06 recomputed media mutations fail before Replica commit", () => {
  const doc = mediaProject("image", "base");
  const x = setup(doc);
  const state = x.inspect();
  rejectMutations(state, x.scene, {
    missing: (_, o) => delete o.box.base.assetId,
    empty: (_, o) => {
      o.box.base.assetId = "";
    },
    unknown: (_, o) => {
      o.box.base.assetId = "private";
    },
  });
  const font = structuredClone(x.scene);
  Object.assign(
    font.assets.find((a) => a.id === "raster"),
    { mime: "font/woff2", fontFamily: "JP" },
  );
  assert.throws(() => frame(state, welcome(font)));
  x.send("start");
  x.send("next");
  rejectMutations(x.inspect(), x.scene, {
    unresolved: (_, o, a) => {
      delete o.box.base.assetId;
      a.a1.tracks[0].keys[0].value = "";
    },
    unknownCapture: (_, o, a) => {
      a.a1.tracks[0].keys[0].value = "absent";
    },
    emptyFixed: (_, o, a) => {
      a.a1.tracks[0].keys[1].value = "";
    },
    wrongFixed: (_, o, a) => {
      a.a1.tracks[0].keys[1].value = "raster";
    },
    badSlot: (_, o, a) => {
      a.a1.captureSlots = [1];
    },
    missingRelease: (_, o, a) => {
      delete a.a1.released;
    },
  });
  const normal = mediaProject();
  normal.states[1].entry = [{ op: "start", id: "move" }];
  const y = setup(normal);
  y.send("start");
  y.send("next");
  rejectMutations(
    y.inspect(),
    y.scene,
    Object.fromEntries(
      ["", "unknown", "mark"].map((value) => [
        value,
        (_, o, a) => {
          a.a1.tracks[0].keys[0].value = value;
        },
      ]),
    ),
  );
  const z = setup(mediaProject());
  z.send("start");
  z.send("next");
  rejectMutations(z.inspect(), z.scene, {
    missingMarker: (_, o, a) => delete a.a1.captureSlots,
    noFallback: (_, o, a) => {
      a.a1.tracks[0].keys[0].value = "absent";
    },
  });
});
function reverseCase(privateOnly = false, empty = false) {
  const d = reverseProject();
  d.objects.push(
    { id: "cam", kind: "camera" },
    { id: "secret", access: "presenter", kind: "shape", base: { x: 80 } },
  );
  if (privateOnly) {
    if (empty) {
      d.objects.shift();
      d.visuals = [];
    }
    d.animations[0].targetId = "secret";
  } else {
    d.objects.push(
      { id: "root", kind: "group", space: "screen" },
      { id: "child", kind: "shape", parentId: "root" },
    );
    d.animations.push({
      ...d.animations[0],
      id: "pan",
      targetId: "cam",
      tracks: [
        {
          property: "centerX",
          keys: [
            { offsetUs: 0, value: 320 },
            { offsetUs: 1000000, value: 660 },
          ],
        },
      ],
    });
    d.states[1].entry.push({ op: "start", id: "pan" });
  }
  const x = setup(d);
  x.send("start");
  x.tick(100);
  x.send("next");
  x.tick(400000);
  x.send("back", "Reverse");
  return x;
}
test("N07 generated public subset, camera, zero nodes, pause, stop and interrupt", () => {
  let generated = 0;
  for (const [privateOnly, empty] of [
    [false, false],
    [true, false],
    [true, true],
  ]) {
    const x = reverseCase(privateOnly, empty);
    function verify() {
      const s = x.inspect();
      assert.equal(s.effect.mode, "Reverse");
      assert.equal(s.effect.targets.length, empty ? 0 : privateOnly ? 1 : 3);
      assert.doesNotMatch(JSON.stringify([x.scene, s]), /secret/);
      const f = displayAt({ definition: x.scene }, s, 0);
      const direct = x.a.controller.frame();
      direct.nodes = direct.nodes.filter((n) => n.id !== "secret");
      assert.equal(frameSignature(f), frameSignature(direct));
      generated++;
    }
    verify();
    x.send("pause-content");
    x.tick(1);
    verify();
    x.send("resume-content");
    x.tick(210000);
    verify();
    x.send("stop");
    verify();
    x.send("start");
    x.send("next");
    assert.equal(x.inspect().effect, null);
    generated++;
  }
  assert.equal(generated, 15);
});
test("N07 correlated mutations cannot remove a node, substitute a trace or change either endpoint", () => {
  const x = reverseCase();
  const mutations = {
    empty: (e, t) => {
      e.targets = [];
      t.objects = {};
      t.animations = {};
    },
    trace: (e, t) => delete t.objects.child,
    targets: (e) => {
      e.targets = [];
    },
    both: (e, t) => {
      delete t.objects.child;
      e.targets = e.targets.filter((k) => k !== "child");
    },
    extra: (e) => e.targets.push("cam"),
    camera: (e, t) => delete t.objects.cam,
    uid: (e, t) => {
      t.objects.cam.uid = "o900";
    },
    parent: (e, t) => {
      t.objects.child.parentId = null;
    },
    kind: (e, t) => {
      t.objects.child.kind = "group";
    },
    base: (e, t) => {
      t.objects.box.base.y++;
    },
    animatedBase: (e, t) => {
      t.objects.box.base.x++;
    },
    source: (e) => {
      e.source.forward[0].values[0]++;
    },
    missingBinding: (e) => e.source.forward.pop(),
    wrongInstance: (e) => {
      e.source.forward[0].uid = "a99";
    },
    wrongDefinition: (e) => {
      e.source.forward[0].definitionId = "pan";
    },
    missingAnimation: (e, t) => delete t.animations.a1,
    initial: (e, t) => {
      t.animations.a1.tracks[0].keys[0].value++;
    },
    temporal: (e, t) => {
      t.animations.a1.temporal.sample = [1, 1];
    },
    duration: (e) => {
      e.trace.durationUs--;
    },
    cursor: (e) => {
      e.trace.startT++;
      e.trace.view.sessionUs++;
    },
  };
  assert.equal(Object.keys(mutations).length, 20);
  rejectMutations(
    x.inspect(),
    x.scene,
    Object.fromEntries(
      Object.entries(mutations).map(([k, f]) => [k, (s) => f(s.effect, s.effect.trace.view)]),
    ),
  );
});

test("N08 validate the actual Reverse sample before adopting a snapshot or update", () => {
  for (const kind of ["image", "svg"])
    for (const parent of [false, true]) {
      const { send, tick, scene, inspect } = setup(fadeProject(kind, parent));
      send("start");
      send("next");
      tick(1000000);
      send("back", "Reverse");
      let last = 0;
      for (const elapsed of [0, 1, 499999, 500000, 999999]) {
        tick(elapsed - last);
        last = elapsed;
        if (elapsed === 500000) send("stop");
        const s = inspect();
        assert.equal(s.effect.mode, "Reverse");
        const box = displayAt({ definition: scene }, s, 0).nodes.find((n) => n.id === "box");
        assert.equal(box.opacity > 0, elapsed > 0);
        const missing = structuredClone(s);
        delete missing.view.objects.box.base.assetId;
        delete missing.effect.trace.view.objects.box.base.assetId;
        const replica = new Replica();
        assert.equal(replica.accept(frame(s, scene)), "applied");
        const before = replica.state;
        if (!elapsed)
          assert.equal(replica.accept(frame(missing, scene, "update", "presenter", 2)), "applied");
        else
          for (const type of ["snapshot", "update"]) {
            assert.throws(() => replica.accept(frame(missing, scene, type, "presenter", 2)));
            assert.equal(replica.state, before);
            assert.equal(replica.seq, 1);
          }
        if (elapsed === 500000) {
          rejectMutations(s, scene, {
            destination: (x) => delete x.view.objects.box.base.assetId,
            trace: (x) => delete x.effect.trace.view.objects.box.base.assetId,
            unknown: (x) => {
              for (const v of [x.view, x.effect.trace.view]) v.objects.box.base.assetId = "unknown";
            },
          });
          send("start");
        }
      }
      tick(1);
      assert.ok(!inspect().effect);
    }
});

test("N08 preserve definition fallback and inherited invisibility during Reverse", () => {
  for (const kind of ["image", "svg"])
    for (const hidden of [false, true]) {
      const doc = fadeProject(kind, true, "definition");
      if (hidden) doc.objects[1].base.visible = false;
      const { send, tick, inspect, scene } = setup(doc);
      send("start");
      send("next");
      tick(1000000);
      send("back", "Reverse");
      tick(500000);
      const s = inspect();
      const node = displayAt({ definition: scene }, s, 0).nodes.find((n) => n.id === "box");
      assert.equal(node.visible, !hidden);
      assert.equal(effectiveImageId(node), doc.objects[0].assetId);
      if (hidden) {
        const def = structuredClone(scene);
        delete def.objects.find((o) => o.id === "box").assetId;
        frame(s, welcome(def));
      }
    }
});
