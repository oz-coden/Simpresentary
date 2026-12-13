import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { hash } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { launchBrowser, loadDirectory } from "../../packages/tools/dist/index.js";
import { serve } from "../../packages/tools/present/server.mjs";
import { mediaProject, reverseProject } from "./media.mjs";
import { tls } from "./tls.mjs";

// Intercept only events inside each isolated test page. Never forward synthetic ACKs.
function monitor() {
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
  const doc = JSON.parse(readFileSync("examples/phase3/project.json", "utf8"));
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

test("N05–N07 real presenter and audience: draw, validate atomically, recover", {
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
  for (const scenario of ["capture", "missing", "trace"]) {
    let now = 0;
    const doc =
      scenario === "trace"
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
        if (scenario === "trace") {
          now = 400000;
          await presenter.selectOption("#mode", "Reverse");
          await presenter.click("#back");
          await presenter.waitForFunction(() => window.latest.state.effect?.mode === "Reverse");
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
          else {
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
