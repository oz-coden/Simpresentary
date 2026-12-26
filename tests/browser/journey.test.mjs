import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launchBrowser, loadDirectory, openRenderer, saveProject } from "@simpresentary/tools";
import { editor } from "../../packages/tools/editor/server.mjs";

const bundle = await loadDirectory("examples/network");
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), "scene-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function studioSource(page) {
  await page.click("#menu summary");
  await page.click("#source");
  await page.waitForSelector("#code[open]");
  const d = JSON.parse(await page.inputValue("#json"));
  await page.click("#closeCode");
  return d;
}
test("all sample frames differ, repeat captures match and advancing packets move", async (t) => {
  const options = { width: 960, height: 540, dpr: 1 };
  const r = await openRenderer(bundle, options);
  t.after(() => r.close());
  const capture = async (scene, step, elapsedUs = 2360000) =>
    (await r.capture({ scene, step, elapsedUs, options })).png;
  const images = new Set();
  for (const [scene, s] of bundle.project.definition.scenes.entries()) {
    for (let i = 0; i <= s.steps.length; i++) {
      const data = await capture(scene, i);
      assert.ok(data.length > 10000);
      images.add(data.toString("base64"));
    }
  }
  assert.equal(images.size, 7);
  const a = await capture(1, 1);
  assert.ok(!a.equals(await capture(1, 1, 2460000)));
  assert.ok(a.equals(await capture(1, 1, 2760000)));
  await capture(1, 3);
  assert.ok(a.equals(await capture(1, 1)));
});
test("Studio validates edits, saves JSON, reloads, previews and opens synchronized displays", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck", presentation: { save() {} } });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  await p.click("#menu summary");
  await p.click("#source");
  const raw = await p.inputValue("#json");
  await p.fill("#json", "{");
  await p.click("#apply");
  await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  assert.equal(await p.inputValue("#json"), "{");
  const doc = JSON.parse(raw);
  doc.scenes[0].notes = "";
  doc.scenes[1].id = "none";
  doc.scenes[1].notes = `private rehearsal **key**\n---${"\nline".repeat(80)}`;
  await p.fill("#json", JSON.stringify(doc));
  await p.press("#json", "Control+s");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  assert.equal(
    (await loadDirectory(join(dir, "deck"))).project.definition.scenes[1].notes,
    doc.scenes[1].notes,
  );
  await p.reload();
  await p.waitForSelector("#position:not(:empty)");
  await p.click("#next");
  await p.waitForFunction(() =>
    document.querySelector("#notes").textContent.startsWith("private rehearsal"),
  );
  const popup = p.context().waitForEvent("page");
  await p.click("#start");
  const pc = await popup;
  await pc.waitForSelector("#connection.ok");
  const opened = p.context().waitForEvent("page");
  await pc.click("#open");
  const viewer = await opened;
  await viewer.waitForSelector("#wait", { state: "hidden" });
  await pc.click("#start");
  for (const [key, id] of [
    ["ArrowRight", "Scene2_Step0"],
    ["ArrowRight", "Scene2_Step1"],
    ["ArrowRight", "Scene2_Step2"],
    ["ArrowLeft", "Scene2_Step1"],
    ["ArrowLeft", "Scene2_Step0"],
    ["ArrowLeft", "Scene1_Step0"],
  ]) {
    await pc.waitForSelector("#next:enabled");
    await pc.keyboard.press(key);
    await pc.waitForFunction((id) => document.querySelector("#state").textContent === id, id);
    const notes = pc.locator("#notes");
    if (id === "Scene2_Step0") {
      assert.ok((await notes.textContent()).startsWith("private rehearsal"));
      await notes.evaluate((el) => {
        el.scrollTop = 100;
      });
    } else if (id === "Scene2_Step1") {
      assert.equal(await notes.evaluate((el) => el.scrollTop), 100);
      assert.equal(await notes.locator("hr.current").count(), 1);
      assert.equal(await pc.isVisible("#cue"), true);
      assert.match(await pc.textContent("#visual"), /Scene 2\/3.*Step 1\/4/);
      assert.ok((await notes.textContent()).startsWith("private rehearsal key"));
    } else if (id === "Scene1_Step0") {
      assert.equal(await notes.textContent(), "原稿なし");
    }
  }
  await viewer.waitForFunction(() =>
    document.querySelector("#semantics").textContent.includes("When a link"),
  );
  assert.ok(!(await viewer.content()).includes("private rehearsal"));
  assert.deepEqual(errors, []);
});
test("CLI capture cannot overwrite a PNG or its metadata", async (t) => {
  const dir = await temp(t),
    file = join(dir, "frame.png");
  const run = () =>
    execFileSync(
      process.execPath,
      [
        "packages/tools/dist/cli.js",
        "capture",
        "--project",
        "examples/network",
        "--scene",
        "2",
        "--step",
        "3",
        "--ms",
        "2360",
        "--out",
        file,
      ],
      { stdio: "pipe" },
    );
  await writeFile(`${file}.json`, "reserved");
  assert.throws(run);
  await assert.rejects(readFile(file), { code: "ENOENT" });
  assert.equal(await readFile(`${file}.json`, "utf8"), "reserved");
  await rm(`${file}.json`);
  run();
  const first = await readFile(file);
  assert.equal(first.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(JSON.parse(await readFile(`${file}.json`, "utf8")).elapsedUs, 2360000);
  assert.throws(run);
  assert.ok(first.equals(await readFile(file)));
});

test("Studio edits a slide on canvas, navigates and persists a scene without JSON input", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const revision = async (action) => {
    const response = p.waitForResponse((r) => r.url().endsWith("/command"));
    await action();
    const r = await response;
    assert.equal(r.ok(), true, await r.text());
    await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  };
  const click = (selector) => revision(() => p.click(selector));
  const key = (code) => revision(() => p.keyboard.press(code));
  await click("#addScene");
  await click('[data-add="rect"]');
  const x = () => p.getByLabel("X", { exact: true }).inputValue();
  const initialX = Number(await x());
  const box = await p.locator("#overlay").boundingBox();
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  const z = Math.min((box.width - 48) / 1600, (box.height - 48) / 900);
  await p.mouse.move(cx + 110 * z, cy + 60 * z);
  await p.mouse.down();
  await p.mouse.move(cx + 165 * z, cy + 90 * z, { steps: 4 });
  await revision(() => p.mouse.up());
  assert.ok(Number(await p.getByLabel("拡大率").inputValue()) > 1.3);
  await click("#undo");
  await p.click('[data-object="rect1"]');
  await p.mouse.move(cx, cy - 60 * z - 22);
  await p.mouse.down();
  await p.mouse.move(cx + 60 * z + 22, cy, { steps: 5 });
  await revision(() => p.mouse.up());
  assert.ok(Math.abs(Number(await p.getByLabel("回転 °").inputValue()) - 90) < 5);
  await click("#undo");
  await p.click('[data-object="rect1"]');
  await p.mouse.move(cx, cy);
  await p.mouse.down();
  await p.mouse.move(cx + 56, cy + 28, { steps: 6 });
  await revision(() => p.mouse.up());
  const after = Number(await x());
  assert.ok(after > initialX);
  await click("#undo");
  await p.click('[data-object="rect1"]');
  assert.equal(Number(await x()), initialX);
  await click("#redo");
  await p.click('[data-object="rect1"]');
  assert.equal(Number(await x()), after);
  await click('[data-add="text"]');
  await p.mouse.dblclick(cx - 20, cy);
  await p.fill("#inline", "発表の見出し");
  await key("Enter");
  await p.click('[data-object="rect1"]', { modifiers: ["Shift"] });
  await key("Control+g");
  assert.equal(await p.locator("#objects button").count(), 1);
  await p.keyboard.press("Control+c");
  await key("Control+v");
  assert.equal(await p.locator("#objects button").count(), 2);
  await key("Control+Shift+g");
  assert.equal(await p.locator("#objects button").count(), 3);
  await click("#layers input");
  await click("#addStep");
  await click("#addStep");
  await click("#stepActions button:nth-child(1)");
  assert.match(await p.textContent("#position"), /Step 1/);
  await p.click("#editBase");
  await p.fill("#notes", "非公開のメモ");
  await p.keyboard.press("Control+s");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  await p.reload();
  await p.waitForSelector("#position:not(:empty)");
  await p.click("#scenes button:nth-child(2)");
  assert.equal(await p.inputValue("#notes"), "非公開のメモ");
  const s = (await loadDirectory(join(dir, "deck"))).project.definition.scenes[1];
  assert.equal(s.steps.length, 2);
  assert.equal(s.layers[0].visible, false);
  assert.equal(s.objects.filter((o) => o.text === "発表の見出し").length, 2);
  assert.deepEqual(errors, []);
});

