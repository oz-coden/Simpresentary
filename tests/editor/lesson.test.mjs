import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { japanese, openProject } from "@simpresentary/tools";
import { gui } from "./gui.mjs";
import { lesson } from "./lesson.mjs";

test("E01/E04/E06/E07/E09/E10/E12 · Japanese lesson, GUI ↔ CLI, split revisions, replay and capture", {
  timeout: 120000,
}, async (t) => {
  const { p, hash, idle, input, click, submit, edit, select, save, open, patch, dir } =
    await gui(t);
  const file = (name) => join(dir, name);
  const cli = (...args) =>
    execFileSync(process.execPath, ["packages/tools/dist/cli.js", ...args, "--json"], {
      encoding: "utf8",
    });
  const shot = async (name) => {
    if (process.env.STUDIO_RECORD)
      await p.screenshot({ path: "docs/validation/phase5/" + name + ".png", scale: "css" });
  };
  await p.click("#new");
  await input("Project ID").fill("stack");
  await submit();
  const initial = await hash(),
    commands = lesson(initial);
  await save("blank.json");
  await patch(commands);
  const patched = await hash();
  await writeFile(file("patch.json"), JSON.stringify(commands));
  cli(
    "patch",
    "--project",
    file("blank.json"),
    "--patch",
    file("patch.json"),
    "--out",
    file("cli.json"),
  );
  assert.equal((await openProject(file("cli.json"))).project.hash, patched);
  await open("cli.json");
  assert.equal(await hash(), patched);
  await p.click('[data-object="intro-title"]');
  const ime = await p.context().newCDPSession(p);
  await input("text").focus();
  await input("text").selectText();
  await ime.send("Input.imeSetComposition", {
    text: "すたっく",
    selectionStart: 4,
    selectionEnd: 4,
  });
  assert.equal(await hash(), patched);
  await ime.send("Input.insertText", { text: "スタックのしくみ" });
  await input("text").blur();
  await idle();
  const titled = await hash();
  assert.notEqual(titled, patched);
  await p.click("#undo");
  await idle();
  assert.equal(await hash(), patched);
  await p.click("#redo");
  await idle();
  assert.equal(await hash(), titled);
  await edit(
    "notes",
    "本を A、B、C の順に積みます。上から一冊ずつ取る場面を想像してください。最後に置いた C が最初に出てきます。",
  );
  const final = await hash();
  await save("project.json");
  await open("project.json");
  assert.equal(await hash(), final);
  await p.click('[data-object="intro-title"]');
  await shot("workspace");
  await edit("fontSize", 60);
  const changed = await hash();
  assert.notEqual(changed, final);
  await p.click("#undo");
  await idle();
  assert.equal(await hash(), final);
  await p.click("#redo");
  await idle();
  assert.equal(await hash(), changed);
  await save("講義 分割.json", true);
  await open("講義 分割.json");
  assert.equal(await hash(), changed);
  cli("validate", "--project", file("講義 分割.json"));
  await save("project.json", false, false);
  assert.match(await p.textContent("#problem"), /save.exists/);
  await p.click("#cancel");
  await open("project.json");
  await click("進行", "#tabs");
  await shot("graph");
  await p.click('[data-object="abbr"]');
  await click("動き", "#tabs");
  await click("＋ キー");
  await input("値").fill("0.8");
  await select("イージング", "ease-out");
  await submit();
  await select("合成", "Multiply");
  await select("scope", "Session");
  await select("Back 時間", "restart");
  await shot("motion");
  await open("project.json");
  await p.click("#preview");
  await click("Next →");
  assert.match(await p.textContent("#clock"), /pop.*v2/);
  await click("Next →");
  await click("＋ 1 s");
  assert.match(await p.textContent("#clock"), /answer.*v3/);
  await shot("preview");
  await click("Capture");
  await submit();
  const meta = JSON.parse(await readFile(file("capture.png.json"), "utf8"));
  assert.equal(meta.projectHash, final);
  assert.equal(meta.stateId, "answer");
  assert.equal(meta.path.length, 2);
  assert.equal(meta.sessionUs, 1000000);
  assert.ok((await readFile(file("capture.png"))).length > 1000);
  await select("次の Back", "Reverse");
  await click("Back");
  assert.match(await p.textContent("#clock"), /pop.*epoch 1/);
  assert.equal(await hash(), final);
  await p.click("#preview");
  await p.click("#preview");
  await click("↺ 初期化");
  await click("イベント");
  await select("名前", "answer");
  await submit();
  assert.match(await p.textContent("#clock"), /answer/);
  console.log(
    JSON.stringify({
      initial,
      patched,
      titled,
      final,
      changed,
      logical: meta.logicalHash,
      diagnostics: meta.diagnostics.length,
    }),
  );
  if (process.env.STUDIO_RECORD) {
    await mkdir("examples/phase5/assets", { recursive: true });
    for (const path of ["project.json", japanese.path, "FONT-LICENSE.txt"])
      await copyFile(file(path), join("examples/phase5", path));
  } else assert.equal((await openProject("examples/phase5/project.json")).project.hash, final);
});
