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

test("Studio home uses ./projects and respects an explicit working directory", {
  timeout: 30000,
}, async (t) => {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { mkdtemp, mkdir, rm, stat } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join, resolve } = await import("node:path");
  const { createInterface } = await import("node:readline");
  const root = await mkdtemp(join(tmpdir(), "studio-path-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = join(root, "資料 作成");
  await mkdir(cwd);
  await mkdir(join(cwd, "custom"));
  for (const custom of [true, false]) {
    const child = spawn(
      process.execPath,
      [
        resolve("packages/tools/editor/cli.mjs"),
        "--home",
        "--offline",
        "--no-browser",
        ...(custom ? ["--dir", "custom"] : []),
      ],
      { cwd, env: { ...process.env, HOME: root, LOCALAPPDATA: root, USERPROFILE: root } },
    );
    const closed = once(child, "close");
    try {
      const lines = createInterface({ input: child.stdout });
      const [line] = await Promise.race([once(lines, "line"), closed.then(() => [null])]);
      assert.equal(line, "作業フォルダー " + join(cwd, custom ? "custom" : "projects"));
      if (custom) await assert.rejects(stat(join(cwd, "projects")), { code: "ENOENT" });
      else assert.ok((await stat(join(cwd, "projects"))).isDirectory());
      await assert.rejects(stat(join(root, "Simpresentary")), { code: "ENOENT" });
    } finally {
      child.kill();
      await closed;
    }
  }
});
