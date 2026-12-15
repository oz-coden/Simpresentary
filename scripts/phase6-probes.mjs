import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser, loadDirectory } from "@simpresentary/tools";
import { serve } from "../packages/tools/present/server.mjs";

const out = process.argv[2];
assert.ok(out);
const browser = await launchBrowser();
const result = {
  node: process.version,
  browser: browser.version(),
  platform: process.platform,
  reloads: [],
  surface: [],
};
const app = await serve(await loadDirectory("examples/phase3"));
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    const read = () => {
      const c = document.querySelector("#canvas");
      return [c.width, c.height, c.toDataURL()];
    };
    const o = new MutationObserver(() => {
      if (document.querySelector("#connection.ok")) {
        o.disconnect();
        window.first = read();
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              window.stable = read();
            }),
          ),
        );
      }
    });
    o.observe(document, { subtree: true, attributes: true });
  });
  const logical = app.authority.runtime.stateHash();
  for (let i = 0; i < 6; i++) {
    if (i) await page.reload();
    else await page.goto(app.presenter);
    await page.waitForFunction(() => !!window.stable);
    const [first, stable] = (await page.evaluate(() => [window.first, window.stable])).map(
      ([w, h, url]) => ({
        w,
        h,
        png: createHash("sha256")
          .update(Buffer.from(url.split(",")[1], "base64"))
          .digest("hex"),
      }),
    );
    assert.equal(app.authority.runtime.stateHash(), logical);
    result.reloads.push({ logical, first, stable });
  }
} finally {
  await app.close();
  await browser.close();
}
const root = mkdtempSync(join(tmpdir(), "surfaces-"));
try {
  const plan = join(root, "plan.json");
  writeFileSync(
    plan,
    JSON.stringify({
      version: 1,
      paths: { main: [] },
      captures: [{ id: "test", pathId: "main", steps: 0, timeUs: 0, expect: { stateId: "intro" } }],
    }),
  );
  for (const [width, height, dpr] of [
    [16384, 2, 1],
    [8192, 1, 2],
    [1280, 720, 1],
  ]) {
    const dir = join(root, String(width));
    mkdirSync(dir);
    const r = spawnSync(
      process.execPath,
      [
        "packages/tools/dist/cli.js",
        "batch",
        "--project",
        "examples/phase3/project.simpresentary.json",
        "--plan",
        plan,
        "--out",
        dir,
        "--width",
        String(width),
        "--height",
        String(height),
        "--dpr",
        String(dpr),
        "--json",
      ],
      { encoding: "utf8" },
    );
    const { diagnostics, valid } = JSON.parse(r.stdout);
    const files = readdirSync(dir);
    assert.equal(valid, r.status === 0);
    assert.equal(files.includes("test.png"), valid);
    if (width === 1280) assert.ok(valid);
    if (valid) {
      const png = readFileSync(join(dir, "test.png"));
      assert.equal(png.readUInt32BE(16), width * dpr);
      assert.equal(png.readUInt32BE(20), height * dpr);
    }
    result.surface.push({
      width,
      height,
      dpr,
      exit: r.status,
      files,
      errors: diagnostics
        .filter((x) => x.severity === "error")
        .map(({ code, message }) => ({ code, message })),
    });
  }
} finally {
  rmSync(root, { force: true, recursive: true });
}
writeFileSync(out, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
