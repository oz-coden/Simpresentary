import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import jsQR from "jsqr";
import { loadDirectory, renderCapture } from "../../packages/tools/dist/index.js";
import { serve } from "../../packages/tools/present/server.mjs";
import { tls } from "./tls.mjs";

const out = process.env.SESSION_EVIDENCE;
if (out) mkdirSync(out, { recursive: true });
const shot = async (page, name) => {
  if (out) await page.screenshot({ path: `${out}/${name}.png` });
};
const state = (page, id) =>
  page.waitForFunction((id) => document.querySelector("#state").textContent === id, id);
const click = async (page, id) => {
  await page.locator(`#${id}`).click();
  await page.waitForFunction(
    () => !document.querySelector("#receipt").textContent.includes("送信中"),
  );
};
const online = (p) => p.waitForSelector("#connection.ok");
const qr = async (p, keepOpen = false) => {
  await p.click("#invite");
  await p.waitForSelector("dialog[open]");
  const pixels = await p.evaluate(() => {
    const c = document.querySelector("#qr");
    return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
  });
  const decoded = jsQR(new Uint8ClampedArray(pixels[1]), pixels[0], pixels[0]);
  assert.ok(decoded);
  if (!keepOpen) await p.click("#close");
  return decoded.data;
};

import { instrument } from "./instrument.mjs";

