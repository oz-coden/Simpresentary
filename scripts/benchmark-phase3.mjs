import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { compileProject } from "@simpresentary/project";
import { Authority } from "../packages/session/authority.mjs";
import { launchBrowser, loadDirectory } from "../packages/tools/dist/index.js";
import { serve } from "../packages/tools/present/server.mjs";
import { instrument } from "../tests/session/instrument.mjs";

const browser = await launchBrowser();
const report = {
  node: process.version,
  cpu: os.cpus()[0].model,
  platform: process.platform,
  browser: browser.version(),
  cases: [],
};
const summary = (values) => {
  const sorted = values.slice().sort((a, b) => a - b);
  assert.ok(sorted.length > 0);
  return {
    n: values.length,
    p50: sorted[Math.ceil(0.5 * sorted.length) - 1],
    p95: sorted[Math.ceil(0.95 * sorted.length) - 1],
    raw: values,
  };
};
const click = async (p, id) => {
  await p.click("#" + id);
  await p.waitForFunction(() => document.querySelector("#receipt").textContent === "実行済み");
};
function benchmarkCore(project) {
  let time = 0;
  const host = new Authority(project, () => time);
  const command = (op) =>
    host.command(
      {
        op,
        epoch: host.runtime.sessionInfo().epoch,
        visit: host.runtime.status().visitUid,
        choice: op === "back" ? "Instant" : "",
      },
      "presenter",
    );
  command("start");
  command("next");
  command("next");
  const measure = (fn, n = 60) =>
    summary(
      Array.from({ length: n + 5 }, () => {
        const start = performance.now();
        fn();
        return performance.now() - start;
      }).slice(5),
    );
  const advance = measure(() => {
    time += 25000;
    host.advance();
  });
  const day = performance.now();
  time += 86400000000;
  host.advance();
  const dayMs = performance.now() - day;
  assert.ok(host.running);
  const pairs = measure(() => {
    assert.equal(command("back").status, "executed");
    assert.equal(command("next").status, "executed");
  }, 20);
  return { advance, dayMs, pairs };
}
async function benchmark(name, bundle, delay, duration) {
  const app = await serve(bundle);
  try {
    const pages = [];
    for (const d of [0, delay]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.addInitScript(instrument, d);
      page.setDefaultTimeout(12000);
      pages.push(page);
    }
    const [pc, au] = pages;
    await pc.goto(app.presenter);
    await pc.waitForSelector("#connection.ok");
    // Open in an independent active context (no shared storage).
    const popup = pc.context().waitForEvent("page");
    await pc.click("#open");
    const temporary = await popup;
    await temporary.waitForSelector("#wait", { state: "hidden" });
    const address = await temporary.evaluate(
      () =>
        location.href + "#" + sessionStorage.getItem("device:" + location.pathname.split("/")[2]),
    );
    await temporary.close();
    await au.goto(address);
    await au.waitForSelector("#wait", { state: "hidden" });
    await click(pc, "start");
    await click(pc, "next");
    await click(pc, "next");
    await pc.waitForTimeout(700);
    const data = async (p) =>
      p.evaluate(() => ({
        draw: window.draws,
        phase: window.phase,
        rtt: window.rtts,
        received: window.received,
        hidden: document.hidden,
      }));
    await Promise.all(
      pages.map((p) =>
        p.evaluate(() => {
          window.draws = [];
          window.phase = [];
        }),
      ),
    );
    const t0 = performance.now();
    await pc.waitForTimeout(duration);
    const [x, y] = await Promise.all(pages.map(data));
    const ms = performance.now() - t0;
    const pack = (o) => ({
      hidden: o.hidden,
      draw: summary(o.draw),
      rtt: summary(o.rtt),
      snapshot: o.received.find((m) => m[0] === "snapshot"),
      updates: summary(o.received.filter((m) => m[0] === "update").map((m) => m[1])),
      incomingBytes: o.received.reduce((n, m) => n + m[1], 0),
      observedMs: o.received.at(-1)[2],
      received: o.received,
    });
    const row = {
      name,
      ms,
      oneWayDelayMs: delay,
      pc: pack(x),
      audience: pack(y),
      connections: app.counts(),
    };
    assert.ok(!x.hidden && !y.hidden);
    if (name === "sample") {
      const points = [];
      for (const [at, pos] of x.phase) {
        let best = y.phase[0];
        for (const s of y.phase) if (Math.abs(s[0] - at) < Math.abs(best[0] - at)) best = s;
        if (best && Math.abs(best[0] - at) < 40) {
          const drift = Math.abs(pos - best[1] - (at - best[0]));
          points.push(Math.min(drift, Math.abs(2800 - drift)));
        }
      }
      row.phaseErrorMs = summary(points);
      row.pcInterval = summary(x.phase.slice(1).map(([t], i) => t - x.phase[i][0]));
      row.audienceInterval = summary(y.phase.slice(1).map(([t], i) => t - y.phase[i][0]));
      const reload = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        await au.reload();
        await au.waitForSelector("#wait", { state: "hidden" });
        reload.push(performance.now() - start);
      }
      row.reload = summary(reload);
    }
    // Keep navigation separate from the fixed-duration animation samples.
    await pc.evaluate(() => {
      window.latencies = [];
    });
    for (let i = 0; i < 10; i++) {
      await click(pc, "next");
      await click(pc, "back");
    }
    const receipts = await pc.evaluate(() => window.latencies);
    assert.equal(receipts.length, 20);
    row.pc.receipt = summary(receipts);
    await Promise.all(pages.map((p) => p.close()));
    await app.close();
    row.closed = app.counts();
    row.core = benchmarkCore(bundle.project);
    report.cases.push(row);
    console.log(
      JSON.stringify({
        name,
        platform: report.platform,
        cpu: report.cpu,
        closed: row.closed,
        pcInterval: row.pcInterval?.p95,
        audienceInterval: row.audienceInterval?.p95,
        phase: row.phaseErrorMs?.p95,
        p95: Object.fromEntries(
          ["pc", "audience", "core"].map((k) => [
            k,
            Object.fromEntries(
              Object.entries(row[k])
                .filter(([, v]) => v?.p95 !== undefined)
                .map(([field, v]) => [field, v.p95]),
            ),
          ]),
        ),
      }),
    );
    console.log(
      name,
      "p95 ms",
      row.pc.draw.p95,
      row.audience.draw.p95,
      row.audience.rtt.p95,
      row.phaseErrorMs?.p95,
      row.core.advance.p95,
    );
  } finally {
    await app.close();
  }
}
try {
  const normal = await loadDirectory("examples/phase3");
  await benchmark("sample", normal, 9, 15000);
  const d = JSON.parse(readFileSync("examples/phase3/project.simpresentary.json", "utf8"));
  d.animations = d.animations.filter((a) => a.id === "flow");
  d.states[1].entry = [];
  for (let i = 0; d.objects.length < 300; i++) {
    const id = "load" + i;
    d.objects.push({
      id,
      kind: "shape",
      base: {
        x: 20 + (i % 40) * 30,
        y: 220 + Math.floor(i / 40) * 21,
        width: 14,
        height: 14,
        color: "#b8c4bc",
      },
    });
    if (i < 49) {
      d.animations.push({
        id,
        targetId: id,
        scope: "Session",
        durationUs: 1000000,
        tracks: [
          {
            property: "rotationDeg",
            keys: [
              { offsetUs: 0, value: 0 },
              { offsetUs: 1000000, value: 360 },
            ],
          },
        ],
      });
      d.states[0].entry.push({ op: "start", id });
    }
  }
  await benchmark("300 objects / 50 tracks", { ...normal, project: compileProject(d) }, 0, 5000);
  writeFileSync(process.argv[2] ?? "phase3-perf.json", JSON.stringify(report));
} finally {
  await browser.close();
}
