import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import jsQR from "jsqr";
import { loadDirectory } from "../packages/tools/dist/index.js";
import { serve } from "../packages/tools/present/server.mjs";
import { instrument } from "../tests/session/instrument.mjs";
import { tls } from "../tests/session/tls.mjs";

const ca = await tls();
const report = { samples: [], commands: [], reconnects: [] };
const duration = 120000;
try {
  const browser = await ca.browser();
  const app = await serve(await loadDirectory("examples/phase3"), ca.options);
  try {
    const pc = await browser.newPage();
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    await phone.addInitScript(instrument, 0);
    await pc.goto(app.presenter);
    await pc.waitForSelector("#connection.ok");
    const opened = pc.context().waitForEvent("page");
    await pc.click("#open");
    const audience = await opened;
    await audience.waitForSelector("#wait", { state: "hidden" });
    await pc.click("#invite");
    await pc.waitForSelector("dialog[open]");
    const [w, bytes] = await pc.evaluate(() => {
      const c = document.querySelector("#qr");
      return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
    });
    await phone.goto(jsQR(new Uint8ClampedArray(bytes), w, w).data);
    await phone.waitForSelector("#connection.ok");
    await pc.click("#start");
    await phone.waitForSelector("#next:enabled");
    const begin = performance.now();
    let i = 0;
    while (performance.now() - begin < duration) {
      const forward = i % 2 === 0;
      const state = forward ? "focus" : "intro";
      const result = await phone.evaluate(
        ({ op, state }) =>
          new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(Error("transition timeout")), 5000);
            const start = performance.now();
            const n = window.latencies.length;
            document.getElementById(op).click();
            function check() {
              if (
                document.getElementById("state").textContent === state &&
                window.latencies.length > n
              ) {
                clearTimeout(timeout);
                resolve({ receipt: window.latencies.at(-1), raf: performance.now() - start });
              } else requestAnimationFrame(check);
            }
            requestAnimationFrame(check);
          }),
        { op: forward ? "next" : "back", state },
      );
      report.commands.push(result);
      assert.equal(app.authority.runtime.status().stateId, state);
      await pc.waitForFunction((s) => document.querySelector("#state").textContent === s, state);
      if (i % 10 === 5) {
        const t = performance.now();
        const n = await phone.evaluate(() => {
          window.wire.close();
          return window.snap;
        });
        await phone.waitForFunction(
          (k) => window.snap > k && document.querySelector("#connection.ok"),
          n,
        );
        report.reconnects.push(performance.now() - t);
        assert.equal(await phone.textContent("#state"), state);
      }
      if (i % 5 === 0) {
        const { rss, heapUsed } = process.memoryUsage();
        report.samples.push({ ms: performance.now() - begin, rss, heapUsed, ...app.counts() });
      }
      i++;
      await pc.waitForTimeout(950);
    }
    report.ms = performance.now() - begin;
    report.remote = await phone.evaluate(() => ({ received: window.received, rtts: window.rtts }));
    report.rootSeq = app.authority.runtime.status().rootSeq;
    assert.equal(report.rootSeq, i);
  } finally {
    await browser.close();
    await app.close();
  }
  report.closed = app.counts();
  assert.deepEqual(report.closed, { sockets: 0, leases: 0, tickets: 0, servers: 0 });
  writeFileSync(process.argv[2] ?? "phase3-soak.json", JSON.stringify(report));
} finally {
  ca.dispose();
}