test("C02–05, C08, C10–14: three browser contexts, QR pixels, authenticated WSS, live controls and disconnection", {
  timeout: 90000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const bundle = await loadDirectory("examples/network");
  bundle.project.definition.scenes[0].notes += "\n補足".repeat(80);
  const app = await serve(bundle, env.options);
  t.after(() => app.close());
  const b = await env.browser();
  t.after(() => b.close());
  const errors = [];
  const newPage = async (width, height, delay = 0) => {
    const p = await b.newPage({ viewport: { width, height }, hasTouch: width < 500 });
    p.setDefaultTimeout(6000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(instrument, delay);
    return p;
  };
  const p = await newPage(1440, 900);
  await p.goto(app.presenter);
  await online(p);
  assert.match(await p.textContent("#candidate"), /次 · network/);
  assert.equal(new URL(p.url()).hash, "");
  const opened = p.context().waitForEvent("page", { timeout: 5000 });
  await p.click("#open");
  const popup = await opened;
  await popup.waitForSelector("#wait", { state: "hidden" });
  assert.equal(await popup.evaluate(() => Boolean(window.opener)), false);
  const link = await qr(p);
  assert.ok(link.startsWith(`${app.origins.remote}/remote/`));
  const r = await newPage(390, 844);
  await r.addInitScript(() => {
    Object.defineProperty(navigator, "wakeLock", {
      value: {
        request: async () => {
          if (window.deny) throw Error("denied");
          const lock = new EventTarget();
          lock.release = () => lock.dispatchEvent(new Event("release"));
          window.release = lock.release;
          return lock;
        },
      },
    });
  });
  const wire = [];
  r.on("websocket", (ws) => {
    for (const kind of ["framesent", "framereceived"])
      ws.on(kind, ({ payload }) => wire.push(payload));
  });
  await r.goto(link);
  await online(r);
  assert.equal(await r.evaluate(() => isSecureContext), true);
  assert.equal(await r.locator(".pc, #finish, #preview, #save, #stage").count(), 0);
  assert.equal(await r.isVisible("#reading"), false);
  assert.equal(await p.isVisible("#preview"), true);
  assert.equal(await p.locator(".mobile").count(), 0);
  assert.equal(await r.textContent("#notes"), bundle.project.definition.scenes[0].notes);
  assert.ok(wire.length >= 5 && wire.every(Buffer.isBuffer));
  const transmitted = Buffer.concat(wire);
  for (const privateValue of [
    new URL(link).hash.slice(1),
    bundle.project.definition.scenes[0].notes,
    '"token"',
    '"state"',
    env.options.relay.secret,
  ])
    assert.ok(!transmitted.includes(privateValue));
  await r.click("#wake");
  assert.equal(await r.textContent("#wake"), "点灯中");
  await r.evaluate(() => {
    window.release();
    window.deny = true;
  });
  assert.equal(await r.textContent("#wake"), "点灯解除");
  await r.click("#wake");
  assert.equal(await r.textContent("#wake"), "点灯不可");
  const y = (await r.locator("#next").boundingBox()).y;
  await r.click("#larger");
  assert.equal(
    await r.evaluate(() => localStorage.getItem("simpresentary.notes.size.remote")),
    "23",
  );
  assert.equal(await r.locator("#notes").evaluate((el) => getComputedStyle(el).fontSize), "23px");
  assert.ok(
    (await r.locator("#notes").evaluate((el) => {
      el.scrollTop = 280;
      return el.scrollTop;
    })) > 0,
  );
  assert.equal((await r.locator("#next").boundingBox()).y, y);
  await r.locator("#notes").evaluate((el) => {
    el.scrollTop = 0;
  });
  await click(p, "start");
  await r.waitForSelector("#next:enabled");
  await r.evaluate(() => {
    window.deny = false;
  });
  await r.click("#wake");
  await shot(p, "presenter");
  await shot(r, "remote");
  await popup.reload();
  await popup.waitForSelector("#wait", { state: "hidden" });
  assert.ok(!(await popup.content()).includes("経路制御の例"));
  assert.equal(await popup.locator("main").count(), 0);
  await popup.setViewportSize({ width: 1280, height: 720 });
  await popup.waitForFunction(() => document.querySelector("canvas").width === 1280);
  const png = await popup.evaluate(
    () => document.querySelector("canvas").toDataURL().split(",")[1],
  );
  const capture = await renderCapture(bundle, {
    scene: 0,
    step: 0,
    elapsedUs: 0,
    options: { width: 1280, height: 720, dpr: 1 },
  });
  assert.ok(
    Buffer.from(png, "base64").equals(capture.png),
    "public screen equals common headless path",
  );
  await shot(popup, "audience");
  const publicOnly = await popup.evaluate(async () => {
    const b = new BroadcastChannel(`public:${location.pathname.split("/")[2]}`);
    const messages = [];
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      b.onmessage = (e) => {
        messages.push(e.data);
        clearTimeout(timer);
        resolve();
      };
      b.postMessage({ type: "command", op: "next" });
    });
    b.close();
    return [messages, JSON.stringify(sessionStorage), JSON.stringify(localStorage)];
  });
  assert.ok(publicOnly[0].length > 0);
  assert.ok(!JSON.stringify(publicOnly).includes("経路制御の例"));
  assert.ok(publicOnly[0].every((m) => m.type === "displayed" && Object.keys(m).length === 2));
  assert.equal(app.authority.state.rootSeq, 0);
  const snaps = await r.evaluate(() => window.snap);
  await r.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    window.release();
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await r.waitForFunction((n) => window.snap > n, snaps);
  await online(r);
  assert.equal(await r.textContent("#wake"), "点灯中");
  await click(r, "next");
  await state(p, "Scene2_Step0");
  assert.equal(app.authority.projectRoles().remote.stateId, "Scene2_Step0");
  await click(p, "back");
  await state(r, "Scene1_Step0");
  await click(p, "next");
  await state(r, "Scene2_Step0");
  await click(p, "next");
  await state(r, "Scene2_Step1");
  await shot(r, "normal");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
  ]) {
    await r.setViewportSize({ width, height });
    const boxes = await Promise.all(
      ["next", "back", "notes"].map((id) => r.locator(`#${id}`).boundingBox()),
    );
    for (const box of boxes)
      assert.ok(
        box.height > 35 && box.y + box.height <= height + 1 && box.x + box.width <= width + 1,
        JSON.stringify(box),
      );
    assert.ok(boxes[2].y + boxes[2].height <= boxes[0].y + 1);
    assert.equal(boxes[2].width, width);
    assert.ok(
      await r.evaluate(() => {
        const controls = document.querySelector(".controls");
        return (
          controls.scrollWidth === controls.clientWidth &&
          document.documentElement.scrollWidth === innerWidth &&
          ["state", "wake"].every((id) => {
            const el = document.getElementById(id);
            return el.scrollWidth <= el.clientWidth;
          })
        );
      }),
    );
  }
  await shot(r, "landscape");
  await r.setViewportSize({ width: 390, height: 844 });
  await click(r, "pause");
  assert.equal(app.authority.state.paused, true);
  const c = app.authority.state.c;
  await p.waitForTimeout(130);
  assert.equal(app.authority.state.c, c);
  await click(r, "pause");
  assert.equal(app.authority.state.paused, false);
  await click(r, "next");
  await state(p, "Scene2_Step2");
  await click(r, "back");
  await state(p, "Scene2_Step1");
  await env.stop();
  await r.waitForFunction(() => !document.querySelector("#connection.ok"));
  assert.equal(await r.textContent("#notes"), "");
  assert.ok(await r.isDisabled("#next"));
  await click(p, "next");
  await state(p, "Scene2_Step2");
  await p.waitForFunction(() => document.querySelector("#invite").textContent.includes("再接続"));
  assert.ok(await p.isDisabled("#invite"));
  await env.restart();
  await online(r);
  await p.waitForSelector("#invite:enabled");
  await state(r, "Scene2_Step2");
  await r.waitForFunction(() => document.querySelector("#wake").textContent === "点灯中");
  await click(r, "back");
  await state(p, "Scene2_Step1");
  await r.reload();
  await online(r);
  await state(r, "Scene2_Step1");
  const start = performance.now();
  // Read the UI after the app's close handler, before the 400 ms retry can
  // replace the disconnected state between Playwright polling frames.
  await r.evaluate(() => {
    const wire = window.wire;
    wire.addEventListener(
      "close",
      () => {
        window.disconnected = {
          status: document.querySelector("#connection").textContent,
          cleared: document.querySelector("#notes").textContent === "",
          disabled: document.querySelector("#next").matches(":disabled"),
        };
      },
      { once: true },
    );
    wire.close(4009);
  });
  const disconnected = await (await r.waitForFunction(() => window.disconnected)).jsonValue();
  assert.match(disconnected.status, /切断/);
  assert.ok(disconnected.cleared);
  assert.ok(disconnected.disabled);
  await click(p, "next");
  await online(r);
  await state(r, "Scene2_Step2");
  const reconnectMs = performance.now() - start;
  await p.waitForTimeout(200);
  assert.equal(app.authority.projectRoles().remote.stateId, "Scene2_Step2");
  await click(r, "emergency");
  assert.ok(!app.authority.running && app.authority.state.held);
  await click(p, "start");
  assert.ok(await p.isDisabled("#pause"));
  assert.equal(await p.textContent("#progress"), "進行保留");
  await click(p, "release");

  assert.ok(!app.authority.state.held && !app.authority.state.paused);
  const metrics = await Promise.all(
    [p, r].map((page) =>
      page.evaluate(() => ({ commands: window.latencies, frames: window.draws })),
    ),
  );
  await p.reload();
  await online(p);
  await p.click("#invite");
  await p.click("#revoke");
  await r.waitForFunction(() => document.querySelector("#connection").textContent.includes("失効"));
  assert.equal(await r.textContent("#notes"), "");
  assert.equal(await r.evaluate(() => sessionStorage.length), 0);
  assert.deepEqual(errors, []);
  if (out)
    writeFileSync(
      `${out}/ui.json`,
      JSON.stringify({
        browser: b.version(),
        metrics,
        reconnectMs,
        receiptMs: await r.evaluate(() => window.latencies),
        remoteRafWorkMs: await r.evaluate(() => window.draws),
        presenterRafWorkMs: await p.evaluate(() => window.draws),
      }),
    );
  p.on("dialog", (d) => d.accept());
  await p.click("#finish");
  await popup.waitForFunction(() => document.querySelector("#wait").textContent.includes("終了"));
  await p.waitForTimeout(600);
  assert.deepEqual(app.counts(), { sockets: 0, leases: 0, tickets: 0, servers: 0 });
});