test("a rejected property edit prevents the queued Ctrl+S from saving stale data", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(4000);
  const actions = [];
  p.on("request", (r) => {
    if (r.url().endsWith("/command")) actions.push(r.postDataJSON().op);
  });
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const id = p.getByLabel("シーン ID");
  await id.fill("invalid/id");
  const rejected = p.waitForResponse((r) => r.url().endsWith("/command") && r.status() === 400);
  await id.press("Control+s");
  await rejected;
  await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  await p.waitForLoadState("networkidle");
  assert.deepEqual(actions, ["read", "edit"]);
  assert.ok(await p.locator("output.error").count());
});

test("Studio home opens an unsaved sample, remembers a copy and clears the registration field", async (t) => {
  const { recentProjects } = await import("../../packages/tools/editor/launch.mjs");
  const { relayPreferences } = await import("../../packages/tools/present/preferences.mjs");
  const dir = await temp(t),
    home = await temp(t);
  const app = await editor({
    dir,
    launcher: { home: true, recent: recentProjects(dir, home) },
    preferences: relayPreferences({ home, env: {} }),
  });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(18000);
  await p.emulateMedia({ colorScheme: "dark" });
  await p.goto(app.url);
  await p.click("#setup");
  await p.fill("#origin", "https://remote.example.org");
  const key = "x".repeat(43);
  await p.fill("#secret", key);
  await p.click("#setRelay");
  await p.waitForSelector("#preferences", { state: "hidden" });
  assert.equal(await p.inputValue("#secret"), "");
  assert.ok(!(await p.inputValue("#json")).includes(key));
  await p.click("#example");
  await p.waitForSelector("#home", { state: "hidden" });
  assert.equal(await p.locator("#scenes button").count(), 3);
  p.once("dialog", (d) => d.accept("演習"));
  await p.click("#save");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  const saved = await loadDirectory(join(dir, "演習"));
  assert.equal(saved.project.hash, bundle.project.hash);
  await p.reload();
  await p.click("#browse");
  await p.fill("#pickFilter", "absent");
  await p.waitForSelector("#pickStatus:not(:empty)");
  await p.fill("#pickFilter", "演");
  await p.click("#pickList button");
  await p.waitForSelector("#picker", { state: "hidden" });
  await p.click("#menu summary");
  await p.click("#open");
  await p.waitForSelector("#pickList button");
  await p.keyboard.press("Escape");
  await p.reload();
  await p.click("#recent button");
  await p.waitForSelector("#home", { state: "hidden" });
  assert.equal(await p.textContent("#name"), "演習");
  await p.click("#remoteButton");
  assert.equal(await p.inputValue("#origin"), "https://remote.example.org");
  assert.equal(await p.inputValue("#secret"), "");
  p.once("dialog", (d) => d.accept());
  await p.click("#clearRelay");
  await p.waitForSelector("#preferences", { state: "hidden" });
  assert.equal((await relayPreferences({ home, env: {} }).read()).config, undefined);
});
test("motion timeline creates keys, camera views and packet clones", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const revision = async (action) => {
    const response = p.waitForResponse((r) => r.url().endsWith("/command"));
    await action();
    const r = await response;
    assert.equal(r.ok(), true, await r.text());
    await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  };
  const click = (selector) => revision(() => p.click(selector));
  await click("#addScene");
  await click('[data-add="rect"]');
  await click('[data-add="ellipse"]');
  await click("#addStep");
  await p.click("#motionToggle");
  assert.equal(await p.isVisible("#props"), false);
  const add = () => click('#motionProps button:has-text("＋ 演出")');
  const slider = await p.getByLabel("再生位置", { exact: true }).elementHandle();
  await add();
  assert.ok(await slider.evaluate((el) => el.isConnected));
  await p.getByLabel("時刻 ms").fill("300.1234");
  await p.getByLabel("時刻 ms").press("Enter");
  await p.getByLabel("時刻 ms").blur();
  await click('#motionProps button:has-text("＋ キー")');
  await p.getByLabel("時刻 ms").fill("450");
  await p.getByLabel("時刻 ms").blur();
  await p.getByLabel("自動キー").selectOption("on");
  await revision(async () => {
    const x = p.locator("#motionProps").getByLabel("X", { exact: true });
    await x.fill("987");
    await x.blur();
  });
  await p.locator("#motionProps select").first().selectOption({ index: 2 });
  await p.getByLabel("演出の種類").selectOption("clone");
  await add();
  await p.locator("#motionProps select").first().selectOption("camera");
  await add();
  p.once("dialog", (d) => d.accept("Overview"));
  await click('#motionProps button:has-text("終点を登録")');
  await click("#save");
  const s = JSON.parse(await readFile(join(dir, "deck", "project.simpresentary.json"), "utf8"))
    .scenes[1];
  assert.equal(s.views[0].name, "Overview");
  const [a, batch, cam] = s.steps[0].animations;
  assert.equal(a.keyframes[0].atMs, 300);
  assert.equal(a.keyframes[1].atMs, 450);
  assert.equal(a.keyframes[1].to.x, 987);
  assert.equal(batch.cloneEveryMs, 400);
  assert.equal(cam.start, "with");
  p.once("dialog", (d) => d.accept());
  await click('#stepActions button:has-text("削除")');
  const updated = (await studioSource(p)).scenes[1];
  assert.equal(updated.steps.length, 0);
  assert.equal(updated.objects.find((o) => o.id === batch.target).template, undefined);
  assert.deepEqual(errors, []);
});
test("Studio renders constrained markup without executing input, saves the source and captures math", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const raw = [
    "# Heading",
    "**bold** and *italic* <color #ff0000>red</color>",
    "<hr>",
    "$\\frac{x^2}{2}$",
    "```js",
    "const answer = 42; // **literal**",
    "```",
    "| Name | Value |",
    "| --- | --- |",
    "| A | 1 |",
    '<img src=x onerror="alert(1)">',
  ].join("\n");
  await p.fill("#notes", raw);
  await p.click("#noteToggle");
  const preview = p.locator("#notePreview");
  await preview.waitFor();
  assert.equal(await preview.locator("math mfrac").count(), 1);
  assert.equal(await preview.locator("hr").count(), 1);
  assert.equal(await preview.locator("td").count(), 2);
  assert.equal(await preview.locator("img,script").count(), 0);
  assert.match(await preview.textContent(), /bold and italic red/);
  assert.match(await preview.textContent(), /\*\*literal\*\*/);
  assert.equal(
    await preview
      .locator("code")
      .first()
      .evaluate((e) => e.style.color !== ""),
    true,
  );
  await p.click("#noteToggle");
  assert.equal(await p.inputValue("#notes"), raw);
  const saveResponse = p.waitForResponse(
    (r) => r.url().endsWith("/command") && r.request().postDataJSON().op === "save",
  );
  await p.click("#save");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  assert.ok((await saveResponse).ok());
  const saved = await loadDirectory(join(dir, "deck"));
  assert.equal(saved.project.definition.scenes[0].notes, raw);
  const options = { width: 640, height: 360, dpr: 1 };
  const source = saved.project.definition.scenes[0].objects.find((o) => o.kind === "text");
  source.text = "$\\frac{x^2}{2}$";
  const r = await openRenderer(saved, options);
  t.after(() => r.close());
  const capture = async () => (await r.capture({ scene: 0, step: 0, elapsedUs: 0, options })).png;
  const first = await capture();
  assert.ok(first.length > 1000);
  assert.ok(first.equals(await capture()));
  assert.deepEqual(errors, []);
});
test("Studio connects two shapes and preserves individual style overrides", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const revision = async (action) => {
    const response = p.waitForResponse((r) => r.url().endsWith("/command"));
    await action();
    const r = await response;
    assert.equal(r.ok(), true, await r.text());
    await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  };
  const click = (selector) => revision(() => p.click(selector));
  await click("#addScene");
  await click('[data-add="rect"]');
  await click('[data-add="ellipse"]');
  const change = async (label, value) =>
    revision(async () => {
      const input = p.getByLabel(label, { exact: true });
      await input.fill(value);
      await input.blur();
    });
  await change("X", "1100");
  await p.click('[data-object="rect1"]', { modifiers: ["Shift"] });
  p.once("dialog", (d) => d.accept("networkNode"));
  await click('#props button:has-text("選択から作成")');
  await change("共有の塗り", "#0088aa");
  await click('#props button:has-text("コネクターで接続")');
  await revision(() => p.getByLabel("線の種類").selectOption("曲線"));
  await change("曲げ幅", "80");
  await p.click("#position");
  await p.keyboard.press("Control+a");
  await revision(() => p.keyboard.press("ArrowRight"));
  assert.equal((await studioSource(p)).scenes[1].objects.find((o) => o.id === "ellipse1").x, 1101);
  await p.click('[data-object="rect1"]');
  await change("塗り", "#aa1122");
  await change("共有の塗り", "#12aabb");
  await click("#save");
  const d = (await loadDirectory(join(dir, "deck"))).project.definition;
  const [link, rect, ellipse] = d.scenes[1].objects;
  assert.equal(link.connection.route, "curve");
  assert.equal(link.connection.bend, 80);
  assert.equal(rect.fill, "#aa1122");
  assert.equal(ellipse.fill, undefined);
  assert.equal(ellipse.style, "networkNode");
  assert.equal(d.styles.find((s) => s.id === "networkNode").fill, "#12aabb");
  p.once("dialog", (d) => d.accept());
  await click('#props button:has-text("スタイルを削除")');
  await click("#save");
  const after = (await loadDirectory(join(dir, "deck"))).project.definition;
  assert.equal(after.scenes[1].objects[1].fill, "#aa1122");
  assert.equal(after.scenes[1].objects[2].fill, "#12aabb");
  assert.equal(after.scenes[1].objects[2].style, undefined);
  assert.ok(!after.styles.some((x) => x.id === "networkNode"));
  assert.deepEqual(errors, []);
});

