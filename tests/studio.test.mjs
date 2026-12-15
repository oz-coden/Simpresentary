import assert from "node:assert/strict";
import test from "node:test";
import { frameAt, initial } from "@simpresentary/core";
import {
  arrange,
  group,
  paste,
  remove,
  subtree,
  ungroup,
} from "../packages/browser/editor/objects.mjs";

test("grouping and releasing a transformed group preserves screen geometry", () => {
  const scene = {
    steps: [],
    objects: [
      { kind: "text", text: "A", id: "a", x: 2, y: 4 },
      { kind: "rect", width: 120, height: 80, id: "b", x: 8, rotation: 21 },
    ],
  };
  const d = { viewport: { width: 800, height: 450 }, styles: [], layers: [], scenes: [scene] };
  const [id] = group(scene, [...scene.objects]);
  const parent = scene.objects.find((o) => o.id === id);
  Object.assign(parent, { x: 80, y: 13, rotation: 37, scale: 2, opacity: 0.6 });
  const before = frameAt(d, initial(), 0);
  ungroup(scene, parent);
  const after = frameAt(d, initial(), 0);
  assert.equal(after.nodes.length, 2);
  for (const [i, n] of after.nodes.entries()) {
    assert.equal(n.opacity, 0.6);
    assert.ok(n.screen.every((v, j) => Math.abs(v - before.nodes[i].screen[j]) < 1e-8));
  }
});
test("nested duplicates stay independent and deletion removes only related tracks", () => {
  const scene = {
    objects: [
      { id: "a", kind: "group" },
      { id: "b", kind: "group", parent: "a" },
      { id: "c", kind: "text", parent: "b", text: "x" },
    ],
    steps: [
      {
        animations: [
          { target: "c", start: "click" },
          { target: "camera", start: "with" },
        ],
      },
    ],
  };
  const [root] = paste(scene.objects, subtree(scene.objects, ["a"]));
  assert.notEqual(root, "a");
  remove(scene, ["a"]);
  assert.equal(subtree(scene.objects, [root]).length, 3);
  assert.deepEqual(scene.steps[0].animations, [{ target: "camera", start: "click" }]);
});
test("distribution respects camera zoom and screen-fixed items", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const boxes = new Map(
    items.map(({ id }, i) => [id, { x: [0, 20, 100][i], w: 10, unit: i === 1 ? 2 : 1 }]),
  );
  arrange(items, boxes, "spaceX");
  assert.equal(items[1].x, 15);
  items[1].space = "screen";
  assert.throws(() => group({ objects: items }, items), /座標系/);
});
test("pasting a clone template without its track creates a visible ordinary copy", () => {
  const source = { id: "packet", kind: "rect", width: 20, height: 10, template: true };
  const objects = [source];
  const [id] = paste(objects, [source]);
  assert.equal(source.template, true);
  assert.equal(objects.find((o) => o.id === id).template, undefined);
  const frame = frameAt(
    {
      viewport: { width: 100, height: 100 },
      styles: [],
      layers: [],
      scenes: [{ objects, steps: [] }],
    },
    initial(),
    0,
  );
  assert.deepEqual(
    frame.nodes.map((n) => n.object.id),
    [id],
  );
});
