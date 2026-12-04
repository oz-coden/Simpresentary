import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";

const fixture = (name) =>
  JSON.parse(
    readFileSync(new URL("../docs/validation/fixtures/" + name + ".json", import.meta.url), "utf8"),
  ).cases;
const checked = {};
const check = (c, actual) => {
  for (const [key, value] of Object.entries(actual)) {
    assert.deepEqual(value, c.expected[key], `${c.id}.${key}`);
    checked[c.id + "." + key] = { api: "core evaluation / Runtime", actual: value };
  }
};
const doc = () => ({
  schemaVersion: 1,
  projectId: "fixture2",
  entryStateId: "a",
  objects: [{ id: "obj", kind: "shape", base: { x: 7 } }],
  events: ["pause", "resume", "speed", "direction", "retarget"].map((id) => ({ id, fields: {} })),
  states: [{ id: "a" }],
});
const send = (r, type, timeUs = 0) =>
  r.dispatch({ type, payload: {}, timeUs, rootSeq: r.snapshot().state.rootSeq + 1 });
const value = (r) =>
  C.resolveFrame(r.project, r.evaluate()).nodes.find((n) => n.id === "obj").properties.x;
for (const c of fixture("animation-composition"))
  test("Phase2 numerical fixture " + c.id, () => {
    const run = () => C.compose(c.property, c.base, c.contributions);
    if (c.expected.error) {
      assert.throws(run, (e) => e.code === c.expected.error);
      checked[c.id + ".error"] = { api: "compose", actual: c.expected.error };
      return;
    }
    const result = run(),
      actual = { value: result.value };
    if ("replaceValue" in c.expected) actual.replaceValue = result.replaceValue;
    if (c.retarget) {
      // Actual Runtime Retarget, with distinct definitions and instances, not a repeated capture formula.
      const d = doc();
      d.objects[0].base = { [c.property]: c.base };
      d.states[0].entry = [];
      d.animations = [];
      const contributions = [...c.contributions].sort((a, b) => a.startOrdinal - b.startOrdinal);
      for (const [i, x] of contributions.entries()) {
        const id = "def" + i;
        d.animations.push({
          id,
          targetId: "obj",
          durationUs: 1000,
          scope: "Session",
          tracks: [
            {
              property: c.property,
              composition: x.mode,
              priority: x.priority,
              keys: [
                { offsetUs: 0, value: x.value },
                { offsetUs: 1000, value: x.value },
              ],
            },
          ],
        });
        d.states[0].entry.push({ op: "start", id });
      }
      const sourceIndex = contributions.findIndex((x) => x.uid === c.retarget.uid),
        sourceUid = sourceIndex < 0 ? undefined : "a" + (sourceIndex + 1);
      d.animations.push({
        id: "new",
        targetId: "obj",
        durationUs: 1000,
        count: 1,
        scope: "Session",
        tracks: [
          {
            property: c.property,
            composition: c.retarget.mode,
            keys: [
              { offsetUs: 0, value: 0 },
              { offsetUs: 1000, value: c.retarget.mode === "Multiply" ? 3 : 80 },
            ],
          },
        ],
      });
      d.states[0].on = [
        {
          event: "retarget",
          actions: [{ op: "retarget", id: "new", ...(sourceUid ? { sourceUid } : {}) }],
        },
      ];
      const r = C.createRuntime(compileProject(d), { seed: 3 });
      send(r, "retarget");
      const newInstance = Object.values(r.snapshot().state.content.animations).find(
        (a) => a.definitionId === "new",
      );
      actual.capture = newInstance.captures[0].value;
      actual.afterStart = C.resolveFrame(r.project, r.evaluate()).nodes[0].properties[c.property];
    }
    check(c, actual);
  });