test("Studio native picker keeps edits on cancel and opens a selected bundle in place", async (t) => {
  const { recentProjects } = await import("../../packages/tools/editor/launch.mjs");
  const dir = await temp(t),
    external = await temp(t),
    home = await temp(t);
  const target = join(external, "資料 1");
  await saveProject(bundle, target);
  await saveProject(bundle, join(dir, "資料 1"));
  const choices = [null, join(target, "other.json"), join(target, "project.simpresentary.json")];
  const recentFor = (folder) => recentProjects(folder, home);
  const app = await editor({
    dir,
    launcher: { home: true, recent: recentFor(dir), recentFor, pick: async () => choices.shift() },
  });
  const b = await launchBrowser();
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(app.url);
    await p.click("#nativeOpen");
    await p.waitForSelector("#waitingPick", { state: "hidden" });
    assert.ok(await p.isVisible("#home"));
    await p.click("#nativeOpen");
    await p.waitForFunction(() =>
      document.querySelector("#homeStatus").textContent.includes("project.simpresentary.json"),
    );
    await p.keyboard.press("Control+o");
    await p.waitForSelector("#home", { state: "hidden" });
    assert.equal(await p.textContent("#name"), "資料 1");
    await p.fill("#notes", "changed");
    await p.locator("#notes").blur();
    await p.waitForFunction(() => document.querySelector("#name").textContent.endsWith("*"));
    p.once("dialog", (d) => d.accept());
    await p.keyboard.press("Control+o");
    await p.waitForSelector("#waitingPick", { state: "hidden" });
    assert.equal(await p.inputValue("#notes"), "changed");
    choices.push(join(dir, "missing", "project.simpresentary.json"));
    p.once("dialog", (d) => d.accept());
    const missing = p.waitForResponse((r) => r.url().endsWith("/command") && r.status() === 400);
    await p.keyboard.press("Control+o");
    await missing;
    await p.waitForSelector("#waitingPick", { state: "hidden" });
    assert.equal(await p.inputValue("#notes"), "changed");
    await p.click("#save");
    await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
    assert.equal((await loadDirectory(target)).project.definition.scenes[0].notes, "changed");
    assert.equal((await loadDirectory(join(dir, "資料 1"))).project.hash, bundle.project.hash);
    const id = p.getByLabel("シーン ID");
    await id.fill("invalid/id");
    const failed = p.waitForResponse((r) => r.url().endsWith("/command") && r.status() === 400);
    await id.press("Control+o");
    await failed;
    await p.waitForSelector("output.error");
    await p.waitForSelector("#waitingPick", { state: "hidden", timeout: 2000 });
    assert.equal(await p.inputValue("#notes"), "changed");
    assert.deepEqual(await recentFor(external).list(), ["資料 1"]);
  } finally {
    await b.close();
    await app.close();
  }
});

