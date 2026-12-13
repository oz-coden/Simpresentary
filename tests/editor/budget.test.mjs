import assert from "node:assert/strict";
import { test } from "node:test";
import { rect } from "@simpresentary/tools";
import { workspace } from "../../packages/tools/editor/workspace.mjs";
import { gui } from "./gui.mjs";

const stats = (values) => {
  const v = values.toSorted((a, b) => a - b);
  return {
    samples: v.length,
    p50: v[Math.floor(v.length * 0.5)],
    p95: v[Math.floor(v.length * 0.95)],
    max: v.at(-1),
  };
};
test("E08/E12 · 200 objects, 90 edits, retained 80, stale base, branch after undo", async () => {
  const w = await workspace({ dir: process.cwd() });
  let state = await w.command({ op: "read" });
  const patch = (operations) =>
    w.command({
      op: "patch",
      version: state.version,
      patch: { baseHash: state.project.hash, operations },
    });
  state = await patch(
    Array.from({ length: 198 }, (_, i) => {
      const value = rect("r" + i, i, 10, 10, 10, "#ffffff");
      return { collection: "objects", id: value.id, op: "add", value };
    }),
  );
  const samples = [];
  const edit = (x) =>
    patch([
      { collection: "objects", id: "r0", op: "set", value: rect("r0", x, 10, 10, 10, "#ffffff") },
    ]);
  for (let x = 1; x <= 90; x++) {
    const start = performance.now();
    state = await edit(x);
    samples.push(performance.now() - start);
    assert.equal(state.packets, undefined);
  }
  assert.equal(state.undo, 80);
  await assert.rejects(
    w.command({ op: "patch", version: state.version, patch: { baseHash: "old", operations: [] } }),
    /baseHash/,
  );
  state = await w.command({ op: "undo", version: state.version });
  assert.equal(state.redo, 1);
  state = await edit(100);
  assert.equal(state.redo, 0);
  console.log(
    JSON.stringify({
      commandMs: stats(samples),
      undo: state.undo,
      projectBytes: Buffer.byteLength(JSON.stringify(state.project)),
      process: process.memoryUsage(),
    }),
  );
});
test("E12 · browser edit latency including IPC, canvas and panels", async (t) => {
  const { p } = await gui(t, { dir: "examples/phase5", name: "project.json" });
  await p.click('[data-object="intro-title"]');
  const times = await p.evaluate(async () => {
    const times = [];
    for (let i = 0; i < 24; i++) {
      const input = document.querySelector('[name="x"]');
      const begin = performance.now();
      input.value = String(i + 73);
      input.dispatchEvent(new Event("change"));
      await new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (document.body.dataset.busy === "false") {
            observer.disconnect();
            resolve();
          }
        });
        observer.observe(document.body, { attributes: true });
      });
      if (!document.querySelector("#error").hidden) throw Error("edit.failed");
      times.push(performance.now() - begin);
    }
    return times;
  });
  console.log(
    JSON.stringify({
      browserMs: stats(times),
      heap: await p.evaluate(() => performance.memory?.usedJSHeapSize),
      dpr: 2,
    }),
  );
});
