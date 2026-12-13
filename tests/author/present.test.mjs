import assert from "node:assert/strict";
import { test } from "node:test";
import { loadDirectory } from "@simpresentary/tools";
import jsQR from "jsqr";
import { serve } from "../../packages/tools/present/server.mjs";
import { tls } from "../session/tls.mjs";

test("D14 FIFO: PC alone, QR over TLS, audience pixels, notes, camera, flow, branch, Back, save and reopen", {
  timeout: 90000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const bundle = await loadDirectory("examples/phase4");
  let saved;
  const app = await serve(bundle, {
    ...env.options,
    save: (value) => {
      saved = JSON.parse(JSON.stringify(value));
    },
  });
  t.after(() => app.close());
  const b = await env.browser();
  t.after(() => b.close());
  const p = await b.newPage();
  const errors = [];
  const observe = (page) => page.on("pageerror", (e) => errors.push(e.message));
  observe(p);
  await p.goto(app.presenter);
  const state = (page, id) =>
    page.waitForFunction((id) => document.querySelector("#state")?.textContent === id, id);
  await state(p, "intro");
  const popup = p.context().waitForEvent("page");
  await p.click("#open");
  const a = await popup;
  observe(a);
  await a.waitForSelector("#wait", { state: "hidden" });
  const pixels = () => a.evaluate(() => document.querySelector("canvas").toDataURL());
  const initial = await pixels();
  await p.click("#start");
  await p.click("#next");
  await state(p, "push");
  await p.click("#back");
  await state(p, "intro");
  await p.click("#invite");
  await p.waitForSelector("dialog[open]");
  const [w, data] = await p.evaluate(() => {
    const c = document.querySelector("#qr");
    return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
  });
  const invitation = jsQR(new Uint8ClampedArray(data), w, w);
  assert.ok(invitation);
  await p.click("#close");
  const r = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  observe(r);
  await r.goto(invitation.data);
  await state(r, "intro");
  assert.match(await r.textContent("#notes"), /受付/);
  assert.doesNotMatch(await a.content(), /受付/);
  await r.click("#next");
  await state(p, "push");
  await p.waitForTimeout(850);
  assert.notEqual(initial, await pixels());
  assert.ok(app.authority.controller.frame().camera.centerX > 640);
  const moving = app.authority.runtime.status().contentUs;
  await r.click("#choices button");
  await state(p, "quiz");
  assert.ok(app.authority.runtime.status().contentUs > moving);
  await p.click("#next");
  await state(r, "pop");
  await r.click("#back");
  await state(p, "quiz");
  await p.click("#save");
  await p.waitForFunction(() =>
    document.querySelector("#receipt").textContent.includes("保存済み"),
  );
  assert.ok(saved);
  const restored = await serve(bundle, { checkpoint: saved });
  try {
    const pc = await b.newPage();
    await pc.goto(restored.presenter);
    await state(pc, "quiz");
    assert.equal(restored.authority.runtime.stateHash(), saved.snapshot.stateHash);
    await pc.click("#start");
    await pc.click("#next");
    await state(pc, "pop");
  } finally {
    await restored.close();
  }
  assert.deepEqual(errors, []);
});