test("C04 same-tab rejoin consumes only the new QR and never resends pending input", {
  timeout: 45000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const app = await serve(await loadDirectory("examples/network"), env.options);
  t.after(() => app.close());
  const browser = await env.browser();
  t.after(() => browser.close());
  const pc = await browser.newPage({ colorScheme: "dark" });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await phone.addInitScript(instrument, 0);
  await pc.goto(app.presenter);
  await online(pc);
  await click(pc, "start");
  await qr(pc, true);
  const initial = await pc.textContent("#expiry");
  assert.match(initial, /^残り ([1-9]|[1-8]\d|90) 秒・1回限り$/);
  await pc.waitForFunction(
    (label) => document.querySelector("#expiry").textContent !== label,
    initial,
    { timeout: 4000 },
  );
  await pc.evaluate(() => {
    const time = Date.now();
    Date.now = () => time + 91000;
  });
  await pc.waitForSelector("dialog[open]", { state: "hidden", timeout: 4000 });
  assert.equal(await pc.textContent("#expiry"), "");
  assert.equal(await pc.locator("#qr").evaluate((c) => c.width), 0);
  await pc.reload();
  await online(pc);
  const first = await qr(pc);
  await phone.goto(first);
  await online(phone);

  // A lease reconnect must not dismiss the invitation for another device.
  const unused = await qr(pc, true);
  await phone.reload();
  await online(phone);
  assert.ok(await pc.isVisible("dialog[open]"));
  // Lose the outgoing operation after submission, before it reaches the PC.
  await phone.evaluate(() => {
    window.wire.send = () => {};
    document.querySelector("#next").click();
  });
  await phone.waitForFunction(() => window.commands === 1);
  await pc.click("#revoke");
  const revoked = () =>
    phone.waitForFunction(() => document.querySelector("#connection").textContent.includes("失効"));
  await revoked();

  let attempts = 0;
  phone.on("websocket", () => attempts++);
  const navigate = async (link) => {
    // Observe the URL after the application's synchronous hashchange handler.
    const clean = await phone.evaluate(
      (hash) =>
        new Promise((resolve) => {
          addEventListener("hashchange", () => resolve(!location.hash), { once: true });
          location.hash = hash;
        }),
      new URL(link).hash,
    );
    assert.ok(clean);
  };
  const reject = async (link) => {
    const opened = phone.waitForEvent("websocket");
    await navigate(link);
    await opened;
    await revoked();
    assert.equal(await phone.textContent("#notes"), "");
    assert.equal(await phone.evaluate(() => sessionStorage.length), 0);
    assert.ok(await phone.isDisabled("#next"));
  };
  await reject(unused);
  await reject(first);
  const fresh = await qr(pc);
  await navigate(fresh);
  await online(phone);
  await state(phone, "Scene1_Step0");
  assert.equal(attempts, 3);
  assert.equal(await phone.evaluate(() => window.commands), 1);
  assert.equal(app.authority.state.rootSeq, 0);
  await click(phone, "next");
  await state(pc, "Scene2_Step0");
  await reject(fresh);
  assert.equal(app.authority.state.rootSeq, 1);
});

