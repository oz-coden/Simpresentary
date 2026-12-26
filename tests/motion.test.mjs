import assert from "node:assert/strict";
import test from "node:test";
import { schedule, trackValues } from "@simpresentary/core";
import {
  addMotion,
  applyView,
  insertionPoint,
  modesFor,
  removeMotion,
  saveView,
  setMotionValue,
} from "../packages/browser/editor/motion-edits.mjs";

const viewport = { width: 200, height: 100 };
const plan = (keyframes, views = []) =>
  schedule(
    {
      objects: [],
      views,
      steps: [
        {
          animations: [
            { target: "camera", start: "click", durationMs: 1000, to: { x: 300 }, keyframes },
          ],
        },
        { animations: [{ target: "camera", start: "click", durationMs: 500, to: { x: 50 } }] },
      ],
    },
    viewport,
  );
test("keys interpolate by segment and the endpoint feeds the next step", () => {
  const [a, b] = plan([
    { atMs: 250, to: { x: 0 } },
    { atMs: 750, to: { x: 200 } },
  ]);
  assert.deepEqual(
    [0, 125, 250, 500, 750, 875, 1000].map((t) => trackValues(a.tracks[0], t * 1000).x),
    [100, 50, 0, 100, 200, 250, 300],
  );
  assert.equal(b.tracks[0].from.x, 300);
});
test("keys need interior times and matching properties, views need unique names", () => {
  const k = { atMs: 100, to: { x: 1 } };
  for (const keys of [
    [k, k],
    [k, { ...k, atMs: 50 }],
    [{ ...k, atMs: 1000 }],
    [{ ...k, to: { scale: 1 } }],
  ])
    assert.throws(() => plan(keys));
  const v = { name: "A", x: 1, y: 2, scale: 1 };
  assert.throws(() => plan([], [v, v]));
});

test("Motion commands keep template membership across steps and honor connected targets", () => {
  const scene = {
    id: "s",
    objects: [{ id: "dot", kind: "ellipse", width: 10, height: 10 }],
    steps: [{ animations: [] }, { animations: [] }],
  };
  assert.deepEqual(insertionPoint([]), { start: "click", ms: 0 });
  assert.deepEqual(insertionPoint([{ end: Infinity, start: 10_000 }]), { start: "with", ms: 10 });
  assert.deepEqual(insertionPoint([{ end: 250_000 }]), { start: "after", ms: 250 });
  for (const step of scene.steps)
    addMotion(scene, step.animations, "dot", "clone", "click", viewport);
  assert.deepEqual(modesFor(scene, "dot"), ["clone"]);
  const [a, b] = scene.steps.map((step) => step.animations);
  removeMotion(scene, a, a[0]);
  assert.equal(scene.objects[0].template, true);
  removeMotion(scene, b, b[0]);
  assert.equal(scene.objects[0].template, undefined);
  scene.objects.push({ id: "line", connection: { from: "dot", to: "other" } });
  assert.ok(!modesFor(scene, "dot").includes("clone"));
  assert.deepEqual(modesFor(scene, "line"), ["fade"]);
  assert.throws(() => addMotion(scene, a, "dot", "clone", "click", viewport));
  assert.equal(a.length, 0);
});

test("Camera key updates reuse an existing key and view changes preserve its position", () => {
  const track = plan([])[0].tracks[0];
  const animation = structuredClone(track.animation);
  setMotionValue(animation, track, "x", 195, 500);
  setMotionValue(animation, track, "x", 220, 500);
  assert.deepEqual(animation.keyframes, [{ atMs: 500, to: { x: 220 } }]);
  const scene = {};
  saveView(scene, track, "end");
  assert.equal(scene.views[0].x, 300);
  applyView(animation, track.from, { x: 10, y: 12, scale: 3 });
  assert.deepEqual(animation.keyframes[0].to, { x: 220, y: 50, scale: 1 });
});