test("Studio rejects missing credentials, accepts the original URL in the same tab and reports empty responses", async (t) => {
  const dir = await temp(t);
  const app = await editor({ dir });
  const b = await launchBrowser();
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(5000);
    await p.goto(new URL(app.url).origin);
    await p.waitForSelector("#startup[open]");
    assert.match(await p.textContent("#startupMessage"), /編集 URL.*403/);
    await p.goto(app.url);
    await p.waitForSelector("#position:not(:empty)");
    assert.equal(new URL(p.url()).hash, "");
    await p.route("**/command", (route) => route.fulfill({ status: 409, body: "" }), { times: 1 });
    await p.reload();
    await p.waitForSelector("#startup[open]");
    assert.match(await p.textContent("#startupMessage"), /409/);
    await p.click("#retryStudio");
    await p.waitForSelector("#position:not(:empty)");
  } finally {
    await b.close();
    await app.close();
  }
});

test("Studio edits common notes separately from scenes, including blur before tab change and save", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  const script = await p.inputValue("#notes");
  const qa = "**質問**\n回答\n---\n参考資料";
  await p.click("#commonTab");
  assert.equal(await p.inputValue("#notes"), "");
  const originalRow = await p.waitForSelector("#scenes button");
  const edited = p.waitForResponse(
    (r) => r.url().endsWith("/command") && r.request().postDataJSON()?.op === "edit",
  );
  await p.fill("#notes", qa);
  await p.click("#sceneTab");
  const response = await edited;
  const input = response.request().postDataJSON();
  assert.deepEqual(input.change, { commonNotes: [qa] });
  assert.equal(input.json, undefined);
  const output = await response.json();
  assert.equal(output.project, undefined);
  assert.deepEqual(output.change, input.change);
  await p.waitForSelector("#undo:enabled");
  assert.ok(
    await originalRow.evaluate((node) => node === document.querySelector("#scenes button")),
  );
  assert.equal(await p.inputValue("#notes"), script);
  await p.click("#next");
  await p.waitForFunction(() =>
    document.querySelector("#position").textContent.includes("network"),
  );
  await p.click("#commonTab");
  assert.equal(await p.inputValue("#notes"), qa);
  await p.click("#noteToggle");
  assert.ok((await p.textContent("#notePreview")).includes("質問"));
  await p.click("#noteToggle");
  await p.fill("#notes", qa + " 2");
  await p.press("#notes", "Control+s");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  const loaded = (await loadDirectory(join(dir, "deck"))).project.definition;
  assert.equal(loaded.commonNotes, qa + " 2");
  assert.deepEqual(loaded.scenes, bundle.project.definition.scenes);
  await p.reload();
  await p.waitForSelector("#position:not(:empty)");
  assert.equal(await p.inputValue("#notes"), script);
  await p.click("#commonTab");
  assert.equal(await p.inputValue("#notes"), qa + " 2");
});