test("Private reading panels preserve notes and only request the current slide while open", {
  timeout: 60000,
}, async (t) => {
  const env = await tls();
  t.after(() => env.dispose());
  const bundle = await loadDirectory("examples/network");
  const d = bundle.project.definition;
  d.commonNotes = "**想定問答**\nprivate-answer\n---\n" + "回答\n".repeat(60);
  d.scenes[0].notes = "最初の原稿\n".repeat(50);
  const app = await serve(bundle, env.options);
  t.after(() => app.close());
  const browser = await env.browser();
  t.after(() => browser.close());
  const pc = await browser.newPage();
  const phone = await browser.newPage({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
    colorScheme: "dark",
  });
  const errors = [];
  for (const page of [pc, phone]) {
    page.setDefaultTimeout(8000);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(instrument, 0);
  }
  await phone.addInitScript(() => {
    window.noteFrames = [];
    window.observeRemote = ({ type, state }) => {
      if (type !== "snapshot" && type !== "update") return;
      const note = state.note;
      window.noteFrames.push([
        type,
        typeof note === "string" ? note : note?.id,
        typeof note?.script === "string",
      ]);
    };
  });
  const wire = [];
  phone.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => wire.push(payload)),
  );
  await pc.goto(app.presenter);
  await online(pc);
  const opened = pc.context().waitForEvent("page");
  await pc.click("#open");
  const audience = await opened;
  await audience.waitForSelector("#wait", { state: "hidden" });
  assert.ok(!(await audience.content()).includes("private-answer"));
  assert.equal(await audience.locator("main,dialog,#notes").count(), 0);
  assert.equal(await pc.locator("#showSlide,#thumbnail,#wake").count(), 0);
  assert.equal(await pc.isChecked("#sharePreview"), false);
  await phone.goto(await qr(pc));
  await online(phone);
  assert.equal(await phone.locator("#stage,#invite,#qr,#sharePreview").count(), 0);
  const received = (type) =>
    phone.evaluate((type) => window.received.filter(([name]) => name === type).length, type);
  const image = () => phone.waitForFunction(() => document.querySelector("#thumbnail").width > 0);
  const scroll = (id) => phone.locator(id).evaluate((el) => el.scrollTop);
  await phone.waitForSelector("#readCommon");
  assert.equal(await phone.isVisible("#showSlide"), false);
  assert.equal(await phone.isVisible("#commonNotes"), false);
  await phone.locator("#notes").evaluate((el) => {
    el.scrollTop = 90;
  });
  await phone.click("#readCommon");
  assert.ok((await phone.textContent("#commonNotes")).includes("private-answer"));
  assert.ok(!(await phone.textContent("#commonNotes")).includes("**"));
  assert.equal(await pc.isVisible("#commonNotes"), false);
  await phone.locator("#commonNotes").evaluate((el) => {
    el.scrollTop = 160;
  });
  await phone.click("#readScript");
  assert.equal(await scroll("#notes"), 90);
  await phone.click("#readCommon");
  await pc.click("#readCommon");
  assert.ok((await pc.textContent("#commonNotes")).includes("private-answer"));
  await click(pc, "start");
  await click(phone, "next");
  await state(pc, "Scene2_Step0");
  await state(phone, "Scene2_Step0");
  const frames = await phone.evaluate(() => window.noteFrames);
  const [, first, full] = frames[0];
  assert.ok(first && full);
  assert.equal(frames.filter(([, id, script]) => id === first && script).length, 1);
  assert.ok(frames.some(([type, id, script]) => type === "update" && id === first && !script));
  assert.ok(frames.some(([, id, script]) => id !== first && script));
  assert.equal(await scroll("#commonNotes"), 160);
  assert.equal(await received("common-notes"), 1);
  await pc.check("#sharePreview");
  await phone.waitForSelector("#showSlide");
  assert.equal(await received("preview-frame"), 0);
  assert.equal(
    await pc.evaluate(() => window.received.some(([k]) => k === "preview-request")),
    false,
  );
  await phone.click("#showSlide");
  await image();
  const thumb = phone.locator("#thumbnail");
  const overview = await thumb.evaluate((el) => el.toDataURL());
  assert.ok(overview.length > 1000);
  assert.equal(await received("preview-frame"), 1);
  await phone.setViewportSize({ width: 568, height: 320 });
  // Hold the replacement at decode, independently of network and CI speed.
  await phone.evaluate(() => {
    const decode = window.createImageBitmap.bind(window);
    window.createImageBitmap = async (...args) => {
      window.createImageBitmap = decode;
      await new Promise((resolve) => {
        window.releasePreview = resolve;
      });
      return decode(...args);
    };
  });
  await click(phone, "next");
  await state(phone, "Scene2_Step1");
  await phone.waitForFunction(
    () => window.releasePreview && document.querySelector("#slideStatus").textContent,
  );
  assert.equal(await thumb.evaluate((el) => el.toDataURL()), overview);
  const status = phone.locator("#slideStatus");
  assert.equal(await status.textContent(), "プレビューを取得中…");
  assert.ok(
    await status.evaluate((el) => {
      const canvas = document.querySelector("#thumbnail");
      const box = el.getBoundingClientRect();
      const slide = canvas.getBoundingClientRect();
      return (
        box.left >= slide.left &&
        box.right <= slide.right &&
        box.top >= slide.top &&
        box.bottom <= slide.bottom &&
        Number(getComputedStyle(el).zIndex) > 0
      );
    }),
  );
  await phone.evaluate(() => window.releasePreview());
  await phone.waitForFunction(() => !document.querySelector("#slideStatus").textContent);
  assert.notEqual(await thumb.evaluate((el) => el.toDataURL()), overview);
  await phone.waitForFunction(
    () => window.received.filter(([k]) => k === "preview-frame").length >= 3,
  );
  await phone.click("#readCommon");
  assert.equal(await thumb.evaluate((el) => el.width), 0);
  assert.equal(await scroll("#commonNotes"), 160);
  await phone.click("#readScript");
  assert.equal(await scroll("#notes"), 0);
  await click(phone, "back");
  const count = await received("preview-frame");
  await phone.waitForTimeout(1150);
  assert.equal(await received("preview-frame"), count);
  await phone.click("#showSlide");
  await image();
  const snapshots = await received("snapshot");
  await phone.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await phone.waitForFunction((n) => window.snap > n, snapshots);
  await image();
  assert.ok(await phone.isVisible("#thumbnail"));
  assert.equal(await received("common-notes"), 1);
  await pc.uncheck("#sharePreview");
  await phone.waitForSelector("#showSlide", { state: "hidden" });
  assert.equal(await thumb.evaluate((el) => el.width), 0);
  assert.ok(await phone.isVisible("#notes"));
  assert.equal(await received("common-notes"), 1);
  assert.ok(wire.every(Buffer.isBuffer));
  for (const secret of ["private-answer", "preview-frame", '"jpeg"', "common-notes"])
    assert.ok(!Buffer.concat(wire).includes(secret));
  await pc.check("#sharePreview");
  await phone.click("#showSlide");
  await image();
  await pc.click("#invite");
  await pc.click("#revoke");
  await phone.waitForFunction(() =>
    document.querySelector("#connection").textContent.includes("失効"),
  );
  assert.equal(await phone.textContent("#commonNotes"), "");
  assert.equal(await thumb.evaluate((el) => el.width), 0);
  assert.ok(await phone.isHidden("#reading"));
  assert.deepEqual(errors, []);
});
