// Measure the packet's phase in two actual foreground canvases, in 5 s windows.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { launchBrowser, loadDirectory } from "@simpresentary/tools";
import { serve } from "../packages/tools/present/server.mjs";
import { instrument } from "../tests/session/instrument.mjs";

const out = process.argv[2];
assert.ok(out);
const browser = await launchBrowser();
let app;
function stats(a) {
  assert.ok(a.length);
  a.sort((a, b) => a - b);
  return {
    n: a.length,
    p50: a[Math.ceil(0.5 * a.length) - 1],
    p95: a[Math.ceil(0.95 * a.length) - 1],
    max: a.at(-1),
  };
}
const all = [],
  windows = [];
try {
  const cdp = await browser.newBrowserCDPSession();
  const info = await cdp.send("SystemInfo.getInfo");
  const adapter = info.gpu.devices.map((d) => d.deviceString);
  app = await serve(await loadDirectory("examples/phase3"));
  const pc = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await pc.context().addInitScript(instrument, 0);
  await pc.goto(app.presenter);
  await pc.waitForSelector("#connection.ok");
  const opened = pc.waitForEvent("popup");
  await pc.click("#open");
  const au = await opened;
  await au.waitForSelector("#wait", { state: "hidden" });
  for (const op of ["start", "next", "next"]) {
    await pc.click("#" + op);
    await pc.waitForFunction(() => document.querySelector("#receipt").textContent === "実行済み");
  }
  await pc.waitForSelector('#state:has-text("flowing")');
  await sleep(800);
  const collect = () =>
    Promise.all(
      [pc, au].map((p) =>
        p.evaluate(() => ({
          points: window.phase.splice(0),
          rtt: window.rtts.splice(0),
          hidden: document.hidden,
        })),
      ),
    );
  await collect();
  const begin = performance.now();
  do {
    await sleep(5000);
    const [x, y] = await collect();
    assert.ok(!x.hidden && !y.hidden);
    const paired = [];
    let i = 0;
    for (const [t, pos] of x.points) {
      while (
        i + 1 < y.points.length &&
        Math.abs(y.points[i + 1][0] - t) < Math.abs(y.points[i][0] - t)
      )
        i++;
      const point = y.points[i];
      if (point && Math.abs(point[0] - t) < 40) {
        const d = Math.abs(pos - point[1] - (t - point[0])) % 2800;
        paired.push(Math.min(d, 2800 - d));
      }
    }
    const processes = (await cdp.send("SystemInfo.getProcessInfo")).processInfo;
    const gpu = processes
      .filter((p) => p.type.toLowerCase() === "gpu")
      .map((p) => {
        let rssKiB = null;
        if (process.platform === "linux") {
          try {
            rssKiB = Number(
              readFileSync("/proc/" + p.id + "/status", "utf8").match(/VmRSS:\s+(\d+)/)[1],
            );
          } catch {}
        }
        return { cpuSeconds: p.cpuTime, rssKiB };
      });
    const rtt = [...x.rtt, ...y.rtt];
    windows.push({
      ms: performance.now() - begin,
      pc: x.points.length,
      audience: y.points.length,
      pairs: stats(paired),
      rtt: rtt.length ? stats(rtt) : null,
      gpu,
    });
    all.push(...paired);
    if (windows.length % 10 === 1) console.log(windows.at(-1));
  } while (performance.now() - begin < 600000);
  assert.equal(app.authority.runtime.status().stateId, "flowing");
  writeFileSync(
    out,
    JSON.stringify({ adapter, browser: browser.version(), windows, phaseMs: stats(all) }, null, 2) +
      "\n",
    { flag: "wx" },
  );
} finally {
  await app?.close();
  await browser.close();
}