test("Studio keeps rejected notes editable and retries both panels without a stale save", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(8000);
  const commands = [];
  p.on("request", (req) => {
    if (req.url().endsWith("/command")) commands.push(req.postDataJSON().op);
  });
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  for (const tab of ["sceneTab", "commonTab"]) {
    await p.click("#" + tab);
    const draft = tab.padEnd(100001, "x");
    await p.fill("#notes", draft);
    commands.length = 0;
    await p.press("#notes", "Control+s");
    await p.waitForSelector("#notes[aria-invalid=true]");
    assert.equal((await p.inputValue("#notes")) === draft, true);
    assert.ok(!commands.includes("save"));
    await p.fill("#notes", tab);
    await p.press("#notes", "Control+s");
    await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
    assert.equal(commands.filter((op) => op === "save").length, 1);
  }
  const d = (await loadDirectory(join(dir, "deck"))).project.definition;
  assert.equal(d.scenes[0].notes, "sceneTab");
  assert.equal(d.commonNotes, "commonTab");

  // Try a transient workspace failure as well as client-side validation.
  await p.route("**/command", (route) => route.fulfill({ status: 409 }), { times: 1 });
  await p.fill("#notes", "retry on server");
  await p.press("#notes", "Control+s");
  await p.waitForSelector("#notes[aria-invalid=true]");
  assert.equal(await p.inputValue("#notes"), "retry on server");
  assert.equal(
    (await loadDirectory(join(dir, "deck"))).project.definition.commonNotes,
    "commonTab",
  );
  await p.click("#save");
  await p.waitForFunction(() => document.querySelector("output").textContent === "保存済み");
  assert.equal(
    (await loadDirectory(join(dir, "deck"))).project.definition.commonNotes,
    "retry on server",
  );
});

