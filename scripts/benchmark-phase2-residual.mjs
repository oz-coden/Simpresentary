import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const roots = [resolve(process.argv[2]), resolve(process.argv[3])],
  output = resolve(process.argv[4]);
const report = {
  environment: {
    node: process.version,
    platform: process.platform,
    cpu: os.cpus()[0].model,
    cpus: os.availableParallelism(),
  },
  method: {
    order: "ABBA",
    warmup: 20,
    samplesPerBlock: 60,
    repeatsPerSample: 20,
    sharedHeadless: true,
  },
  cases: [],
  preparation: [],
};
const data = [[], []];
const path =
  "M-1000 -1000 M0 0" + Array.from({ length: 100 }, (_, i) => `L${i} ${i % 11}`).join("");
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><defs><clipPath id="c"><rect width="40" height="40"/></clipPath><linearGradient id="g"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs>' +
  '<rect width="40" height="40" fill="url(#g)" clip-path="url(#c)"/>'.repeat(100) +
  "</svg>";
for (const index of [0, 1, 1, 0]) {
  const C = await import(pathToFileURL(roots[index] + "/packages/core/dist/index.js")),
    B = await import(pathToFileURL(roots[index] + "/packages/browser/dist/index.js")),
    P = await import(pathToFileURL(roots[index] + "/packages/project/dist/index.js"));
  const p = P.compileProject({
      schemaVersion: 1,
      projectId: "bounds-benchmark",
      entryStateId: "a",
      states: [{ id: "a" }],
      objects: [{ id: "p", kind: "path", paint: { path }, base: { strokeWidth: 1 } }],
    }),
    f = C.resolveFrame(p, C.createRuntime(p, { seed: 17 }).evaluate());
  for (const [name, fn] of [
    ["pathBounds 100 segments", () => C.pathBounds(path)],
    ["hitTest 100 segments", () => C.hitTest(f, { x: 50, y: 5 })],
    ["SVG 100 shared paint/clip references", () => B.validateSvg(svg)],
  ]) {
    for (let i = 0; i < 20; i++) fn();
    const samples = [];
    for (let i = 0; i < 60; i++) {
      const t = performance.now();
      for (let j = 0; j < 20; j++) fn();
      samples.push((performance.now() - t) / 20);
    }
    data[index].push({ name, samplesMs: samples });
  }
}
for (const index of [0, 1])
  for (const name of new Set(data[index].map((r) => r.name))) {
    const samplesMs = data[index].filter((r) => r.name === name).flatMap((r) => r.samplesMs),
      s = [...samplesMs].sort((a, b) => a - b);
    report.cases.push({
      implementation: index ? "after" : "before",
      name,
      samplesMs,
      p50Ms: s[60],
      p95Ms: s[113],
    });
  }
for (const index of [0, 1]) {
  const T = await import(pathToFileURL(roots[index] + "/packages/tools/dist/index.js")),
    P = await import(pathToFileURL(roots[index] + "/packages/project/dist/index.js"));
  const bytes = Buffer.from(svg),
    sha256 = createHash("sha256").update(bytes).digest("hex"),
    bundle = {
      project: P.compileProject({
        schemaVersion: 1,
        projectId: "svg-prepare",
        entryStateId: "a",
        logicalViewport: { width: 40, height: 40 },
        states: [{ id: "a" }],
        objects: [{ id: "s", kind: "svg", assetId: "s", base: { width: 40, height: 40 } }],
        assets: [
          {
            id: "s",
            path: `assets/${sha256}.svg`,
            mime: "image/svg+xml",
            bytes: bytes.length,
            sha256,
          },
        ],
      }),
      packets: [{ id: "s", mime: "image/svg+xml", sha256, base64: bytes.toString("base64") }],
    },
    server = await T.previewServer(bundle),
    browser = await T.launchBrowser();
  try {
    const page = await browser.newPage();
    await page.goto(server.url + "/?capture=1");
    await page.waitForFunction(() => window.simpresentary);
    const rows = [];
    for (let i = 0; i < 25; i++) {
      const t = performance.now();
      await page.evaluate((b) => window.simpresentary.prepare(b.project, b.packets), bundle);
      const ms = performance.now() - t;
      await page.evaluate(() => window.simpresentary.dispose());
      const counts = await page.evaluate(() => window.simpresentary.inspect().resources);
      assert.equal(counts.images, 0);
      assert.equal(counts.fonts, 0);
      if (i >= 5) rows.push({ ms, counts });
    }
    const s = rows.map((r) => r.ms).sort((a, b) => a - b);
    report.preparation.push({
      implementation: index ? "after" : "before",
      warmup: 5,
      rows,
      p50Ms: s[10],
      p95Ms: s[18],
      browser: browser.version(),
    });
  } finally {
    await browser.close();
    await server.close();
  }
}
// Resolve the noisy hit-test tail separately, with longer warmup and batching.
const focused = [[], []];
for (const index of [0, 1, 1, 0]) {
  const C = await import(pathToFileURL(roots[index] + "/packages/core/dist/index.js")),
    P = await import(pathToFileURL(roots[index] + "/packages/project/dist/index.js"));
  const p = P.compileProject({
      schemaVersion: 1,
      projectId: "focused-hit",
      entryStateId: "a",
      states: [{ id: "a" }],
      objects: [{ id: "p", kind: "path", paint: { path }, base: { strokeWidth: 1 } }],
    }),
    frame = C.resolveFrame(p, C.createRuntime(p, { seed: 17 }).evaluate());
  for (let i = 0; i < 200; i++) C.hitTest(frame, { x: 50, y: 5 });
  for (let i = 0; i < 120; i++) {
    const t = performance.now();
    for (let j = 0; j < 100; j++) C.hitTest(frame, { x: 50, y: 5 });
    focused[index].push((performance.now() - t) / 100);
  }
}
report.focusedHit = focused.map((samplesMs, index) => {
  const s = [...samplesMs].sort((a, b) => a - b);
  return {
    implementation: index ? "after" : "before",
    warmupPerBlock: 200,
    repeatsPerSample: 100,
    samplesMs,
    p50Ms: s[120],
    p95Ms: s[227],
  };
});
report.limitations = [
  "Short shared-headless measurements; no physical phone/PC, long-term GPU/C++ heap, or statistical performance guarantee",
  "New SVG dependency analysis is linear in the bounded parsed graph and memoizes shared targets; no actual expansion",
  "Before may accept semantically invalid references; timing comparison uses the same valid SVG",
];
await mkdir(resolve(output, ".."), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      cases: report.cases.map(({ samplesMs, ...r }) => r),
      preparation: report.preparation.map(({ rows, ...r }) => r),
    },
    null,
    2,
  ),
);
