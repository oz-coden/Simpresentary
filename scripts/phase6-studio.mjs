import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { rect } from "@simpresentary/tools";
import { gui } from "../tests/editor/gui.mjs";

test("F05 repeated GUI edits including renderer, HTTP and panels", {
  timeout: 120000,
}, async (t) => {
  const out = process.argv[2];
  assert.ok(out);
  const { p, b, patch, hash, idle } = await gui(t);
  const cdp = await p.context().newCDPSession(p);
  const report = {
    node: process.version,
    browser: b.version(),
    platform: process.platform,
    dpr: 2,
    cases: [],
  };
  const memory = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    const { usedSize, totalSize } = await cdp.send("Runtime.getHeapUsage");
    return {
      usedSize,
      totalSize,
      ...(await cdp.send("Memory.getDOMCounters")),
      nodeRss: process.memoryUsage().rss,
    };
  };
  let count = 2;
  for (const size of [20, 200]) {
    const operations = [];
    for (; count < size; count++) {
      const id = "tile" + count;
      operations.push({
        collection: "objects",
        id,
        op: "add",
        value: rect(
          id,
          60 + (count % 20) * 40,
          100 + Math.floor(count / 20) * 36,
          22,
          22,
          "#006c66",
        ),
      });
    }
    await patch({ baseHash: await hash(), operations });
    await p.click('[data-object="tile2"]');
    await idle();
    const baseline = await memory();
    const ms = await p.evaluate(async () => {
      const times = [];
      for (let i = 0; i < 53; i++) {
        const start = performance.now();
        const input = document.querySelector('[name="x"]');
        input.value = String(150 + i);
        const done = new Promise((resolve) => {
          const observer = new MutationObserver(() => {
            if (document.body.dataset.busy === "false") {
              observer.disconnect();
              resolve();
            }
          });
          observer.observe(document.body, { attributes: true, attributeFilter: ["data-busy"] });
        });
        input.dispatchEvent(new Event("change"));
        await done;
        if (!document.querySelector("#error").hidden) throw Error("edit.failed");
        if (i >= 3) times.push(performance.now() - start);
      }
      return times;
    });
    const sorted = ms.toSorted((a, b) => a - b);
    report.cases.push({
      objects: size,
      baseline,
      after: await memory(),
      ms,
      p50: sorted[24],
      p95: sorted[47],
      max: sorted.at(-1),
    });
  }
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
});
