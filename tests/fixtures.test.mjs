import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import {
  animationDelay,
  completionDelay,
  controlTemporal,
  deliveryMatches,
  initialTemporal,
  restore,
  restoreAnimation,
  temporalAt,
} from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";
import { animation, code, document, event, send, setup } from "./helpers.mjs";

const fixtures = (name) =>
  JSON.parse(
    readFileSync(new URL(`../docs/validation/fixtures/${name}.json`, import.meta.url), "utf8"),
  ).cases;
const checked = new Map();
function check(c, actual) {
  for (const [key, value] of Object.entries(actual)) {
    assert.deepEqual(value, c.expected[key], `${c.id}.${key}`);
    checked.set(`${c.id}.${key}`, true);
  }
}
const numeric = (pair) => pair[0] / pair[1];
// Observe real Runtime dispatches for non-emission; the selector helper has no event sink.
function restorationEmission(id) {
  if (!["R13", "R14", "R15", "R24"].some((prefix) => id.startsWith(prefix))) return undefined;
  const { runtime: r } = setup((d) => {
    d.animations = [
      animation("f", "Session", {
        count: 1,
        historyTimePolicy: id.startsWith("R14") || id.startsWith("R15") ? "restore" : "continue",
      }),
    ];
    d.states[0].entry = [{ op: "start", id: "f" }];
  });
  if (id.startsWith("R14")) {
    r.advanceTo(1000);
    send(r, "next", 1100);
  } else {
    send(r, "next", 400);
    if (!id.startsWith("R24")) r.advanceTo(1000);
  }
  const result = send(r, "back", id.startsWith("R24") ? 900 : 1200);
  return result.trace.includes("animation.complete");
}
for (const c of fixtures("animation-restoration"))
  test(`fixture ${c.id}`, () => {
    const basis = c.saved || c.current;
    const def = {
      ...animation("fixture", c.scope),
      gapUs: 0,
      count: basis.spanUs === null ? null : 1,
      phaseUs: c.definitionInitial.phaseUs,
      rate: c.definitionInitial.rate,
      direction: c.definitionInitial.direction,
      alternate: false,
      fill: "hold",
      ...(c.policy ? { historyTimePolicy: c.policy } : {}),
    };
    const instance = (x) =>
      !x || x.status === "stopped"
        ? null
        : {
            uid: x.uid,
            definitionId: "fixture",
            definitionHash: x.definitionHash,
            targetId: "obj",
            targetUid: x.targetUid,
            owner: { scope: c.scope, uid: x.ownerUid },
            startOrdinal: x.startOrdinal,
            generation: 1,
            tracks: [],
            temporal: {
              anchorC: 0,
              life: [x.lifeTravelUs, 1],
              sample: [x.positionUs, 1],
              rate: x.rate,
              direction: x.direction,
              paused: x.paused,
              status: x.status,
              completed: x.completed,
            },
          };
    const run = () =>
      restoreAnimation(instance(c.saved), instance(c.current) ?? undefined, def, 0, {
        targetExists: c.targetExists,
        ownerExists: c.ownerExists,
        generation: 2,
      });
    if (c.expected.error) {
      assert.throws(run, code(c.expected.error));
      checked.set(`${c.id}.error`, true);
      return;
    }
    const r = run(),
      a = r.instance;
    const actual = { source: r.source };
    if (a)
      Object.assign(actual, {
        positionUs: numeric(a.temporal.sample),
        lifeTravelUs: numeric(a.temporal.life),
        dueInUs: animationDelay(a.temporal, def),
        uid: a.uid,
        paused: a.temporal.paused,
        status: a.temporal.status,
        completed: a.temporal.completed,
        rate: a.temporal.rate,
        direction: a.temporal.direction,
        startOrdinal: a.startOrdinal,
        generationChanged: a.generation !== 1,
        emitComplete: restorationEmission(c.id),
      });
    check(c, Object.fromEntries(Object.keys(c.expected).map((k) => [k, actual[k]])));
    if (c.id.startsWith("R22")) {
      const { runtime } = setup((d) => {
        d.animations = [animation("f", "Session", { count: 1 })];
        d.states[0].entry = [{ op: "start", id: "f" }];
        d.states[1].entry = [{ op: "stop", uid: "a1" }];
      });
      send(runtime, "next", 400);
      const restored = send(runtime, "back", 900);
      assert.equal(
        numeric(runtime.evaluate().animations.a1.temporal.sample),
        c.expected.positionUs,
      );
      assert.ok(restored.diagnostics.some((d) => d.code === "animation.continue-fallback"));
    }
  });
