import assert from "node:assert/strict";
import test from "node:test";
import { schedule, trackValues } from "@simpresentary/core";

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
