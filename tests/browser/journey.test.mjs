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
  const raw = await p.inputValue("#json");
  await p.fill("#json", "{");
  await p.click("#apply");
  await p.waitForFunction(() => !document.querySelector("#json").readOnly);
  assert.equal(await p.inputValue("#json"), "{");
  const doc = JSON.parse(raw);
  doc.scenes[0].notes = "";
  doc.scenes[1].id = "none";
  doc.scenes[1].notes = "private rehearsal" + "\nline".repeat(80);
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