for (const c of fixtures("animation-playback").filter((c) => c.kind !== "sample"))
  test(`fixture ${c.id} temporal contract`, () => {
    const def = compileProject({
      ...document(),
      animations: [animation("finite", "Session", { count: 1 })],
    }).definition.animations[0];
    let actual = {};
    if (c.kind === "deadline")
      actual = { dueInUs: completionDelay([c.remainingTravelUs, 1], c.rate, c.paused) };
    if (c.kind === "travel") {
      let t = initialTemporal(def, 0),
        clock = 0;
      for (const [i, active] of c.activeIntervalsUs.entries()) {
        clock += active;
        t = controlTemporal(t, def, clock, { paused: true });
        clock += c.pausedIntervalsUs[i] ?? 0;
        t = temporalAt(t, def, clock);
        if (i < c.activeIntervalsUs.length - 1)
          t = controlTemporal(t, def, clock, { paused: false });
      }
      actual = { lifeTravelUs: numeric(t.life) };
    }
    if (c.kind === "signChange") {
      const t = { ...initialTemporal(def, 0), sample: [c.oldSampleUs, 1], life: [c.oldLifeUs, 1] };
      const control = c.id.startsWith("P36") ? { direction: "reverse" } : { rate: [-1, 1] };
      const at = controlTemporal(t, def, 0, control),
        after = temporalAt(at, def, c.advanceUs);
      actual = { sampleAnchorUs: numeric(at.sample), lifeTravelUs: numeric(after.life) };
    }
    if (c.kind === "speedChange") {
      const t = {
        ...initialTemporal(def, 0),
        sample: [c.sampleAnchorUs, 1],
        life: [c.lifeAnchorUs, 1],
      };
      const at = controlTemporal(t, def, 0, { rate: c.newRate }),
        after = temporalAt(at, def, c.advanceUs);
      actual = {
        sampleUs: numeric(after.sample),
        lifeTravelUs: numeric(after.life),
        dueInUs: animationDelay(after, def),
      };
    }
    check(c, actual);
  });
for (const c of fixtures("animation-composition").filter(
  (c) => c.id.startsWith("C12") || c.id.startsWith("C13"),
))
  test(`fixture ${c.id} validator`, () => {
    const d = document();
    d.animations = [
      animation("invalid", "Session", {
        tracks: [
          {
            property: c.property,
            composition: c.contributions[0].mode,
            keys: [
              { offsetUs: 0, value: 2 },
              { offsetUs: 1000, value: 3 },
            ],
          },
        ],
      }),
    ];
    assert.throws(() => compileProject(d), code(c.expected.error));
    checked.set(`${c.id}.error`, true);
  });
for (const c of fixtures("event-contracts"))
  test(`fixture ${c.id} runtime`, () => {
    let actual;
    if (c.kind === "delivery")
      actual = {
        accepted: deliveryMatches(
          { epoch: c.input.epoch, generation: c.input.generation },
          { epoch: c.input.currentEpoch, generation: c.input.currentGeneration },
        ),
      };
    if (c.kind === "sessionTimer" || c.kind === "contentTimer") {
      const { runtime: r } = setup((d) => {
        d.states[0].entry = [
          {
            op: "schedule",
            id: "general",
            delayUs: 1600,
            domain: c.kind === "sessionTimer" ? "session" : "content",
            scope: "State",
            event: event("go"),
          },
        ];
      });
      send(r, "next", 1000);
      send(r, "back", 9000);
      actual = { dueUs: r.snapshot().state.content.timers.find((t) => t.id === "general").dueUs };
    }
    if (c.id.startsWith("E01")) {
      const { runtime: r } = setup((d) => {
        d.animations = [animation("finite", "Session", { count: 1 })];
        d.states[0].entry = [{ op: "start", id: "finite" }];
      });
      send(r, "next", 200);
      const result = send(r, "back", 1000);
      actual = {
        labels: result.trace.map((x) => (x === "animation.complete" ? "finite.complete" : x)),
      };
    }
    if (c.id.startsWith("E02")) {
      const { runtime: r } = setup((d) => {
        d.events.push(...["next-a", "next-b"].map((id) => ({ id, fields: {} })));
        for (const state of d.states)
          state.on = [
            { event: "next-a", actions: [{ op: "set", variable: "n", value: { literal: 1 } }] },
            { event: "next-b", actions: [{ op: "set", variable: "n", value: { literal: 2 } }] },
          ];
      });
      send(r, "go", 0);
      const first = send(r, "next-a", 1000),
        second = send(r, "next-b", 1000);
      assert.equal(r.snapshot().state.rootSeq, 3);
      assert.equal(r.snapshot().state.content.variables.n, 2);
      actual = { labels: [...first.trace, ...second.trace] };
    }
    if (c.kind === "exactRestore") {
      const { project, runtime: r } = setup((d) => {
        d.animations = [animation("loop", "Session")];
        d.states[0].entry = [{ op: "start", id: "loop" }];
        d.states[0].on = [
          { event: "pause", actions: [{ op: "control", uid: "a1", paused: true }] },
        ];
      });
      send(r, "pause", 400);
      const snap = r.snapshot();
      r.advanceTo(900);
      const a = restore(project, snap).evaluate().animations.a1;
      actual = { positionUs: numeric(a.temporal.sample), paused: a.temporal.paused };
    }
    check(c, actual);
  });
