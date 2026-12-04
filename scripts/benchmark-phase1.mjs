import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(process.env.TARGET_ROOT || fileURLToPath(new URL("..", import.meta.url)));
const output = resolve(process.env.BENCH_OUTPUT || "/tmp/simpresentary-benchmark.json");
const C = await import(pathToFileURL(`${root}/packages/core/dist/index.js`));
const { compileProject } = await import(pathToFileURL(`${root}/packages/project/dist/index.js`));
const report = {
  environment: {
    node: process.version,
    cpu: os.cpus()[0]?.model,
    cpus: os.availableParallelism(),
    memory: os.totalmem(),
    platform: process.platform,
    arch: process.arch,
  },
  method: {
    clock: "performance.now wall time",
    memory:
      "memoryUsage sampled before/after; maxRSS cumulative process peak; global.gc before measured groups",
    warmup:
      "20 small dispatches globally; 3 warmup operations for repeated root/advance cases; one unmeasured 20-timer drain",
    repeats:
      "7 for small operations, 3 independent timer/transition batches, 3 x 5 restores, 1 long-log trial",
    limits:
      "No p95 or fixed performance pass threshold; shared host; full canonical state hash maintained",
  },
  cases: [],
};
mkdirSync(dirname(output), { recursive: true });
const doc = (objects = 0) => ({
  schemaVersion: 1,
  projectId: "bench",
  entryStateId: "a",
  variables: [{ id: "n", type: "number", initial: 0 }],
  events: [{ id: "ping", fields: {} }],
  objects: Array.from({ length: objects }, (_, i) => ({
    id: `o${i}`,
    kind: "shape",
    base: { x: i, y: 0, opacity: 1 },
  })),
  states: [
    { id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] },
    { id: "b", transitions: [{ id: "ba", event: "next", target: "a" }] },
  ],
});
const runtime = (p) => C.createRuntime(p, { seed: 7 });
const send = (r, type, rootSeq, timeUs = 0) => r.dispatch({ type, rootSeq, timeUs, payload: {} });
const save = (name, size, samples, extra = {}) => {
  const sorted = [...samples].sort((a, b) => a - b),
    m = process.memoryUsage();
  const row = {
    name,
    size,
    samplesMs: samples,
    meanMs: samples.reduce((a, b) => a + b, 0) / samples.length,
    medianMs: sorted[Math.floor(sorted.length / 2)],
    heapUsed: m.heapUsed,
    rss: m.rss,
    maxRSSKiB: process.resourceUsage().maxRSS,
    ...extra,
  };
  report.cases.push(row);
  writeFileSync(output, JSON.stringify(report, null, 2));
  process.stdout.write(`${name} ${size}: ${row.meanMs.toFixed(3)}ms\n`);
};
const time = (fn) => {
  const t = performance.now();
  fn();
  return performance.now() - t;
};
const sizeOf = (r) => Buffer.byteLength(JSON.stringify(r.snapshot()));
{
  const r = runtime(compileProject(doc(10)));
  for (let i = 0; i < 20; i++) send(r, "ping", i + 1);
}
for (const n of [100, 1000, 10000]) {
  global.gc?.();
  const p = compileProject(doc(n)),
    t = performance.now(),
    r = runtime(p),
    initializeMs = performance.now() - t;
  for (let i = 0; i < 3; i++) send(r, "ping", i + 1);
  const samples = [];
  for (let i = 0; i < 7; i++) samples.push(time(() => send(r, "ping", i + 4)));
  save("object-root", n, samples, { initializeMs, snapshotBytes: sizeOf(r) });
}
const timedDoc = (n) => {
  const d = doc();
  d.states[0].entry = Array.from({ length: n }, (_, j) => ({
    op: "schedule",
    id: `t${j}`,
    delayUs: j + 10,
    domain: "session",
    scope: "Session",
    event: { type: "ping", payload: {} },
  }));
  return d;
};
runtime(compileProject(timedDoc(20))).advanceTo(30);
for (const n of [100, 500, 1000]) {
  const p = compileProject(timedDoc(n)),
    samples = [];
  for (let i = 0; i < 3; i++) {
    global.gc?.();
    const r = runtime(p);
    samples.push(time(() => r.advanceTo(n + 10)));
  }
  save("timer-drain", n, samples);
}
for (const h of [0, 20, 50]) {
  global.gc?.();
  const p = compileProject(doc(100)),
    r = runtime(p);
  for (let i = 0; i < h; i++) send(r, "next", i + 1);
  for (let i = 0; i < 3; i++) send(r, "ping", h + i + 1);
  const samples = [];
  for (let i = 0; i < 7; i++) samples.push(time(() => send(r, "ping", h + i + 4)));
  save("history-root", h, samples, { objects: 100, snapshotBytes: sizeOf(r) });
}
{
  const p = compileProject(doc(100)),
    samples = [];
  for (let k = 0; k < 3; k++) {
    global.gc?.();
    const r = runtime(p);
    samples.push(
      time(() => {
        for (let i = 0; i < 50; i++) send(r, "next", i + 1, i);
      }),
    );
  }
  save("50-transitions", 50, samples, { objects: 100 });
}
{
  const p = compileProject(doc(100)),
    samples = [];
  for (let k = 0; k < 3; k++) {
    global.gc?.();
    const r = runtime(p);
    samples.push(
      time(() => {
        for (let i = 0; i < 20; i++) {
          send(r, "next", 2 * i + 1, i);
          send(r, "back", 2 * i + 2, i);
        }
      }),
    );
  }
  save("20-next-back", 20, samples, { objects: 100 });
}
{
  const d = doc(1);
  d.animations = Array.from({ length: 100 }, (_, i) => ({
    id: `a${i}`,
    targetId: "o0",
    scope: "Session",
    durationUs: 1000,
    tracks: [
      {
        property: "x",
        keys: [
          { offsetUs: 0, value: 0 },
          { offsetUs: 1000, value: 1 },
        ],
      },
    ],
  }));
  d.states[0].entry = d.animations.map((a) => ({ op: "start", id: a.id }));
  const r = runtime(compileProject(d));
  for (let i = 0; i < 3; i++) r.advanceTo((i + 1) * 1000);
  const samples = [];
  for (let i = 0; i < 7; i++) samples.push(time(() => r.advanceTo((i + 4) * 1000)));
  save("100-infinite-advance", 100, samples, { snapshotBytes: sizeOf(r) });
  save("one-hour-logical-jump", 3600000000, [time(() => r.advanceTo(3600000000))], {
    instances: 100,
  });
}
{
  const p = compileProject(doc(100)),
    r = runtime(p);
  for (let i = 0; i < 20; i++) send(r, "next", i + 1);
  C.restore(p, r.snapshot());
  const samples = [];
  for (let i = 0; i < 3; i++) {
    global.gc?.();
    samples.push(
      time(() => {
        for (let j = 0; j < 5; j++) C.restore(p, r.snapshot());
      }),
    );
  }
  save("5-snapshot-restore", 5, samples, { objects: 100, history: 20 });
}
{
  const p = compileProject(doc()),
    r = runtime(p);
  global.gc?.();
  const t = performance.now();
  for (let i = 0; i < 500001; i++) r.advanceTo(0);
  let exportError = null,
    bytes = null;
  try {
    bytes = Buffer.byteLength(JSON.stringify(r.exportLog()));
  } catch (e) {
    exportError = e.code || e.message;
  }
  save("500001-noop-log", 500001, [performance.now() - t], { exportError, exportBytes: bytes });
}