test("a static Audience waits for changes and Studio can reopen after Presenter finishes", async (t) => {
  const dir = await temp(t);
  await saveProject(bundle, join(dir, "deck"));
  const app = await editor({ dir, name: "deck", presentation: { save() {} } });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const studio = await b.newPage();
  const ctx = studio.context();
  ctx.setDefaultTimeout(10000);
  assert.equal((await ctx.request.get(new URL("/presentation", app.url).href)).status(), 403);
  await ctx.addInitScript(() => {
    const clear = CanvasRenderingContext2D.prototype.fillRect;
    window.paints = 0;
    CanvasRenderingContext2D.prototype.fillRect = function (x, y, w, h) {
      if (
        this.canvas.id === "canvas" &&
        !x &&
        !y &&
        w === this.canvas.width &&
        h === this.canvas.height
      )
        window.paints++;
      return clear.call(this, x, y, w, h);
    };
  });
  await studio.goto(app.url);
  await studio.waitForSelector("#position:not(:empty)");
  const open = async (page, button) => {
    const opened = ctx.waitForEvent("page");
    await page.click(button);
    return opened;
  };
  const pc = await open(studio, "#start");
  await pc.waitForSelector("#connection.ok");
  const viewer = await open(pc, "#open");
  await viewer.waitForSelector("#wait", { state: "hidden" });
  await viewer.waitForFunction(() => window.paints > 0);
  await pc.click("#start");
  const count = await viewer.evaluate(() => window.paints);
  await pc.waitForFunction(() => document.querySelector("time").textContent !== "00:00");
  assert.equal(await viewer.evaluate(() => window.paints), count);
  await viewer.setViewportSize({ width: 960, height: 540 });
  await viewer.waitForFunction(() => document.querySelector("#canvas").width === 960);
  assert.ok((await viewer.evaluate(() => window.paints)) > count);
  const first = await viewer.locator("#canvas").screenshot();
  await pc.click("#next");
  await viewer.waitForFunction(
    () => !document.querySelector("#semantics").textContent.includes("When a link"),
  );
  assert.ok(!first.equals(await viewer.locator("#canvas").screenshot()));

  assert.ok(await studio.isDisabled("#start"));
  pc.once("dialog", (dialog) => dialog.accept());
  await pc.click("#finish");
  await pc.waitForFunction(() =>
    document.querySelector("#connection").textContent.includes("発表終了"),
  );
  await studio.bringToFront();
  await studio.waitForSelector("#start:enabled");
  assert.ok(await studio.isDisabled("#stop"));
  const second = await open(studio, "#start");
  await second.waitForSelector("#connection.ok");
  await studio.fill("#notes", "x".repeat(100001));
  await studio.click("#stop");
  await studio.waitForSelector("#start:enabled");
  assert.equal((await studio.inputValue("#notes")).length, 100001);
});

