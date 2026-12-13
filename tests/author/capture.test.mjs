import assert from "node:assert/strict";
import { test } from "node:test";
import { createRuntime } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { bytesHash, loadDirectory, openRenderer, renderCapture } from "@simpresentary/tools";

const options = { width: 160, height: 100, dpr: 1 };
const base = { options, timeUs: 0, seed: 1 };
const project = (objects) =>
  compileProject({
    schemaVersion: 1,
    projectId: "warning",
    states: [{ id: "a" }],
    entryStateId: "a",
    logicalViewport: { width: 160, height: 100 },
    objects,
  });
const line = (id, x, d) => ({
  id,
  kind: "path",
  paint: { path: d, fill: "#ff0000" },
  base: { x, width: 10, height: 10 },
});
for (const [name, x, d, sha] of [
  [
    "visible",
    -20,
    "M80 30h40v30h-40Z",
    "71eb0dd9dea1cd2261e01f94ca94f2c8cd87b95c5ef82233387afc51d18f56f2",
  ],
  [
    "outside",
    0,
    "M200 30h40v30h-40Z",
    "7b36322a8edcf366a4adbc4a08e478b6d2630ac38fbca59d652ce42c2164c630",
  ],
])
  test("D12 T-L01 exact audit case " + name, async () => {
    const { png, metadata } = await renderCapture(
      { project: project([line("p", x, d)]), packets: [] },
      base,
    );
    assert.equal(
      metadata.diagnostics.some((d) => d.code === "render.offscreen"),
      name === "outside",
    );
    if (process.platform === "linux" && !process.env.SIMPRESENTARY_CHROMIUM)
      assert.equal(bytesHash(png), sha);
  });
