import assert from "node:assert/strict";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PerformanceObserver } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { hash, replayLogLines, restore } from "@simpresentary/core";
import { loadDirectory } from "@simpresentary/tools";
import jsQR from "jsqr";
import { serve } from "../packages/tools/present/server.mjs";
import { instrument } from "../tests/session/instrument.mjs";
import { tls } from "../tests/session/tls.mjs";

const [mode, file] = process.argv.slice(2);
assert.ok(["loop", "cycles", "smoke", "race"].includes(mode) && file);
const routing = process.argv[4];
const bundle = routing
  ? await loadDirectory(join(routing, "show"))
  : await loadDirectory("examples/phase3");
const looping = routing ? "routing" : "flowing";
const destination = routing ? "failure" : "summary";
const needles = bundle.project.definition.notes.map((n) => n.script.slice(0, 12));
const report = {
  mode,
  projectHash: bundle.project.hash,
  node: process.version,
  platform: process.platform,
  ackObservation: { remote: "before-encryption", presenter: "framesent", audience: "framesent" },
  samples: [],
  reconnects: [],
  commands: [],
  started: new Date().toISOString(),
};
const gc = [];
const obs = new PerformanceObserver((list) => {
  for (const e of list.getEntries()) gc.push(e.duration);
});
obs.observe({ entryTypes: ["gc"] });
const resources = () => ({
  rss: process.memoryUsage().rss,
  heap: process.memoryUsage().heapUsed,
  fd: process.platform === "linux" ? readdirSync("/proc/self/fd").length : null,
  resources: process.getActiveResourcesInfo().length,
});
const ca = await tls();
let app, browser;
try {
  browser = await ca.browser();
  report.browser = browser.version();
  app = await serve(bundle, ca.options);
  const pc = await browser.newPage(),
    phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const records = {};
  let leaks = 0,
    invalid = 0,
    errors = 0;
  let observe;
  function watch(page, role) {
    const item = { states: 0, snapshots: 0, acks: 0, connections: [] };
    records[role] = item;
    page.on("pageerror", () => errors++);
    page.on("websocket", (ws) => {
      const pending = new Map();
      const connection = { states: 0, acks: 0, lastAck: null, unanswered: [] };
      item.connections.push(connection);
      ws.on("close", () => {
        connection.unanswered = [...pending.keys()];
      });
      const received = (m, raw) => {
        if (role === "audience" && needles.some((k) => raw.includes(k))) leaks++;
        if (!m.state) return;
        if (hash(m.state) !== m.digest) invalid++;
        if (m.type === "snapshot") item.snapshots++;
        item.states++;
        connection.states++;
        connection.lastReceived = m.seq;
        pending.set(m.seq, m.digest);
        if (pending.size > 12) invalid++;
        item.visit = m.state.visit;
        item.epoch = m.state.epoch;
        item.t = m.state.t;
      };
      const sent = (m) => {
        if (m.type !== "ack") return;
        if (pending.get(m.seq) !== m.digest) invalid++;
        pending.delete(m.seq);
        item.acks++;
        connection.acks++;
        connection.lastAck = m.seq;
        item.lastAck = m.seq;
      };
      if (role === "remote") observe = (m) => (m.type === "ack" ? sent(m) : received(m));
      else {
        ws.on("framereceived", ({ payload }) =>
          received(JSON.parse(String(payload)), String(payload)),
        );
        ws.on("framesent", ({ payload }) => sent(JSON.parse(String(payload))));
      }
    });
  }
  watch(pc, "presenter");
  watch(phone, "remote");
  await phone.exposeFunction("observeRemote", (m) => observe(m));
  await phone.addInitScript(instrument, 0);
  await pc.goto(app.presenter);
  await pc.waitForSelector("#connection.ok");
  const gate = Promise.withResolvers();
  await pc.context().route(
    "**/app.js",
    async (r) => {
      await gate.promise;
      await r.continue();
    },
    { times: 1 },
  );
  const popup = pc.waitForEvent("popup");
  await pc.click("#open");
  const au = await popup;
  watch(au, "audience");
  gate.resolve();
  await au.waitForSelector("#wait", { state: "hidden" });
  await pc.click("#invite");
  await pc.waitForSelector("dialog[open]");
  const [w, data] = await pc.evaluate(() => {
    const c = document.querySelector("#qr");
    return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
  });
  const qr = jsQR(new Uint8ClampedArray(data), w, w);
  assert.ok(qr);
  await phone.goto(qr.data);
  await phone.waitForSelector("#connection.ok");
  const runtime = app.authority.runtime;
  const sync = async () => {
    const seq = app.authority.seq;
    for (let i = 0; i < 200; i++) {
      if (
        Object.values(records).every(
          (r) =>
            r.lastAck >= seq &&
            r.visit === runtime.status().visitUid &&
            r.epoch === runtime.sessionInfo().epoch,
        )
      )
        return;
      await sleep(20);
    }
    throw Error("projection did not converge");
  };
  const command = async (op, state) => {
    const n = runtime.status().rootSeq;
    const start = performance.now();
    await phone.click("#" + op, { timeout: 6000 });
    await Promise.all(
      [pc, phone].map((p) =>
        p.waitForFunction((s) => document.querySelector("#state").textContent === s, state, {
          timeout: 6000,
        }),
      ),
    );
    await sync();
    assert.equal(runtime.status().rootSeq, n + 1);
    assert.equal(runtime.status().stateId, state);
    report.commands.push({
      op,
      state,
      root: n + 1,
      visit: runtime.status().visitUid,
      ms: performance.now() - start,
    });
  };
  const reconnect = async () => {
    const start = performance.now(),
      n = runtime.status().rootSeq;
    const count = await phone.evaluate((race) => {
      const ws = window.wire;
      if (race) {
        // Deliberately close at the delivery boundary before the application can ACK.
        window.cutOnUpdate = true;
      } else ws.close();
      return window.snap;
    }, mode === "race");
    await phone.waitForFunction(
      (k) => window.snap > k && document.querySelector("#connection.ok"),
      count,
      { timeout: 8000 },
    );
    await sync();
    assert.equal(runtime.status().rootSeq, n);
    assert.equal(await phone.textContent("#state"), runtime.status().stateId);
    report.reconnects.push({ root: n, ms: performance.now() - start });
  };
  await pc.click("#start");
  await phone.waitForSelector("#next:enabled");
  await command("next", routing ? "topology" : "focus");
  await command("next", looping);
  const begin = performance.now(),
    t0 = runtime.status().sessionUs;
  const sample = async () => {
    await sync();
    const s = runtime.status();
    const pixel = await au.evaluate(async () => {
      const c = document.querySelector("canvas");
      const a = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      return [...new Uint8Array(await crypto.subtle.digest("SHA-256", a))]
        .map((x) => x.toString(16).padStart(2, "0"))
        .join("");
    });
    report.samples.push({
      ms: performance.now() - begin,
      t: s.sessionUs,
      root: s.rootSeq,
      pixel,
      animations: Object.keys(runtime.evaluate().animations),
      ...resources(),
      ...app.counts(),
      acks: Object.values(records).map((r) => r.acks),
    });
    console.log("sample", Math.round(performance.now() - begin), s.rootSeq);
  };
  await sample();
  if (mode === "cycles") {
    for (let i = 1; i <= 100; i++) {
      await command("next", destination);
      await command("back", looping);
      if (i % 10 === 0) {
        await reconnect();
        await sample();
      }
      await sleep(150);
    }
    assert.equal(
      new Set(report.commands.filter((x) => x.state === destination).map((x) => x.visit)).size,
      100,
    );
  } else {
    const duration = mode === "loop" ? 601000 : 5500;
    let next = 0;
    do {
      await sleep(mode === "loop" ? 10000 : 1700);
      if (next++ % 10 === 0) await reconnect();
      await sample();
      assert.equal(runtime.status().stateId, looping);
      assert.ok(app.authority.running);
    } while (performance.now() - begin < duration);
    assert.ok(runtime.status().sessionUs - t0 >= duration * 1000 - 200000);
  }
  report.elapsed = performance.now() - begin;
  report.sessionDeltaUs = runtime.status().sessionUs - t0;
  const checkpoint = app.authority.checkpoint();
  report.logical = runtime.stateHash();
  report.replay = replayLogLines(bundle.project, checkpoint.lines).stateHash();
  report.restored = restore(bundle.project, checkpoint.snapshot).stateHash();
  assert.equal(report.logical, report.replay);
  assert.equal(report.logical, report.restored);
  assert.equal(runtime.status().rootSeq, mode === "cycles" ? 202 : 2);
  const dom = await au.content();
  assert.ok(!needles.some((s) => dom.includes(s)));
  report.remote = await phone.evaluate(() => ({ rtts: window.rtts, receipts: window.latencies }));
  report.records = records;
  report.errors = { invalid, leaks, errors };
  await app.close();
  report.closed = app.counts();
  await browser.close();
  await sleep(700);
  report.after = resources();
  report.gcMs = gc;
  assert.deepEqual(report.closed, { sockets: 0, leases: 0, tickets: 0, servers: 0 });
  assert.equal(errors + invalid + leaks, 0);
  assert.ok(Object.values(records).every((x) => x.acks > 0));
  assert.ok(new Set(report.samples.map((x) => x.pixel)).size > 1);
  report.ok = true;
} finally {
  await app?.close();
  await browser?.close();
  await ca.dispose();
  obs.disconnect();
  writeFileSync(file, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
}
