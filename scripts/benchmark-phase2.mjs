import { readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import { performance } from "node:perf_hooks";
import * as C from "../packages/core/dist/index.js";
import { compileProject } from "../packages/project/dist/index.js";
import {
  launchBrowser,
  loadDirectory,
  previewServer,
  renderCapture,
} from "../packages/tools/dist/index.js";

const output =
  process.argv[2] ?? new URL("../docs/validation/performance/phase-2-raw.json", import.meta.url);
const report = {
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu: os.cpus()[0]?.model,
    availableCpu: os.availableParallelism(),
    memoryBytes: os.totalmem(),
  },
  method: {
    warmup: 10,
    repeats: 60,
    clock: "performance.now wall time",
    limits: [
      "shared Linux host, headless Chromium; no physical phone or desktop GPU measurement",
      "graph includes numeric/composition; Canvas includes text layout; overlapping stages must not be summed",
      "heap sampled, resource counts measure retained references; no claim of C++/GPU heap leak proof",
    ],
  },
  cases: [],
};
const save = async () => writeFile(output, JSON.stringify(report, null, 2) + "\n");
const record = (name, samples, extra = {}) => {
  const sorted = [...samples].sort((a, b) => a - b),
    row = {
      name,
      samplesMs: samples,
      meanMs: samples.reduce((a, b) => a + b, 0) / samples.length,
      p50Ms: sorted[Math.floor(sorted.length * 0.5)],
      p95Ms: sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)],
      ...extra,
    };
  report.cases.push(row);
  console.log(name, row.p50Ms.toFixed(3), row.p95Ms.toFixed(3));
};
const measure = (fn, n = 60, warm = 10) => {
  for (let i = 0; i < warm; i++) fn();
  const samples = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    fn();
    samples.push(performance.now() - t);
  }
  return samples;
};
const raw = JSON.parse(
  await readFile(new URL("../examples/phase2/project.simpresentary.json", import.meta.url), "utf8"),
);
// Retain text/PNG/SVG/camera/HUD and add a deterministic heavy diagram through normal project data.
raw.objects.push({
  id: "long-text",
  kind: "text",
  space: "screen",
  order: 101,
  base: {
    x: 40,
    y: 160,
    width: 600,
    height: 180,
    text: "構造から、伝わる一枚へ。状態・時間・視点をひとつのモデルで。".repeat(10),
    fontSize: 18,
    lineHeight: 1.5,
    color: "#173c30",
  },
  paint: { fontId: "jp", spans: [{ start: 0, end: 8, color: "#e26a36", weight: 700 }] },
});
const count = 300 - raw.objects.length;
for (let i = 0; i < count; i++)
  raw.objects.push({
    id: "stress" + i,
    kind: i % 3 ? "shape" : "path",
    order: 10,
    base: {
      x: 20 + (i % 20) * 60,
      y: 190 + Math.floor(i / 20) * 24,
      width: 35,
      height: 18,
      color: i % 2 ? "#29614d" : "#e26a36",
      opacity: 0.65,
      strokeWidth: i % 3 ? 0 : 1,
    },
    ...(i % 3
      ? { paint: { shape: i % 2 ? "ellipse" : "rect" } }
      : {
          paint: {
            points: [
              { x: 0, y: 0 },
              { x: 18, y: 15 },
              { x: 35, y: 0 },
            ],
          },
        }),
  });
raw.animations = Array.from({ length: 50 }, (_, i) => ({
  id: "stress-animation" + i,
  targetId: "stress" + i,
  scope: "Session",
  durationUs: 1000000,
  tracks: [
    {
      property: "rotationDeg",
      composition: "Replace",
      keys: [
        { offsetUs: 0, value: 0 },
        { offsetUs: 1000000, value: 360 },
      ],
    },
  ],
}));
raw.entryStateId = "a";
raw.states = [
  { id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] },
  { id: "b", transitions: [{ id: "ba", event: "next", target: "a" }] },
];
raw.states[0].entry = raw.animations.map((a) => ({ op: "start", id: a.id }));
raw.states[0].on = [{ event: "retarget", actions: [{ op: "retarget", id: "stress-animation0" }] }];
const p = compileProject(raw),
  r = C.createRuntime(p, { seed: 7 });
