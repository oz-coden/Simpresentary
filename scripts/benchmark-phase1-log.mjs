import { writeFileSync } from "node:fs";
import os from "node:os";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(process.env.TARGET_ROOT || fileURLToPath(new URL("..", import.meta.url))),
  C = await import(pathToFileURL(root + "/packages/core/dist/index.js")),
  P = await import(pathToFileURL(root + "/packages/project/dist/index.js"));
const p = P.compileProject({
  schemaVersion: 1,
  projectId: "log-bench",
  entryStateId: "a",
  variables: [{ id: "n", type: "number", initial: 0 }],
  events: [{ id: "go", fields: {} }],
  states: [
    { id: "a", on: [{ event: "go", actions: [{ op: "increment", variable: "n", by: 1 }] }] },
  ],
});
const cases = [];
for (const mode of ["progress-500001", "meaningful-8200"]) {
  const r = C.createRuntime(p, { seed: 7 });
  global.gc?.();
  const m0 = process.memoryUsage(),
    t = performance.now();
  if (mode === "progress-500001") {
    for (let i = 0; i < 500001; i++) r.advanceTo(i + 1);
  } else {
    for (let i = 0; i < 8200; i++)
      r.dispatch({ type: "go", timeUs: 0, rootSeq: i + 1, payload: {} });
  }
  const operationMs = performance.now() - t,
    texport = performance.now(),
    log = r.exportLog(),
    lines = [...r.exportLogLines()],
    exportMs = performance.now() - texport,
    treplay = performance.now(),
    q = C.replayLogLines(p, lines),
    replayMs = performance.now() - treplay;
  if (q.stateHash() !== r.stateHash()) throw Error("hash mismatch");
  const m1 = process.memoryUsage();
  global.gc?.();
  cases.push({
    mode,
    repetitions: 1,
    operationMs,
    exportMs,
    replayMs,
    bytes: Buffer.byteLength(JSON.stringify(log)),
    lines: lines.length,
    heapBefore: m0.heapUsed,
    heapAfter: m1.heapUsed,
    heapAfterGC: process.memoryUsage().heapUsed,
    rss: m1.rss,
    maxRSSKiB: process.resourceUsage().maxRSS,
  });
}
writeFileSync(
  process.env.BENCH_OUTPUT || "/tmp/simpresentary-log-benchmark.json",
  JSON.stringify(
    {
      node: process.version,
      cpu: os.cpus()[0]?.model,
      cpus: os.availableParallelism(),
      memory: os.totalmem(),
      method:
        "Single trial, no designated unmeasured warm-up; progressing scenario runs before roots in this process. Compile/init excluded; operation wall time excludes export/replay; heap samples and cumulative maxRSS. No latency pass threshold.",
      cases,
    },
    null,
    2,
  ),
);
console.log(JSON.stringify(cases));