for (const c of fixture("animation-playback"))
  test("Phase2 direct-time fixture " + c.id, () => {
    if (c.kind === "deadline") {
      check(c, { dueInUs: C.completionDelay([c.remainingTravelUs, 1], c.rate, c.paused) });
      return;
    }
    const d = doc(),
      def = c.definition ?? {
        durationUs: 1000,
        gapUs: 0,
        count: 1,
        phaseUs: 0,
        rate: [1, 1],
        direction: "normal",
        alternate: false,
        fill: "hold",
        base: 7,
        delayUs: 0,
      };
    const { base, delayUs, ...time } = def;
    d.objects[0].base.x = base;
    d.animations = [
      {
        id: "f",
        targetId: "obj",
        ...time,
        scope: "Session",
        tracks: [
          {
            property: "x",
            keys: [
              { offsetUs: 0, value: 0 },
              { offsetUs: 1000, value: 100 },
            ],
          },
        ],
      },
    ];
    d.states[0].entry = delayUs
      ? [
          {
            op: "schedule",
            id: "delay",
            event: { type: "retarget", payload: {} },
            delayUs,
            scope: "Session",
            domain: "content",
          },
        ]
      : [{ op: "start", id: "f" }];
    d.states[0].on = [
      { event: "pause", actions: [{ op: "control", uid: "a1", paused: true }] },
      { event: "resume", actions: [{ op: "control", uid: "a1", paused: false }] },
      { event: "speed", actions: [{ op: "control", uid: "a1", rate: c.newRate ?? [-1, 1] }] },
      { event: "direction", actions: [{ op: "control", uid: "a1", direction: "reverse" }] },
      { event: "retarget", actions: [{ op: "start", id: "f" }] },
    ];
    const r = C.createRuntime(compileProject(d), { seed: 4 });
    let actual = {};
    if (c.kind === "sample") {
      r.advanceTo(c.atUs);
      actual = { value: value(r) };
    }
    if (c.kind === "travel") {
      let clock = 0;
      for (const [i, n] of c.activeIntervalsUs.entries()) {
        clock += n;
        send(r, "pause", clock);
        clock += c.pausedIntervalsUs[i] ?? 0;
        r.advanceTo(clock);
        if (i < c.activeIntervalsUs.length - 1) send(r, "resume", clock);
      }
      const a = r.evaluate().animations.a1;
      actual = { lifeTravelUs: a.temporal.life[0] / a.temporal.life[1], value: value(r) };
    }
    if (c.kind === "signChange") {
      r.advanceTo(c.oldLifeUs);
      send(r, c.id.startsWith("P36") ? "direction" : "speed", c.oldLifeUs);
      const anchor = r.snapshot().state.content.animations.a1.temporal.sample;
      r.advanceTo(c.oldLifeUs + c.advanceUs);
      const a = r.evaluate().animations.a1;
      actual = {
        sampleAnchorUs: anchor[0] / anchor[1],
        lifeTravelUs: a.temporal.life[0] / a.temporal.life[1],
        value: value(r),
      };
    }
    if (c.kind === "speedChange") {
      r.advanceTo(c.lifeAnchorUs);
      send(r, "speed", c.lifeAnchorUs);
      r.advanceTo(c.lifeAnchorUs + c.advanceUs);
      const a = r.evaluate().animations.a1;
      actual = {
        sampleUs: a.temporal.sample[0] / a.temporal.sample[1],
        lifeTravelUs: a.temporal.life[0] / a.temporal.life[1],
        value: value(r),
        dueInUs:
          r.snapshot().state.content.timers.find((t) => t.animationUid === "a1").dueUs -
          r.evaluate().contentUs,
      };
    }
    check(c, actual);
  });
test("Phase2 fixture numerical evidence is emitted from executed assertions", () => {
  assert.ok(Object.keys(checked).length >= 60);
  writeFileSync(
    new URL("../docs/validation/phase-2-numeric-fixture-results.json", import.meta.url),
    JSON.stringify(checked, null, 2) + "\n",
  );
});
