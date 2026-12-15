import assert from "node:assert/strict";
import { once } from "node:events";
import { access, readFile, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { openProject } from "@simpresentary/tools";
import { editor } from "../../packages/tools/editor/server.mjs";
import { gui } from "./gui.mjs";

test("E02/E03/E05/E08 · pointer, nested world, DPR, stable group clipboard", async (t) => {
  const { p, idle, hash, click, input, edit, select, save, dir } = await gui(t);
  const canvas = p.locator("canvas"),
    b = await canvas.boundingBox(),
    s = b.width / 1280;
  assert.equal(await canvas.evaluate((c) => c.width), 2560);
  const drag = async (x, y, dx, dy, button = "left") => {
    await p.mouse.move(x, y);
    await p.mouse.down({ button });
    await p.mouse.move(x + dx, y + dy, { steps: 9 });
    await p.mouse.up({ button });
    await idle();
  };
  const initial = await hash();
  await drag(b.x + 250 * s, b.y + 350 * s, 64 * s, 20 * s);
  const moved = await hash();
  assert.notEqual(moved, initial);
  assert.ok(Math.abs(Number(await input("x").inputValue()) - 166.4) < 0.2);
  await p.click("#undo");
  await idle();
  assert.equal(await hash(), initial);
  await p.click("#redo");
  await idle();
  assert.equal(await hash(), moved);
  for (const [tool, prop] of [
    ["scale", "scaleX"],
    ["rotate", "rotationDeg"],
  ]) {
    const h = await p.locator("[data-tool=" + tool + "]").boundingBox();
    const before = await input(prop).inputValue();
    await drag(h.x + h.width / 2, h.y + h.height / 2, -32, -15);
    assert.notEqual(await input(prop).inputValue(), before);
  }
  await p.click("#plus");
  assert.ok((await canvas.boundingBox()).width > b.width);
  await drag(b.x + 20, b.y + 10, 30, 40, "middle");
  assert.ok((await canvas.boundingBox()).y > b.y - 20);
  await p.click("#fit");
  await click("□ 図形");
  await p.locator('[data-object="intro-title"]').click({ modifiers: ["Shift"] });
  await click("グループ");
  await edit("rotationDeg", 90);
  await p.locator("#desk").focus();
  await p.keyboard.press("Control+c");
  await p.keyboard.press("Control+v");
  await idle();
  await save("group");
  const { project } = await openProject(join(dir, "group"));
  const clone = project.definition.objects.find((o) => o.id === "intro-title-copy-1");
  assert.equal(clone.parentId, "group-1-copy-1");
  assert.equal(clone.paint.fontId, "jp");
  await p.click("#undo");
  await idle();
  await p.click("#new");
  await submitNew();
  async function submitNew() {
    await p.click("#submit");
    await idle();
  }
  await p.click('[data-object="intro-paper"]');
  await select("座標系", "world");
  await p.click('[data-object="intro-title"]');
  await select("座標系", "world");
  await click("グループ");
  await edit("scaleX", 2);
  await edit("scaleY", 2);
  await edit("x", -400);
  await edit("y", -300);
  await click("◎ カメラ");
  await edit("zoom", 1.2);
  await p.click('[data-object="intro-title"]');
  const before = Number(await input("x").inputValue());
  await drag(b.x + 300 * s, b.y + 330 * s, 48 * s, 0);
  assert.ok(Math.abs(Number(await input("x").inputValue()) - before - 20) < 0.25);
  await click("動き", "#tabs");
  await click("＋ 追加");
  await select("対象", "camera");
  await select("プリセット", "focus");
  await submitNew();
  await click("start @ start");
  await p.click("#preview");
  await click("＋ 100 ms");
  await p.click("#preview");
  await idle();
});

test("E04/E06/E07 · editable graph, condition, named event, actions, diagnostics and import", async (t) => {
  const { p, click, submit, input, edit, select, idle, hash } = await gui(t);
  await click("＋ 次へ");
  await submit();
  await edit("notes", "まとめの原稿");
  await p.click('[data-state="start"]');
  await click("進行", "#tabs");
  await click("＋ イベント");
  await submit();
  await click("＋ 変数");
  await submit();
  await click("＋ 分岐");
  await select("イベント", "event-1");
  await select("条件の変数", "variable-1");
  await submit();
  await p.locator("#panel").getByText("＋ Action", { exact: true }).first().click();
  await select("オブジェクト", "intro-title");
  await select("属性", "text");
  await input("値（文字はそのまま）").fill("ようこそ");
  await submit();
  await p.click("#preview");
  await click("イベント");
  await select("名前", "event-1");
  await submit();
  assert.match(await p.textContent("#clock"), /state-1/);
  assert.match(await p.textContent("#sequence"), /まとめ/);
  await p.click("#preview");
  await p.click('[data-object="intro-title"]');
  await edit("text", "🪐");
  await p.click("#issues");
  assert.match(await p.textContent("#fields"), /font.glyph/);
  await click("intro-title", "#fields");
  await edit("text", "ようこそ");
  await click("素材", "#tabs");
  const original = await hash();
  await click("＋ ファイルを登録");
  await p
    .locator("input[type=file]")
    .setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
  await submit(false);
  assert.match(await p.textContent("#problem"), /asset.mime/);
  assert.equal(await hash(), original);
  await p.click("#cancel");
  await click("＋ ファイルを登録");
  await p.locator("input[type=file]").setInputFiles({
    name: "x.png",
    mimeType: "image/png",
    buffer: await p.locator("canvas").screenshot(),
  });
  await submit();
  await click("配置");
  await idle();
  assert.notEqual(await hash(), original);
});

test("E09 · unauthorized, stale tab, reload, external conflict, missing assets and recovery", {
  timeout: 90000,
}, async (t) => {
  const { b, p, url, hash, dir, save, edit, input, submit, idle, open } = await gui(t);
  const file = (n) => join(dir, n);
  const res = await fetch(new URL("/command", url), {
    method: "POST",
    signal: AbortSignal.timeout(8000),
  });
  assert.equal(res.status, 403);
  console.log("E09: unauthorized request rejected");
  const second = await b.newPage();
  second.setDefaultTimeout(8000);
  second.on("dialog", (d) => d.accept());
  await second.goto(url);
  await second.waitForSelector("#hash[title]");
  await p.bringToFront();
  await save("first");
  console.log("E09: saved first revision");
  await second.bringToFront();
  await second.click("#tools button");
  await second.waitForSelector("#error");
  assert.match(await second.textContent("#error"), /別のタブ/);
  await second.close();
  await p.bringToFront();
  console.log("E09: stale revision rejected");
  await edit("notes", "復旧のテスト");
  const changed = await hash();
  await p.reload();
  await idle();
  assert.equal(await hash(), changed);
  console.log("E09: recovered after reload");
  const original = await readFile(file("first/project.simpresentary.json"));
  await writeFile(file("first/project.simpresentary.json"), Buffer.of(0xff));
  await p.click("#save");
  await p.waitForSelector("#error");
  assert.match(await p.textContent("#error"), /競合/);
  await assert.rejects(access(file("copy")));
  await save("copy");
  assert.equal((await openProject(file("copy"))).project.hash, changed);
  console.log("E09: preserved draft after external change");
  await writeFile(file("first/project.simpresentary.json"), original);
  await open("first");
  const asset = JSON.parse(original).assets[0].path;
  await writeFile(file("first/" + asset), "bad");
  await p.click("#save");
  await p.waitForSelector("#error");
  assert.match(await p.textContent("#error"), /競合/);
  await assert.rejects(access(file("broken")));
  await save("broken");
  assert.equal((await openProject(file("broken"))).project.hash, await hash());
  assert.equal(String(await readFile(file("first/" + asset))), "bad");
  assert.deepEqual(await readFile(file("first/project.simpresentary.json")), original);
  console.log("E09: original intact after asset failure");
});

test("E10 · complete log, Snapshot, historical throughRoot, invalidation and logical frame", async (t) => {
  const { p, dir, click, submit, select, input, save } = await gui(t);
  await save("baseline");
  const { project } = await openProject(join(dir, "baseline"));
  const { createRuntime } = await import("@simpresentary/core");
  const runtime = createRuntime(project, { seed: 77 });
  runtime.dispatch({ timeUs: 0, rootSeq: 1, type: "pause-content", payload: {} });
  runtime.advanceTo(100000);
  await writeFile(join(dir, "trace.json"), JSON.stringify(runtime.exportLog()));
  await writeFile(join(dir, "snap.json"), JSON.stringify(runtime.snapshot()));
  await p.click("#preview");
  for (const [kind, file] of [
    ["log", "trace.json"],
    ["snapshot", "snap.json"],
  ]) {
    await click("起点と経路を編集");
    await select("起点", kind);
    await input("起点ファイル（作業フォルダー）").fill(file);
    await p.locator('dialog [name="Session T (ms)"]').fill("100");
    await input("Log の throughRoot").fill(kind === "log" ? "1" : "");
    await submit();
    assert.match(await p.textContent("#clock"), /root 1.*T 0.100 s.*C 0.000 s/);
  }
  await input("論理画面のみ").check();
  await click("Capture");
  await submit();
  const meta = JSON.parse(await readFile(join(dir, "capture.png.json"), "utf8"));
  assert.equal(meta.logicalOnly, true);
  assert.equal(meta.logicalHash, runtime.stateHash());
  await writeFile(join(dir, "snap.json"), "{}");
  await click("Capture");
  await input("ファイル名").fill("again.png");
  await submit(false);
  assert.match(await p.textContent("#problem"), /route.conflict/);
  await assert.rejects(access(join(dir, "again.png")));
});

test("E09 · shutdown releases an incomplete loopback request", { timeout: 8000 }, async (t) => {
  const app = await editor({ dir: process.cwd() });
  const socket = connect(Number(new URL(app.url).port), "127.0.0.1");
  t.after(() => socket.destroy());
  await once(socket, "connect");
  await new Promise((resolve, reject) =>
    socket.write("GET / HTTP/1.1\r\nHost: ", (e) => (e ? reject(e) : resolve())),
  );
  const closed = new Promise((resolve, reject) => {
    socket.on("error", (e) => {
      if (e.code !== "ECONNRESET") reject(e);
    });
    socket.once("close", resolve);
  });
  await app.close();
  await closed;
});
