import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { openProject } from "@simpresentary/tools";
import { gui } from "./gui.mjs";

// Hold the first response at the browser. No sleep or assumption about render speed.
async function pending(t, p, reject = false) {
  const waiting = Promise.withResolvers();
  const release = Promise.withResolvers();
  const ops = [];
  t.after(release.resolve);
  p.on("request", (request) => {
    if (request.method() === "POST") ops.push(request.postDataJSON().op);
  });
  await p.route(
    "**/command",
    async (route) => {
      const response = reject ? null : await route.fetch();
      waiting.resolve();
      await release.promise;
      await route.fulfill(reject ? { status: 409 } : { response });
    },
    { times: 1 },
  );
  return { waiting: waiting.promise, release: release.resolve, ops };
}

for (const mode of ["button", "shortcut", "blur"]) {
  test(`E09/E12 · preserve rejected ID Patch across ${mode}`, { timeout: 60000 }, async (t) => {
    const { p, input, hash, idle, dir, submit } = await gui(t);
    const gate = await pending(t, p);
    const original = await hash();
    await input("notes").fill("先行原稿");
    if (mode === "button") await p.click("#save");
    else if (mode === "shortcut") await input("notes").press("Control+s");
    else await input("notes").blur();
    await gate.waiting;
    await p.click("#patch");
    const patch = input("Patch JSON");
    const draft = JSON.stringify({
      baseHash: original,
      operations: [{ op: "remove", collection: "objects", id: "intro-title" }],
    });
    await patch.fill(draft);
    await p.click("#submit");
    await p.waitForSelector("#problem");
    const problem = await p.textContent("#problem");
    assert.match(problem, /処理中/);
    const node = await patch.elementHandle();
    gate.release();
    await idle(false);
    assert.notEqual(await hash(), original);
    assert.equal(await node.evaluate((n) => n.isConnected), true);
    assert.equal(await patch.inputValue(), draft);
    assert.equal(await p.textContent("#problem"), problem);
    await patch.fill(`${draft} `);
    await p.click("#submit");
    await p.waitForFunction(() =>
      document.querySelector("#problem").textContent.includes("版が変わりました"),
    );
    assert.equal(await patch.inputValue(), `${draft} `);
    assert.deepEqual(gate.ops, ["patch"]);
    await p.click("#cancel");
    if (mode === "blur") {
      assert.equal(await p.textContent("#save"), "保存");
      return;
    }
    assert.equal(await p.textContent("#save"), "保存を続ける");
    await p.click("#save");
    await input("新しいファイル名").fill("resumed.json");
    await submit();
    const { project } = await openProject(join(dir, "resumed.json"));
    assert.equal(project.hash, await hash());
    assert.equal(project.definition.notes[0].script, "先行原稿");
    assert.ok(project.definition.objects.some((o) => o.id === "intro-title"));
    assert.deepEqual(gate.ops, ["patch", "save"]);
  });
}

test("E09/E12 · failed earlier edit cannot steal a dialog error or its fields", {
  timeout: 30000,
}, async (t) => {
  const { p, input, hash, idle } = await gui(t);
  const gate = await pending(t, p, true);
  const before = await hash();
  await input("notes").fill("退避した原稿");
  await input("notes").press("Control+s");
  await gate.waiting;
  await p.click("#drafts");
  await p.click("#patch");
  await input("Patch JSON").fill("{");
  await p.click("#submit");
  await p.waitForSelector("#problem");
  const problem = await p.textContent("#problem");
  assert.ok(problem);
  gate.release();
  await p.waitForSelector("#error");
  await idle(false);
  assert.match(await p.textContent("#error"), /処理中/);
  assert.equal(await p.textContent("#problem"), problem);
  assert.equal(await input("Patch JSON").inputValue(), "{");
  await p.keyboard.press("Escape");
  await p.click("#drafts");
  assert.equal(await p.locator("dialog textarea").inputValue(), "退避した原稿");
  assert.equal(await hash(), before);
  assert.deepEqual(gate.ops, ["patch"]);
});

test("E11/E12 · open the original Presenter after finishing another dialog", {
  timeout: 90000,
}, async (t) => {
  const { p, b, input, idle } = await gui(t, { dir: "examples/phase5", name: "project.json" });
  const gate = await pending(t, p);
  await p.click("#live");
  await gate.waiting;
  await p.click("#new");
  const title = input("タイトル");
  await title.fill("次の発表");
  gate.release();
  await idle();
  assert.equal(await title.inputValue(), "次の発表");
  await title.fill("次の発表の修正");
  await p.click("#cancel");
  await p.click("#presenter");
  const pc = await b.newPage();
  await pc.goto(await p.getAttribute("#fields a", "href"));
  await pc.waitForSelector("#state:has-text('start')");
  assert.match(await pc.textContent("#notes"), /一冊/);
  await p.click("#submit");
  await p.click("#live");
  await idle();
  assert.equal(await p.locator("#presenter").isVisible(), false);
  assert.deepEqual(gate.ops, ["start", "stop"]);
});