test("Studio preserves focused property controls and pending input across edit replies", async (t) => {
  const app = await editor({ dir: await temp(t) });
  t.after(() => app.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(8000);
  await p.goto(app.url);
  await p.waitForSelector("#position:not(:empty)");
  await p.click("#objects button");
  const x = p.getByLabel("X", { exact: true }),
    y = p.getByLabel("Y", { exact: true });
  const original = await y.elementHandle();
  const gate = Promise.withResolvers();
  const reply = p.waitForResponse((r) => r.url().endsWith("/command"));
  await p.route(
    "**/command",
    async (route) => {
      const response = await route.fetch();
      await gate.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  try {
    await x.fill("456");
    await y.fill("321");
  } finally {
    gate.resolve();
  }
  assert.equal((await reply).status(), 200);
  const idle = () => p.waitForFunction(() => !document.querySelector("#json").readOnly);
  await idle();
  assert.equal(await original.evaluate((el) => el === document.activeElement), true);
  assert.equal(await y.inputValue(), "321");
  const committed = p.waitForResponse((r) => r.url().endsWith("/command"));
  await y.blur();
  assert.equal((await committed).status(), 200);
  await idle();
  assert.ok(await original.evaluate((el) => el.isConnected));
  const title = (await studioSource(p)).scenes[0].objects[0];
  assert.deepEqual([title.x, title.y], [456, 321]);
});
