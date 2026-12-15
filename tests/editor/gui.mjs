import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "@simpresentary/tools";
import { editor } from "../../packages/tools/editor/server.mjs";
export async function gui(t, { dir, name, env } = {}) {
  let temp, app, b;
  t.after(async () => {
    try {
      await b?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (temp) await rm(temp, { force: true, recursive: true });
      }
    }
  });
  if (!dir) {
    dir = await mkdtemp(join(tmpdir(), "editor-"));
    temp = dir;
  }
  app = await editor({ dir, name, presentation: env?.options });
  b = await (env ? env.browser() : launchBrowser());
  const p = await b.newPage({ viewport: { width: 1500, height: 940 }, deviceScaleFactor: 2 });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  const hash = () => p.getAttribute("#hash", "title");
  const idle = async (check = true) => {
    await p.waitForSelector('body[data-busy="false"]');
    if (check) {
      assert.deepEqual(errors, []);
      assert.equal(await p.locator("#error").isVisible(), false, await p.textContent("#error"));
      assert.equal(await p.textContent("#problem"), "");
    }
  };
  const btn = (name, where = "body") => p.locator(where).getByRole("button", { name, exact: true });
  const input = (name) => p.locator('[name="' + name + '"]').first();
  const click = async (label, where) => {
    await btn(label, where).click();
    await idle();
  };
  const submit = async (check = true) => {
    await p.click("#submit");
    await p.waitForSelector("#submit:enabled", { state: "attached" });
    await idle(check);
    if (check) await p.waitForSelector("dialog", { state: "hidden" });
  };
  const edit = async (k, v) => {
    const e = input(k);
    await e.fill(String(v));
    await e.blur();
    await idle();
  };
  const select = async (k, v) => {
    await input(k).selectOption(v);
    await idle();
  };
  const save = async (name, split = false, check = true) => {
    await p.click("#save");
    await input("新しいフォルダー名").fill(name);
    if (split) await input("分割して保存").check();
    await submit(check);
  };
  const open = async (name) => {
    await p.click("#open");
    await input("フォルダー名").fill(name);
    await submit();
  };
  const patch = async (obj) => {
    await p.click("#patch");
    await input("Patch JSON").fill(JSON.stringify(obj));
    await submit();
  };
  await p.goto(app.url);
  await idle();
  return {
    b,
    p,
    hash,
    idle,
    btn,
    input,
    click,
    submit,
    edit,
    select,
    save,
    open,
    patch,
    dir,
    url: app.url,
  };
}
