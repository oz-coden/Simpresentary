import assert from "node:assert/strict";
import { test } from "node:test";
import jsQR from "jsqr";
import { gui } from "../editor/gui.mjs";
import { tls } from "../session/tls.mjs";

test("E11 · Studio launches fixed Presenter, Audience and TLS Remote with private script", {
  timeout: 90000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const { p, b, hash, edit, idle } = await gui(t, {
    dir: "examples/phase5",
    name: "project.json",
    env,
  });
  const initial = await hash();
  await p.click("#live");
  await idle();
  const link = await p.getAttribute("#fields a", "href");
  const pc = await b.newPage();
  await pc.goto(link);
  const state = async (page, id) =>
    page.waitForFunction((id) => document.querySelector("#state")?.textContent === id, id);
  await state(pc, "start");
  // The popup can open its WebSocket before click() returns. Observe the
  // actual Audience page before its deferred client script can run.
  const observing = Promise.withResolvers();
  await pc.context().route(
    "**/app.js",
    async (route) => {
      await observing.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const opened = pc.context().waitForEvent("page");
  await pc.click("#open");
  const audience = await opened;
  const frames = [];
  audience.on("websocket", (socket) =>
    socket.on("framereceived", (e) => frames.push(String(e.payload))),
  );
  observing.resolve();
  await audience.waitForSelector("#wait", { state: "hidden" });
  const pixels = () => audience.evaluate(() => document.querySelector("canvas").toDataURL());
  const before = await pixels();
  await pc.click("#start");
  await pc.click("#invite");
  await pc.waitForSelector("dialog[open]");
  const [w, data] = await pc.evaluate(() => {
    const c = document.querySelector("#qr");
    return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
  });
  const invitation = jsQR(new Uint8ClampedArray(data), w, w);
  assert.ok(invitation);
  await pc.click("#close");
  const remote = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await remote.goto(invitation.data);
  await state(remote, "start");
  assert.match(await remote.textContent("#notes"), /一冊/);
  await p.click("#submit");
  await edit("notes", "別の原稿");
  assert.notEqual(await hash(), initial);
  assert.match(await p.textContent("#status"), new RegExp(initial.slice(0, 12)));
  await remote.click("#next");
  await state(pc, "pop");
  await state(remote, "pop");
  assert.match(await remote.textContent("#notes"), /挙手/);
  await audience.waitForFunction(
    (before) => document.querySelector("canvas").toDataURL() !== before,
    before,
  );
  await remote.click("#back");
  await state(pc, "start");
  await state(remote, "start");
  assert.match(await remote.textContent("#notes"), /一冊/);
  assert.notEqual(before.length, 0);
  assert.ok(frames.length);
  assert.doesNotMatch((await audience.content()) + frames.join(""), /一冊|挙手|別の原稿/);
  await p.click("#live");
  await idle();
  assert.equal(await p.textContent("#live"), "発表する");
});