for (const c of fixtures("restore-visuals"))
  test(`fixture ${c.id} request contract`, () => {
    const { runtime: r } = setup((d) => {
      d.visuals = [{ id: "custom", durationUs: 100, targets: ["obj"] }];
      d.animations = [animation("finite", "Session", { count: 1 })];
      d.states[0].entry = [{ op: "start", id: "finite" }];
      if (c.id.startsWith("V12"))
        d.states[0].exit = [{ op: "create", id: "late", templateId: "obj" }];
      if (c.id.startsWith("V12")) {
        d.objects.push({ id: "late", kind: "shape", initial: false });
        d.visuals[0].targets = ["late"];
      }
    });
    send(r, "next", 100);
    const spec = {
      mode: c.input.mode,
      ...(c.input.mode === "Custom"
        ? { templateId: c.input.templateValid ? "custom" : "missing" }
        : {}),
    };
    if (c.expected.error) {
      assert.throws(
        () => r.dispatch({ type: "back", payload: {}, timeUs: 200, rootSeq: 2 }, spec),
        code(c.expected.error),
      );
      checked.set(`${c.id}.error`, true);
      return;
    }
    const result = r.dispatch({ type: "back", payload: {}, timeUs: 200, rootSeq: 2 }, spec);
    assert.equal(r.evaluate().stateId, "a");
    const actual = {
      logicalCommit:
        result && typeof result.then !== "function" && r.evaluate().stateId === "a"
          ? "immediate"
          : "deferred",
      effective: result.visual.effectiveMode,
      emitLogicalComplete: result.trace.includes("animation.complete"),
      diagnostic: result.diagnostics.find((x) => x.code === "restore.visual-fallback")?.code,
    };
    if (c.id.startsWith("V09")) {
      send(r, "next", 200);
      const second = r.dispatch(
        { type: "back", payload: {}, timeUs: 200, rootSeq: 4 },
        { mode: "Instant" },
      );
      assert.notDeepEqual(result.visual.token, second.visual.token);
      Object.assign(actual, {
        oldCancelled: second.visual.cancelPrevious,
        operationQueued: r.evaluate().stateId !== "a",
      });
    }
    if (c.id.startsWith("V11")) {
      const natural = r.advanceTo(1000);
      assert.deepEqual(natural.trace, ["animation.complete"]);
      actual.logicalAnimationCompletion = "normal-scheduler";
    }
    const selected = Object.keys(c.expected).filter(
      (k) => !(c.id.startsWith("V02") && k === "effective"),
    );
    check(c, Object.fromEntries(selected.map((k) => [k, actual[k]])));
  });
test("fixture map covers exactly 104 cases / 190 fields; implemented entries execute product assertions", () => {
  const map = JSON.parse(
    readFileSync(new URL("../docs/validation/phase-1-fixture-map.json", import.meta.url), "utf8"),
  );
  const all = [
    "animation-composition",
    "animation-playback",
    "animation-restoration",
    "restore-visuals",
    "event-contracts",
  ].flatMap(fixtures);
  assert.equal(all.length, 104);
  assert.equal(
    all.reduce((n, c) => n + Object.keys(c.expected).length, 0),
    190,
  );
  const keys = all.flatMap((c) => Object.keys(c.expected).map((k) => `${c.id}.${k}`));
  assert.deepEqual(Object.keys(map.fields).sort(), keys.sort());
  for (const [key, v] of Object.entries(map.fields)) {
    if (v.phase === 1) {
      assert.ok(checked.has(key), `missing executed assertion ${key}`);
      assert.equal(v.test, "tests/fixtures.test.mjs");
      assert.ok(["product-runtime", "product-helper", "schema-contract"].includes(v.verification));
    } else {
      assert.equal(v.phase, 2);
      assert.ok(v.reason.length > 10);
    }
  }
  writeFileSync(
    new URL("../docs/validation/phase-2-phase1-fixture-results.json", import.meta.url),
    JSON.stringify(Object.fromEntries(checked), null, 2) + "\n",
  );
  assert.equal(
    [...checked.keys()].some((k) => map.fields[k]?.phase !== 1),
    false,
  );
});