let t = 0;
record(
  "Core advance 300 objects / 50 tracks",
  measure(() => {
    t += 16667;
    r.advanceTo(t);
  }),
);
const view = r.evaluate();
record(
  "numeric evaluation and composition",
  measure(() => C.resolveProperties(p.definition, view.objects, view.animations)),
);
record(
  "graph and camera including numerical evaluation",
  measure(() => C.resolveFrame(p, view)),
);
const contributions = Array.from({ length: 50 }, (_, i) => ({
  mode: i % 2 ? "Add" : "Multiply",
  value: i % 2 ? 0.01 : 1.0001,
  priority: i % 3,
  startOrdinal: i,
  uid: "a" + i,
  trackIndex: 0,
}));
record(
  "fixed composition 50 ordered contributions",
  measure(() => C.compose("x", 10, contributions)),
);
record(
  "continuous Retarget",
  measure(
    () =>
      r.dispatch({
        type: "retarget",
        payload: {},
        timeUs: t,
        rootSeq: r.snapshot().state.rootSeq + 1,
      }),
    30,
    3,
  ),
);
record(
  "Snapshot and Exact Restore",
  measure(() => C.restore(p, r.snapshot()), 10, 2),
);
const initial = r.stateHash();
record(
  "24-hour logical infinite-loop jump",
  [
    ...measure(
      () => {
        t += 86400000000;
        r.advanceTo(t);
      },
      1,
      0,
    ),
  ],
  { logicalHours: 24, observationCount: 1 },
);
const tiny = compileProject({
    schemaVersion: 1,
    projectId: "long-log",
    entryStateId: "a",
    states: [{ id: "a" }],
  }),
  long = C.createRuntime(tiny, { seed: 7 });
const start = performance.now();
for (let i = 0; i < 500001; i++) long.advanceTo(i);
const log = long.exportLog();
record("500001 advancing-time Log + export", [performance.now() - start], {
  bytes: Buffer.byteLength(JSON.stringify(log)),
  end: log.end,
});
const normal = await loadDirectory(new URL("../examples/phase2", import.meta.url).pathname),
  bundle = { project: p, packets: normal.packets },
  server = await previewServer(bundle),
  browser = await launchBrowser();
try {
  report.environment.browser = browser.version();
  report.environment.browserPackage = "playwright@1.57.0 chromium";
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(server.url + "/?capture=1");
  await page.waitForFunction(() => window.simpresentary);
  const prep = performance.now();
  await page.evaluate((b) => window.simpresentary.prepare(b.project, b.packets), bundle);
  record("asset/font prepare including page transport", [performance.now() - prep], {
    assets: p.definition.assets.length,
  });
  await page.evaluate(() =>
    window.simpresentary.capture({
      timeUs: 750000,
      seed: 7,
      options: { width: 1280, height: 720, dpr: 1 },
    }),
  );
  await page.evaluate(() => window.simpresentary.profileFrame(10));
  const rows = await page.evaluate(() => window.simpresentary.profileFrame(60));
  for (const k of Object.keys(rows[0]))
    record(
      "Browser " + k,
      rows.map((r) => r[k]),
      { objects: 300, tracks: 50, viewport: { width: 1280, height: 720 }, dpr: 1 },
    );
  const live = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const startUs = window.simpresentary.inspect().frame.sessionUs,
          rows = [];
        let start, last;
        function tick(stamp) {
          if (start === undefined) start = stamp;
          const begin = performance.now(),
            state = window.simpresentary.advanceTo(startUs + Math.floor((stamp - start) * 1000));
          rows.push({
            workMs: performance.now() - begin,
            intervalMs: last === undefined ? 0 : stamp - last,
            backlog: state.backlog,
          });
          last = stamp;
          if (rows.length < 70) requestAnimationFrame(tick);
          else
            resolve({
              rows: rows.slice(10),
              durationMs: stamp - start,
              logicalUs: window.simpresentary.inspect().frame.sessionUs,
            });
        }
        requestAnimationFrame(tick);
      }),
  );
  record(
    "Browser real rAF advance + resolve + Canvas",
    live.rows.map((r) => r.workMs),
    {
      warmup: 10,
      repeats: 60,
      backlogFrames: live.rows.filter((r) => r.backlog).length,
      durationMs: live.durationMs,
    },
  );
  record(
    "Browser real rAF frame interval",
    live.rows.map((r) => r.intervalMs),
    { warmup: 10, repeats: 60, logicalUs: live.logicalUs },
  );
  const navigation = await page.evaluate(() => {
    const values = [];
    for (let i = 0; i < 53; i++) {
      const t = performance.now();
      window.simpresentary.command("next");
      window.simpresentary.command("back");
      if (i >= 3) values.push(performance.now() - t);
    }
    return values;
  });
  record("Browser consecutive Next/Back pairs", navigation, {
    warmup: 3,
    repeats: 50,
    visualMode: "Instant",
  });
  const memory = await page.evaluate(() => ({
    resources: window.simpresentary.inspect().resources,
    heap: performance.memory?.usedJSHeapSize,
  }));
  report.browserMemoryBeforeDispose = memory;
  await page.evaluate(() => window.simpresentary.dispose());
  report.browserAfterDispose = await page.evaluate(() => window.simpresentary.inspect().resources);
  const samples = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    await renderCapture(normal, {
      timeUs: 750000,
      seed: 1,
      options: { width: 1280, height: 720, dpr: 1 },
    });
    samples.push(performance.now() - start);
  }
  record("cold headless launch + readiness + PNG capture", samples, { repeats: 3, warmup: 0 });
} finally {
  await browser.close();
  await server.close();
}
report.processMemory = process.memoryUsage();
report.hashBeforeLongJump = initial;
report.hashAfterLongJump = r.stateHash();
await save();
