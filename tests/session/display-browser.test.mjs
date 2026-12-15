import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { hash } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { launchBrowser, loadDirectory } from "../../packages/tools/dist/index.js";
import { serve } from "../../packages/tools/present/server.mjs";
import { fadeProject, mediaProject, reverseProject } from "./media.mjs";
import { tls } from "./tls.mjs";

// Intercept only events inside each isolated test page. Never forward synthetic ACKs.
function monitor(arrivalClock = false) {
  if (location.pathname.startsWith("/remote/")) {
    window.acks = 0;
    const api = crypto.subtle;
    const decrypt = api.decrypt.bind(api),
      encrypt = api.encrypt.bind(api);
    api.decrypt = async (...args) => {
      const result = await decrypt(...args);
      const m = JSON.parse(new TextDecoder().decode(result));
      if (m.state) window.latest = m;
      return result;
    };
    api.encrypt = (params, key, bytes) => {
      const m = JSON.parse(new TextDecoder().decode(bytes));
      if (m.type === "ack") {
        window.acks++;
        window.lastAck = m.seq;
      }
      return encrypt(params, key, bytes);
    };
    return;
  }
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(url) {
      super(url);
      window.current = this;
      window.acks = 0;
      this.addEventListener("close", (e) => {
        window.closeCode = e.code;
      });
      this.addEventListener("message", (e) => {
        const m = JSON.parse(e.data);
        if (m.type === "welcome") window.audienceUrl = m.audience;
        if (m.type === "invite") window.inviteUrl = m.url;
        if (m.state) window.latest = m;
        // Keep the prediction test independent of network RTT and hold resync for substitution.
        if (arrivalClock && (m.type === "pong" || (m.type === "snapshot" && window.hold))) {
          e.stopImmediatePropagation();
          if (m.type === "snapshot") window.held = m;
        }
      });
    }
    send(bytes) {
      const m = JSON.parse(bytes);
      if (m.type === "ack") {
        if (m.digest === window.synthetic) {
          window.invalidAck = true;
          return;
        }
        window.acks++;
        window.lastAck = m.seq;
      }
      super.send(bytes);
    }
  };
}
test("N01/N02 actual clients reject corrupt replacement before UI and ACK, reload the latest snapshot", {
  timeout: 90000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const browser = await env.browser();
  t.after(() => browser.close());
  const bundle = await loadDirectory("examples/phase3");
  const doc = JSON.parse(readFileSync("examples/phase3/project.simpresentary.json", "utf8"));
  const out = process.env.SESSION_EVIDENCE;
  if (out) mkdirSync(out, { recursive: true });
  const page = async (url) => {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    await p.addInitScript(monitor);
    await p.goto(url);
    await p.waitForFunction(() => window.acks > 0);
    return p;
  };
  for (const projectId of ["normal", "prototype", "constructor"]) {
    const project = compileProject({ ...doc, projectId });
    const app = await serve({ ...bundle, project }, env.options);
    try {
      const presenter = await page(app.presenter);
      const audience = await page(await presenter.evaluate(() => window.audienceUrl));
      await presenter.click("#invite");
      await presenter.waitForFunction(() => !!window.inviteUrl);
      const remote = await page(await presenter.evaluate(() => window.inviteUrl));
      for (const p of [presenter, audience, remote]) {
        await p.reload();
        await p.waitForFunction(() => window.acks > 0);
        assert.equal(
          await p.evaluate(() => window.latest.state.projectId),
          p === presenter ? projectId : undefined,
        );
      }
      await presenter.click("#start");
      await remote.waitForSelector("#next:enabled");
      await remote.click("#next");
      for (const p of [presenter, audience, remote])
        await p.waitForFunction(() => window.latest.state.visit === "v2");
      await presenter.click("#start");
      await presenter.waitForFunction(() => window.latest.state.stopped);
      if (projectId === "constructor") {
        for (const [role, p] of [
          ["presenter", presenter],
          ["audience", audience],
        ]) {
          await p.waitForFunction(() => !window.latest.state.running);
          const bad = await p.evaluate(() => window.latest);
          bad.type = "update";
          bad.seq++;
          bad.state.view.objects.paper.base.color = "#ff00ff";
          bad.state.view.objects.paper.parentId = "missing";
          if (role === "presenter") {
            bad.state.candidate = "INVALID";
            bad.state.note.script = "INVALID";
          }
          bad.digest = hash(bad.state);
          const result = await p.evaluate(async (m) => {
            const pixels = () => document.querySelector("#canvas").toDataURL();
            const before = pixels();
            window.synthetic = m.digest;
            await window.current.onmessage({ data: JSON.stringify(m) });
            const rejected = document.body.textContent.includes("同期不成立");
            await new Promise((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            );
            return {
              rejected,
              ack: !!window.invalidAck,
              changed: pixels() !== before,
              invalid: document.body.textContent.includes("INVALID"),
            };
          }, bad);
          assert.deepEqual(result, { rejected: true, ack: false, changed: false, invalid: false });
          if (out) await p.screenshot({ path: out + "/" + role + "-invalid.png" });
          await p.reload();
          await p.waitForFunction(() => window.acks > 0 && window.latest.state.visit === "v2");
          if (out) await p.screenshot({ path: out + "/" + role + "-restored.png" });
        }
      }
      for (const p of [remote, audience, presenter]) await p.close();
    } finally {
      await app.close();
    }
  }
});

test("N05–N08 real presenter and audience: draw, validate atomically, recover", {
  timeout: 90000,
}, async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const bundle = await loadDirectory("examples/phase2");
  const ready = async (p, visit) => {
    await p.waitForFunction(
      (v) => window.latest?.state.visit === v && window.lastAck === window.latest.seq,
      visit,
    );
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  };
  const page = async (url) => {
    const p = await browser.newPage();
    p.setDefaultTimeout(12000);
    await p.addInitScript(monitor);
    await p.goto(url);
    await ready(p, "v1");
    return p;
  };
  for (const scenario of ["capture", "missing", "trace", "fade"]) {
    let now = 0;
    const doc =
      scenario === "fade"
        ? fadeProject("image", false)
        : scenario === "trace"
          ? reverseProject()
          : mediaProject("image", scenario === "missing" ? "base" : "definition");
    const app = await serve({ ...bundle, project: compileProject(doc) }, { now: () => now });
    try {
      const presenter = await page(app.presenter);
      const pages = [presenter, await page(await presenter.evaluate(() => window.audienceUrl))];
      const pixels = (p) => p.evaluate(() => document.querySelector("#canvas").toDataURL());
      const initial = await Promise.all(pages.map(pixels));
      if (scenario !== "missing") {
        await presenter.click("#start");
        await presenter.click("#next");
        for (const p of pages) await ready(p, "v2");
        if (scenario === "trace" || scenario === "fade") {
          now = scenario === "fade" ? 1000000 : 400000;
          await presenter.selectOption("#mode", "Reverse");
          await presenter.click("#back");
          await presenter.waitForFunction(() => window.latest.state.effect?.mode === "Reverse");
          if (scenario === "fade") now += 500000;
        }
        await presenter.click("#start");
        for (const p of pages) await p.waitForFunction(() => !window.latest.state.running);
      }
      for (const [i, p] of pages.entries()) {
        const visit = scenario === "capture" ? "v2" : "v1";
        await ready(p, visit);
        if (scenario === "capture") {
          assert.equal(
            await p.evaluate(() => window.latest.state.view.animations.a1.tracks[0].keys[0].value),
            "",
          );
          assert.ok((await pixels(p)) === initial[i]);
          await p.reload();
          await ready(p, visit);
          assert.ok((await pixels(p)) === initial[i]);
          continue;
        }
        for (const type of ["snapshot", "update"]) {
          const bad = await p.evaluate(() => window.latest);
          bad.type = type;
          bad.seq++;
          if (scenario === "missing") delete bad.state.view.objects.box.base.assetId;
          else if (scenario === "fade") {
            assert.equal(bad.state.t - bad.state.effect.startT, 500000);
            assert.ok(initial[i] !== (await pixels(p)));
            delete bad.state.view.objects.box.base.assetId;
            delete bad.state.effect.trace.view.objects.box.base.assetId;
          } else {
            bad.state.effect.targets = [];
            bad.state.effect.trace.view.objects = {};
            bad.state.effect.trace.view.animations = {};
          }
          if (!i) {
            bad.state.note = { id: "bad", script: "INVALID", instructions: "", supplement: "" };
            bad.state.candidate = "INVALID";
          }
          bad.digest = hash(bad.state);
          const before = await pixels(p);
          const rejected = await p.evaluate(async (m) => {
            window.synthetic = m.digest;
            await window.current.onmessage({ data: JSON.stringify(m) });
            return document.body.textContent.includes("同期不成立");
          }, bad);
          assert.ok(rejected);
          await p.waitForFunction(() => window.closeCode === 4010);
          assert.ok(before === (await pixels(p)));
          assert.ok(
            await p.evaluate(
              () =>
                !window.invalidAck &&
                !document.body.textContent.includes("INVALID") &&
                document.querySelector("#next")?.disabled !== false,
            ),
          );
          await p.reload();
          await ready(p, visit);
          assert.ok(before === (await pixels(p)));
        }
      }
      for (const p of pages) await p.close();
    } finally {
      await app.close();
    }
  }
});