test("D12 real canvas bounds: camera, screen, clip, parent, fill, empty, zero, stroke, hidden", async () => {
  const box = (id, x) => line(id, x, "M0 0h10v10h-10Z");
  const objects = [
    { kind: "camera", id: "eye", base: { centerX: 180, centerY: 50 } },
    { kind: "group", id: "parent", base: { x: 110, width: 20, height: 20 }, paint: { clip: true } },
    { ...box("child", 0), parentId: "parent" },
    { ...box("clipped", 40), parentId: "parent" },
    { ...box("hud", 10), space: "screen" },
    box("world", 10),
    line("empty", 500, "M0 0"),
    line("zero", 500, "M0 0l0 0"),
    { ...box("edge", 0), base: { x: 262, strokeWidth: 6 } },
    { ...box("hidden", 0), base: { x: 500, visible: false } },
    { ...box("transparent", 0), base: { x: 500, opacity: 0 } },
  ];
  const bundle = { project: project(objects), packets: [] };
  const read = async (v) =>
    (await renderCapture(bundle, { ...base, options: v })).metadata.diagnostics;
  const ds = await read(options);
  assert.deepEqual(
    ds
      .filter((d) => d.code === "render.offscreen")
      .map((d) => d.objectId)
      .sort(),
    ["world", "zero"],
  );
  assert.ok(ds.some((d) => d.code === "render.clipped" && d.objectId === "clipped"));
  assert.ok(
    (await read({ ...options, width: 60, fit: "fill" })).some(
      (d) => d.code === "render.offscreen" && d.objectId === "hud",
    ),
  );
});
test("D12 canary small, overflow, safe margin, overlap and opacity", async () => {
  const ds = (
    await renderCapture(await loadDirectory("examples/phase4", "canary.json"), {
      ...base,
      review: true,
    })
  ).metadata.diagnostics;
  for (const code of [
    "review.small",
    "text.overflow",
    "review.margin",
    "review.overlap",
    "review.faint",
  ])
    assert.ok(
      ds.some((d) => d.code === code),
      code,
    );
});
const step = (type, timeUs, rootSeq, visual) => ({
  event: { type, timeUs, rootSeq, payload: {} },
  ...(visual ? { visual } : {}),
});
const path = [step("next", 0, 1), step("back", 800000, 2, { mode: "Reverse" })];
test("D09 deterministic Back, Reverse, logical, Custom, epoch and revisits", async (t) => {
  const b = await loadDirectory("examples/phase2", "reverse.json");
  const r = await openRenderer(b, options);
  t.after(() => r.close());
  const at = { ...base, timeUs: 1100000, operations: path };
  const a = await r.capture(at),
    l = await r.capture({ ...at, logicalOnly: true }),
    c = await r.capture(at);
  assert.equal(a.metadata.viewEffect.mode, "Reverse");
  assert.equal(a.metadata.epoch, 1);
  assert.equal(a.metadata.contentUs, 1100000 - 800000);
  assert.equal(a.metadata.logicalHash, l.metadata.logicalHash);
  assert.notDeepEqual(a.png, l.png);
  assert.deepEqual(a.png, c.png);
  assert.equal(c.metadata.logicalHash, a.metadata.logicalHash);
  const custom = await r.capture({
    ...at,
    operations: [path[0], step("back", 800000, 2, { mode: "Custom", templateId: "return" })],
  });
  assert.equal(custom.metadata.viewEffect.mode, "Custom");
  const visit = await r.capture({
    ...at,
    operations: [...path, step("next", 900000, 3)],
    expect: { stateId: "b", visitUid: "v3", epoch: 1 },
  });
  assert.equal(visit.metadata.visitUid, "v3");
  await assert.rejects(r.capture({ ...at, expect: { visitUid: "v2" } }), {
    code: "capture.mismatch",
  });
});
test("D09 complete log, same-time root position, Snapshot, truncation and seed", async (t) => {
  const bundle = await loadDirectory("examples/phase2", "reverse.json");
  const r = await openRenderer(bundle, options);
  t.after(() => r.close());
  const runtime = createRuntime(bundle.project, { seed: 77 });
  runtime.dispatch(step("next", 0, 1).event);
  const snapshot = runtime.snapshot();
  runtime.dispatch(step("back", 0, 2).event);
  runtime.advanceTo(100);
  const log = runtime.exportLog(),
    logLines = [...runtime.exportLogLines()];
  const first = await r.capture({ ...base, snapshot });
  assert.equal(first.metadata.seed, 77);
  for (const src of [{ log }, { logLines }]) {
    const sample = await r.capture({ ...base, ...src, throughRoot: 1 });
    assert.equal(sample.metadata.logicalHash, first.metadata.logicalHash);
    assert.equal(
      (await r.capture({ ...base, ...src, timeUs: 100 })).metadata.logicalHash,
      runtime.stateHash(),
    );
    await assert.rejects(r.capture({ ...base, ...src, timeUs: 1, throughRoot: 1 }), {
      code: "capture.position",
    });
  }
  await assert.rejects(r.capture({ ...base, logLines: logLines.slice(0, -1), throughRoot: 1 }));
});
test("D10 visit budget includes automatic transitions and advance watermarks", async () => {
  const compiled = compileProject({
    schemaVersion: 1,
    projectId: "watermark",
    entryStateId: "wait",
    events: [{ id: "go", fields: {} }],
    states: [
      {
        id: "wait",
        entry: [
          {
            op: "schedule",
            id: "alarm",
            event: { type: "go", payload: {} },
            scope: "State",
            domain: "session",
            delayUs: 100,
          },
        ],
        transitions: [{ id: "fire", event: "go", target: "done" }],
      },
      { id: "done" },
    ],
  });
  const bundle = { project: compiled, packets: [] },
    input = { ...base, timeUs: 101, operations: [{ advanceUs: 100 }] };
  await assert.rejects(renderCapture(bundle, { ...input, maxVisits: 1 }), {
    code: "capture.visits",
  });
  const result = await renderCapture(bundle, { ...input, maxVisits: 2 });
  assert.equal(result.metadata.observations[1].stateId, "done");
});
