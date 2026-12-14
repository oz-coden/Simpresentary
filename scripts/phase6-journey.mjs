import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { loadDirectory } from "@simpresentary/tools";
import jsQR from "jsqr";
import { serve } from "../packages/tools/present/server.mjs";
import { gui } from "../tests/editor/gui.mjs";
import { instrument } from "../tests/session/instrument.mjs";
import { tls } from "../tests/session/tls.mjs";

test("F01–04 author, revise, inspect, present, disconnect and recover", {
  timeout: 180000,
}, async (t) => {
  const dir = resolve(process.argv[2]);
  mkdirSync(dir, { mode: 0o700 });
  const file = (name) => join(dir, name);
  const write = (name, value) =>
    writeFileSync(file(name), JSON.stringify(value, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  const run = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, args, { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }),
    );
  const cli = (cmd, name, ...args) =>
    run("packages/tools/dist/cli.js", cmd, "--project", file(name), ...args, "--json");
  const source = run("examples/phase6/create.mjs", file("base.json")).hash;
  const note = "非公開メモ6";
  write("patch.json", {
    baseHash: source,
    operations: [
      { op: "set", collection: "notes", id: "intro", value: { id: "intro", script: note } },
    ],
  });
  const patch = ["patch", "base.json", "--patch", file("patch.json")];
  assert.ok(cli(...patch, "--dry-run").valid);
  assert.equal((await loadDirectory(dir, "base.json")).project.hash, source);
  assert.ok(cli(...patch, "--out", file("edited.json")).valid);
  const env = await tls();
  t.after(() => env.dispose());
  if (process.argv.includes("--443")) env.options.port = 443;
  let saved;
  env.options.save = (cp) => {
    write("checkpoint.json", cp);
    saved = cp.snapshot.stateHash;
  };
  const { p, b, hash, idle, edit, click, save, open, submit } = await gui(t, {
    dir,
    name: "edited.json",
    env,
  });
  const patched = await hash();
  assert.notEqual(patched, source);
  await edit("notes", note + "。最初に質問する。");
  const final = await hash();
  assert.notEqual(final, patched);
  for (const [id, expected] of [
    ["undo", patched],
    ["redo", final],
  ]) {
    await p.click("#" + id);
    await idle();
    assert.equal(await hash(), expected);
  }
  const name = "show.json";
  await save(name, true);
  await open(name);
  assert.equal(await hash(), final);
  await p.click("#preview");
  await click("Capture");
  await submit();
  await p.click("#preview");
  await idle();
  const meta = JSON.parse(readFileSync(file("capture.png.json")));
  assert.equal(meta.projectHash, final);
  assert.ok(cli("validate", name).valid);
  assert.ok(
    cli(
      "render",
      name,
      "--width",
      "1280",
      "--height",
      "720",
      "--dpr",
      "1",
      "--out",
      file("compare.png"),
    ).valid,
  );
  const png = readFileSync(file("capture.png"));
  assert.ok(png.equals(readFileSync(file("compare.png"))));
  const plan = ["--plan", "examples/phase6/plan.json"];
  const review = cli("review", name, ...plan);
  assert.ok(review.valid);
  mkdirSync(file("batch"));
  mkdirSync(file("sheet"));
  const batch = cli("batch", name, ...plan, "--out", file("batch"));
  assert.ok(batch.valid);
  const sheet = run(
    "packages/tools/dist/cli.js",
    "contact-sheet",
    "--manifest",
    file("batch/batch.json"),
    "--out",
    file("sheet"),
    "--columns",
    "3",
    "--rows",
    "5",
    "--tile-width",
    "300",
    "--json",
  );
  const tiles = sheet.pages.flatMap((x) => x.tiles);
  assert.equal(tiles.length, 13);
  assert.equal(
    tiles.find((x) => x.id === "switch").sha256,
    tiles.find((x) => x.id === "merge").sha256,
  );
  console.log("Capture and route checks passed");
  await p.click("#live");
  await idle();
  const pc = await b.newPage();
  const state = async (page, id) =>
    page.waitForFunction((id) => document.querySelector("#state")?.textContent === id, id);
  await pc.goto(await p.getAttribute("#fields a", "href"));
  await state(pc, "intro");
  const gate = Promise.withResolvers();
  await pc.context().route(
    "**/app.js",
    async (route) => {
      await gate.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const popup = pc.waitForEvent("popup");
  await pc.click("#open");
  const au = await popup;
  let frames = 0,
    leaks = 0;
  au.on("websocket", (s) =>
    s.on("framereceived", (e) => {
      frames++;
      if (String(e.payload).includes(note)) leaks++;
    }),
  );
  gate.resolve();
  await au.waitForSelector("#wait", { state: "hidden" });
  const take = () => au.evaluate(() => document.querySelector("canvas").toDataURL());
  const first = await take();
  await pc.click("#start");
  await pc.click("#invite");
  await pc.waitForSelector("dialog[open]");
  const [w, data] = await pc.evaluate(() => {
    const c = document.querySelector("#qr");
    return [c.width, [...c.getContext("2d").getImageData(0, 0, c.width, c.width).data]];
  });
  const qr = jsQR(new Uint8ClampedArray(data), w, w);
  assert.ok(qr);
  await pc.click("#close");
  const remote = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await remote.addInitScript(instrument, 0);
  let commands = 0;
  remote.on("websocket", (s) =>
    s.on("framesent", (e) => {
      if (JSON.parse(e.payload).type === "command") commands++;
    }),
  );
  await remote.goto(qr.data);
  await state(remote, "intro");
  assert.ok((await remote.textContent("#notes")).includes(note));
  assert.equal(new URL(remote.url()).protocol, "https:");
  console.log("Remote joined");
  await remote.click("#next");
  await state(pc, "topology");
  await state(remote, "topology");
  const offline = performance.now();
  await remote.context().setOffline(true);
  await remote.evaluate(() => window.wire.close(4009));
  await remote.waitForFunction(() =>
    document.querySelector("#connection").textContent.includes("切断"),
  );
  await pc.click("#next");
  await state(pc, "routing");
  await pc.click("#next");
  await state(pc, "failure");
  await pc.click("#back");
  await state(pc, "routing");
  await sleep(10000);
  assert.ok(await remote.isDisabled("#next"));
  assert.equal(await remote.textContent("#notes"), "");
  const outageMs = performance.now() - offline;
  await remote.context().setOffline(false);
  await remote.waitForSelector("#connection.ok");
  await state(remote, "routing");
  const recoveryMs = performance.now() - offline - outageMs;
  assert.equal(commands, 1);
  assert.notEqual(first, await take());
  await remote.click("#emergency");
  await pc.waitForSelector("#release");
  await pc.click("#save");
  await pc.waitForFunction(() => document.querySelector("#receipt").textContent.includes("保存"));
  assert.ok(saved && frames > 0);
  assert.equal(leaks, 0);
  assert.ok(!(await au.content()).includes(note));
  await p.click("#submit");
  await p.click("#live");
  await idle();
  const checkpoint = JSON.parse(readFileSync(file("checkpoint.json")));
  assert.ok(checkpoint.snapshot.state.epoch > 0);
  const restored = await serve(await loadDirectory(dir, name), { checkpoint });
  try {
    assert.equal(restored.authority.runtime.stateHash(), saved);
    assert.ok(!restored.authority.running);
    await pc.goto(restored.presenter);
    await state(pc, "routing");
    await pc.click("#start");
    await pc.click("#release");
    await pc.click("#pause");
    await pc.click("#next");
    await state(pc, "failure");
  } finally {
    await restored.close();
  }
  write("journey.json", {
    platform: process.platform,
    node: process.version,
    browser: b.version(),
    source,
    patched,
    final,
    logical: meta.logicalHash,
    png: createHash("sha256").update(png).digest("hex"),
    diagnostics: review.diagnostics.map((x) => [x.captureId, x.code, x.objectId]),
    tiles,
    port: env.options.port,
    frames,
    leaks,
    outageMs,
    recoveryMs,
    remoteCommands: commands,
    epoch: checkpoint.snapshot.state.epoch,
    saved,
    recoveredTo: "failure",
  });
});
