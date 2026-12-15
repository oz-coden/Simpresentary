import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { frameAt } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { paste, remove } from "../packages/browser/editor/objects.mjs";

function deck() {
  const d = JSON.parse(readFileSync("examples/network/project.simpresentary.json", "utf8"));
  d.scenes = [
    {
      id: "graph",
      objects: [
        { id: "link", kind: "line", connection: { from: "a", to: "b", route: "straight" } },
        { id: "a", kind: "rect", width: 100, height: 40 },
        { id: "b", kind: "ellipse", x: 200, width: 100, height: 40 },
      ],
      steps: [{ animations: [{ target: "b", start: "click", durationMs: 1000, to: { x: 400 } }] }],
    },
  ];
  d.layers = [];
  return d;
}
function line(d, t = 0) {
  return frameAt(compileProject(d).definition, { scene: 0, step: 1 }, t).nodes.find(
    (n) => n.object.id === "link",
  )?.object.points;
}
test("connections follow live transforms, route selection and endpoint visibility", () => {
  const d = deck(),
    [edge, a, b] = d.scenes[0].objects;
  assert.deepEqual(line(d, 500000), [
    { x: 100, y: 20 },
    { x: 300, y: 20 },
  ]);
  edge.connection.route = "elbow";
  assert.equal(line(d).length, 4);
  edge.connection.route = "curve";
  assert.equal(line(d)[16].y, 80);
  a.rotation = 90;
  edge.connection.fromPort = "right";
  assert.ok(Math.abs(line(d)[0].x + 20) < 1e-8);
  assert.equal(line(d)[0].y, 100);
  b.opacity = 0;
  assert.equal(line(d), undefined);
});
test("references cannot point to a line, a missing object, another space or a template", () => {
  for (const change of [
    { id: "gone" },
    { space: "screen" },
    { template: true },
    {
      kind: "line",
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    },
  ]) {
    const d = deck();
    Object.assign(d.scenes[0].objects[1], change);
    assert.throws(() => compileProject(d), /endpoint|connector|clone/i);
  }
});
test("copying a connected diagram remaps both ends and deleting one end prunes only its link", () => {
  const d = deck(),
    s = d.scenes[0];
  const ids = paste(s.objects, s.objects);
  assert.equal(s.objects[3].connection.from, ids[1]);
  assert.equal(s.objects[3].connection.to, ids[2]);
  remove(s, [ids[1]]);
  assert.equal(s.objects.length, 4);
  assert.ok(line(d));
});
test("groups use their visible bounds and camera movement applies exactly once", () => {
  const d = deck(),
    s = d.scenes[0];
  s.objects[1].parent = "g";
  s.objects.push({ kind: "group", id: "g", x: 20 });
  s.objects[0].connection.from = "g";
  s.camera = { scale: 2, x: 120, y: 20 };
  assert.equal(line(d)[0].x, 120);
  assert.equal(line(d)[1].x, 200);
  s.objects[1].opacity = 0;
  assert.equal(line(d), undefined);
});
