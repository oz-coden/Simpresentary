import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createRuntime } from "@simpresentary/core";
import { openProject } from "@simpresentary/tools";
import { workspace } from "../../packages/tools/editor/workspace.mjs";
import { gui } from "./gui.mjs";

// Delay only delivery: the server has already committed the first edit.
async function hold(p) {
  const arrived = Promise.withResolvers(),
    release = Promise.withResolvers();
  await p.route(
    "**/command",
    async (route) => {
      const response = await route.fetch();
      arrived.resolve();
      await release.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  return { arrived: arrived.promise, release: release.resolve };
}

test("E09/E12 · rejected tab keeps its draft across panels without resubmission", async (t) => {
  const { b, p, edit, url, hash } = await gui(t);
  const stale = await b.newPage();
  stale.setDefaultTimeout(8000);
  await stale.goto(url);
  await stale.waitForSelector("#hash[title]");
  await p.bringToFront();
  await edit("notes", "採用済み");
  const winner = await hash();
  await stale.bringToFront();
  let posted = 0;
  stale.on("request", (r) => {
    if (r.method() === "POST") posted++;
  });
  const notes = stale.locator('[name="notes"]');
  await notes.fill("競合した下書き");
  await stale.click("#preview");
  await stale.waitForSelector("#error");
  assert.equal(await notes.inputValue(), "競合した下書き");
  assert.equal(await stale.locator("#play").count(), 0);
  for (const name of ["補足", "原稿"])
    await stale.getByRole("button", { name, exact: true }).click();
  assert.equal(await notes.inputValue(), "競合した下書き");
  await stale.click("#drafts");
  assert.equal(await stale.locator("dialog textarea").inputValue(), "競合した下書き");
  await stale.click("#cancel");
  assert.equal(posted, 1);
  await notes.fill("回収後の手直し");
  await notes.blur();
  await stale.waitForSelector('body[data-busy="false"]');
  assert.equal(await notes.inputValue(), "回収後の手直し");
  assert.equal(posted, 2);
  await stale.click("#drafts");
  await stale.click("#submit");
  await stale.reload();
  await stale.waitForSelector("#hash[title]");
  assert.equal(await notes.inputValue(), "採用済み");
  assert.equal(await stale.getAttribute("#hash", "title"), winner);
});

test("E09 · pending input, composition and sequential Ctrl+S use fresh fields", async (t) => {
  const { p, input, dir, idle, submit, hash } = await gui(t);
  await p.click("[data-object=intro-title]");
  const title = input("text"),
    notes = input("notes");
  const first = await hold(p);
  await title.fill("ABC");
  await title.blur();
  await first.arrived;
  await notes.focus();
  await notes.dispatchEvent("compositionstart");
  await notes.fill("変換中");
  const node = await notes.elementHandle();
  first.release();
  await idle();
  assert.equal(await node.evaluate((c) => c.isConnected && c === document.activeElement), true);
  await notes.dispatchEvent("compositionend");
  await notes.fill("確定後");
  await notes.blur();
  await idle();
  assert.equal(await notes.inputValue(), "確定後");
  const second = await hold(p);
  await title.fill("DEF");
  await title.blur();
  await second.arrived;
  await notes.fill("同時に保存");
  await notes.press("Control+s");
  assert.equal(await p.locator("dialog").isVisible(), false);
  second.release();
  await p.waitForSelector("dialog[open]");
  await input("新しいフォルダー名").fill("both");
  await submit();
  const { project } = await openProject(join(dir, "both"));
  assert.equal(project.hash, await hash());
  assert.equal(project.definition.objects.find((o) => o.id === "intro-title").base.text, "DEF");
  assert.equal(project.definition.notes[0].script, "同時に保存");
});

test("E09/E10 · a previous acknowledgement cannot consume newer input or roll back the view", async (t) => {
  const { p, input, hash, idle, edit } = await gui(t);
  const gate = await hold(p),
    notes = input("notes");
  await notes.fill("原稿1");
  await notes.blur();
  await gate.arrived;
  await notes.fill("原稿2");
  await notes.blur();
  gate.release();
  await p.waitForSelector("#drafts", { state: "hidden" });
  await idle();
  assert.equal(await notes.inputValue(), "原稿2");
  await p.reload();
  await idle();
  assert.equal(await notes.inputValue(), "原稿2");
  const response = p.waitForResponse("**/command");
  await edit("notes", "原稿3");
  const stale = await (await response).json();
  await edit("notes", "原稿4");
  const latest = await hash();
  await p.route("**/command", (r) => r.fulfill({ json: stale }), { times: 1 });
  await notes.fill("原稿5");
  await p.click("#preview");
  await p.waitForSelector("#error");
  assert.match(await p.textContent("#error"), /版/);
  assert.equal(await hash(), latest);
  assert.equal(await notes.inputValue(), "原稿5");
  assert.equal(await p.locator("#play").count(), 0);
});

test("E10 · direct Preview waits for blur and matches Capture RGBA and hash", async (t) => {
  const { p, input, dir, hash, click, submit, idle } = await gui(t);
  const gate = await hold(p);
  const canvas = () => p.locator("canvas").evaluate((c) => c.toDataURL());
  const initial = await canvas();
  await p.click("[data-object=intro-title]");
  await input("text").fill("ABC");
  await p.click("#preview");
  await gate.arrived;
  assert.equal(await p.locator("#play").count(), 0);
  await p.click("#preview");
  gate.release();
  await idle();
  await p.waitForSelector("#play");
  const first = await canvas(),
    version = await hash();
  assert.ok(first !== initial);
  await click("Capture");
  await input("DPR").fill("2");
  await submit();
  const meta = JSON.parse(await readFile(join(dir, "capture.png.json")));
  assert.equal(meta.projectHash, version);
  assert.equal(meta.sessionUs, 0);
  const png = await readFile(join(dir, "capture.png"), "base64");
  const same = await p.evaluate(async (src) => {
    const image = new Image();
    image.src = "data:image/png;base64," + src;
    await image.decode();
    const c = document.querySelector("canvas"),
      copy = document.createElement("canvas");
    copy.width = image.width;
    copy.height = image.height;
    copy.getContext("2d").drawImage(image, 0, 0);
    const pixels = (x) => x.getContext("2d").getImageData(0, 0, x.width, x.height).data;
    const a = pixels(c),
      b = pixels(copy);
    return c.width === copy.width && c.height === copy.height && a.every((v, i) => v === b[i]);
  }, png);
  assert.ok(same);
  await p.click("#preview");
  await p.click("#preview");
  await idle();
  assert.ok((await canvas()) === first);
  assert.equal(await hash(), version);
});

test("E10 · throughRoot stops before next dispatch and at end, invalid seek stops playback", async (t) => {
  const { p, dir, click, input, select, submit, open, idle } = await gui(t);
  await cp("examples/phase5", join(dir, "project"), { recursive: true });
  await open("project");
  const { project } = await openProject(join(dir, "project"));
  const r = createRuntime(project, { seed: 1 });
  r.advanceTo(25000);
  r.dispatch({ timeUs: 100000, rootSeq: 1, type: "next", payload: {} });
  r.advanceTo(200000);
  await writeFile(join(dir, "log.json"), JSON.stringify(r.exportLog()));
  await p.click("#preview");
  for (const root of [0, 1]) {
    await click("起点と経路を編集");
    await select("起点", "log");
    await input("起点ファイル（作業フォルダー）").fill("log.json");
    await input("Log の throughRoot").fill(String(root));
    await submit();
    await p.click("#play");
    await p.waitForFunction(() => document.querySelector("#play").textContent === "▶");
    await idle();
    assert.equal(await p.locator("#strip input").inputValue(), String(100 * (root + 1)));
    assert.match(await p.textContent("#clock"), new RegExp("root " + root));
    await click("Capture");
    await input("ファイル名").fill(root + ".png");
    await submit();
    const meta = JSON.parse(await readFile(join(dir, root + ".png.json")));
    assert.equal(meta.throughRoot, root);
    assert.equal(meta.rootSeq, root);
    assert.equal(meta.sessionUs, 100000 * (root + 1));
    if (root) assert.equal(meta.logicalHash, r.stateHash());
  }
  await click("↺ 初期化");
  await p.click("#play");
  await p.locator("#strip input").fill("-1");
  await p.locator("#strip input").blur();
  await p.waitForSelector("#error");
  assert.equal(await p.textContent("#play"), "▶");
  assert.match(await p.textContent("#clock"), /T 0.000 s/);
  assert.equal(await p.locator("#strip input").inputValue(), "0");
});

test("E10 · scheduled transitions change presenter notes while running", async (t) => {
  const dir = "examples";
  const { p, patch, hash, idle } = await gui(t, { dir, name: "phase5" });
  const s = (await openProject(join(dir, "phase5"))).project.definition.states.find(
    (s) => s.id === "start",
  );
  const timer = {
    op: "schedule",
    id: "timer",
    delayUs: 150000,
    scope: "Session",
    domain: "content",
    event: { type: "answer", payload: {} },
  };
  await patch({
    baseHash: await hash(),
    operations: [{ collection: "states", id: s.id, op: "set", value: { ...s, entry: [timer] } }],
  });
  await p.click("#preview");
  await p.click("#play");
  await p.waitForFunction(() => document.querySelector("#clock").textContent.includes("answer"));
  assert.equal(await p.textContent("#play"), "Ⅱ");
  assert.match(await p.textContent("#sequence"), /直近の操作/);
  assert.ok(Number(await p.locator("#strip input").inputValue()) >= 150);
  await p.click("#play");
  await idle();
  assert.match(await p.textContent("#sequence"), /直近の操作/);
});

test("E12 · close drains admitted start, rejects new commands and closes on checkpoint error", {
  timeout: 90000,
}, async () => {
  for (let i = 0; i < 3; i++) {
    const w = await workspace({ dir: process.cwd() });
    const start = w.command({ op: "start", version: 0 });
    const closed = w.close();
    assert.equal(w.close(), closed);
    await assert.rejects(w.command({ op: "start", version: 0 }), /editor.closed/);
    await assert.rejects(start, /editor.closed/);
    await closed;
  }
  let count = 0;
  const w = await workspace({
    dir: process.cwd(),
    presentation: {
      save() {
        throw Error("save failed");
      },
      onClose() {
        count++;
      },
    },
  });
  await assert.rejects(
    w.command({ op: "capture", version: 0, projectHash: "stale" }),
    /editor.revision/,
  );
  const live = await w.command({ op: "start", version: 0 });
  await assert.rejects(w.close(), /save failed/);
  assert.equal(count, 1);
  await assert.rejects(
    fetch(new URL(live.presenter).origin, { signal: AbortSignal.timeout(3000) }),
  );
});

test("E09 · busy response keeps the field editable and does not retry on focus", async (t) => {
  const { p, hash, input, idle, edit } = await gui(t);
  const initial = await hash();
  await p.route("**/command", (r) => r.fulfill({ status: 409 }), { times: 1 });
  const notes = input("notes");
  await notes.fill("保留");
  await notes.blur();
  await p.waitForSelector("#error");
  assert.match(await p.textContent("#error"), /処理中/);
  await notes.focus();
  await notes.blur();
  await idle(false);
  assert.equal(await hash(), initial);
  assert.equal(await notes.inputValue(), "保留");
  await edit("notes", "訂正");
  assert.notEqual(await hash(), initial);
  assert.equal(await p.locator("#drafts").isVisible(), false);
});

test("Ctrl+S replaces only the current project, Ctrl+Shift+S switches destination and backup recovery waits for save", async (t) => {
  const { p, input, submit, dir, edit, idle, hash } = await gui(t);
  const read = async (name) => (await openProject(join(dir, name))).project.hash;
  const initial = await hash();
  await p.keyboard.press("Control+s");
  await input("新しいフォルダー名").fill("first");
  await submit();
  await edit("notes", "変更");
  const changed = await hash();
  await p.keyboard.press("Control+s");
  await idle();
  assert.equal(await p.locator("dialog").isVisible(), false);
  assert.equal(await read("first"), changed);
  await p.click("#recover");
  await input("復旧元").selectOption("直前のバックアップ");
  await submit();
  assert.equal(await hash(), initial);
  assert.equal(await read("first"), changed);
  await p.keyboard.press("Control+Shift+s");
  await input("新しいフォルダー名").fill("second");
  await submit();
  assert.equal(await read("second"), initial);
  await edit("notes", "別の変更");
  await p.click("#save");
  await idle();
  assert.equal(await read("first"), changed);
  assert.equal(await read("second"), await hash());
});