test("N08 preflight the first predicted Reverse frame and later animation frames", {
  timeout: 60000,
}, async (t) => {
  let now = 0;
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const bundle = await loadDirectory("examples/phase2");
  const project = compileProject(fadeProject("svg", true));
  const app = await serve({ ...bundle, project }, { now: () => now });
  t.after(() => app.close());
  const a = app.authority;
  const send = (op, choice = "") => {
    const result = a.command(
      { op, choice, epoch: a.runtime.sessionInfo().epoch, visit: a.runtime.status().visitUid },
      "presenter",
    );
    assert.equal(result.status, "executed");
  };
  send("start");
  send("next");
  now = 1000000;
  a.advance();
  send("back", "Reverse");
  send("stop");
  const open = async (url) => {
    const p = await browser.newPage();
    p.setDefaultTimeout(10000);
    await p.addInitScript(monitor, true);
    await p.goto(url);
    await p.waitForFunction(() => window.acks > 0);
    return p;
  };
  const presenter = await open(app.presenter);
  const audience = await open(await presenter.evaluate(() => window.audienceUrl));
  for (const p of [presenter, audience]) {
    for (const resync of [true, false]) {
      if (resync) {
        await p.evaluate(() => {
          window.hold = true;
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await p.waitForFunction(() => window.held);
      }
      const m = await p.evaluate(() => window.held ?? window.latest);
      assert.equal(m.state.t, m.state.effect.startT);
      if (!resync) {
        m.type = "update";
        m.seq++;
      }
      m.state.running = true;
      if (p === presenter) m.state.stopped = false;
      delete m.state.view.objects.box.base.assetId;
      delete m.state.effect.trace.view.objects.box.base.assetId;
      m.digest = hash(m.state);
      await p.evaluate(async (msg) => {
        const canvas = document.querySelector("#canvas");
        // A sentinel pixel also detects a clear followed by an empty draw.
        canvas.getContext("2d").fillRect(0, 0, 8, 8);
        window.priorPixels = canvas.toDataURL();
        window.synthetic = msg.digest;
        let calls = 0;
        const start = performance.now();
        performance.now = () => start + Math.min(500, ++calls * 50);
        await window.current.onmessage({ data: JSON.stringify(msg) });
      }, m);
      await p.waitForFunction(() => window.closeCode === 4010);
      const result = await p.evaluate(() => ({
        ack: !!window.invalidAck,
        held: window.priorPixels === document.querySelector("#canvas").toDataURL(),
        failed: document.body.textContent.includes("同期不成立"),
        blocked: document.querySelector("#start")?.disabled !== false,
      }));
      // An active replica ACKs the valid transparent sample. A resync paints first.
      assert.deepEqual(result, { ack: !resync, held: true, failed: true, blocked: true });
      await p.reload();
      await p.waitForFunction(() => window.acks > 0);
    }
  }
});
