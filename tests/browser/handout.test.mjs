import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { frameAt } from "@simpresentary/core";
import { launchBrowser, loadDirectory, saveProject } from "@simpresentary/tools";
import { handout, handoutData } from "../../packages/tools/dist/handout.js";
import { editor } from "../../packages/tools/editor/server.mjs";

const bundle = await loadDirectory("examples/network");
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), "handout-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
test("public projection removes speaker metadata, invisible content and unused bytes but retains animation timing", async () => {
  const b = structuredClone(bundle),
    d = b.project.definition,
    s = d.scenes[1];
  d.projectId = "private_project";
  d.commonNotes = "private_qa";
  s.notes = "private_notes";
  s.views = [{ name: "private_view", x: 1, y: 1, scale: 2 }];
  s.steps[0].name = "private_step";
  d.layers.push({
    id: "private_layer",
    visible: false,
    placement: "front",
    objects: [{ kind: "text", id: "x", text: "private_layer_text" }],
  });
  d.assets.push({
    id: "private_asset",
    mime: "image/png",
    bytes: 7,
    path: "private_path",
    sha256: "private_digest",
  });
  b.packets.push({ id: "private_asset", base64: "private_bytes" });
  s.objects.push({ id: "private_label", kind: "text", text: "private_hidden", opacity: 0 });
  s.steps.push({
    animations: [
      { target: "private_label", start: "click", durationMs: 250, to: { x: 200 } },
      { target: "camera", start: "after", durationMs: 300, to: { x: 550 } },
    ],
  });
  const data = handoutData(b),
    html = await handout(b);
  assert.ok(!html.includes("private_"));
  assert.ok(!JSON.stringify(data).includes("private_"));
  for (const [scene, entry] of d.scenes.entries())
    for (let step = 0; step <= entry.steps.length; step++) {
      for (const time of [0, 350000, 2370000]) {
        const pose = (project) => {
          const f = frameAt(project, { scene, step }, time);
          return [
            f.camera,
            f.nodes.map((n) => [
              n.screen,
              n.opacity,
              n.object.text,
              n.object.points,
              n.paint.fill,
              n.paint.stroke,
            ]),
          ];
        };
        assert.deepEqual(pose(data.definition), pose(d));
      }
    }
});
test("Studio and CLI produce the same standalone HTML, safe on file URLs with no server", async (t) => {
  const dir = await temp(t),
    deck = join(dir, "deck"),
    out = join(dir, "network.html");
  await saveProject(bundle, deck);
  const path = join(deck, "project.simpresentary.json"),
    d = JSON.parse(await readFile(path, "utf8"));
  d.commonNotes = "COMMON_ONLY_SECRET";
  d.scenes[0].notes = "SPEAKER_ONLY_SECRET";
  d.scenes[0].objects.find((o) => o.kind === "text").text =
    "</script><script>window.bad=1</script> $x^2$";
  await writeFile(path, JSON.stringify(d));
  const args = ["packages/tools/dist/cli.js", "handout", "--project", deck, "--out", out];
  execFileSync(process.execPath, args);
  assert.throws(() => execFileSync(process.execPath, args, { stdio: "pipe" }));
  const app = await editor({ dir, name: "deck" });
  t.after(() => app.close());
  const b = await launchBrowser();
  t.after(() => b.close());
  const page = await b.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(app.url);
  await page.waitForSelector("#position:not(:empty)");
  await page.click("#menu summary");
  const waiting = page.waitForEvent("download");
  await page.click("#handout");
  const file = await waiting;
  assert.equal(file.suggestedFilename(), "deck.html");
  const result = await readFile(out);
  assert.ok(result.equals(await readFile(await file.path())));
  for (const notice of ["Copyright (c) 2026 oz-coden", "highlight.js@", "Apache License", "saxes@"])
    assert.ok(result.includes(notice), notice);
  assert.ok(!result.includes("SPEAKER_ONLY_SECRET"));
  assert.ok(!result.includes("COMMON_ONLY_SECRET"));
  assert.ok(!result.includes(new URL(app.url).hash.slice(1)));
  await page.close();
  await app.close();
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const requests = [],
    errors = [];
  p.on("request", (r) => {
    if (/^https?:/.test(r.url())) requests.push(r.url());
  });
  p.on("pageerror", (e) => errors.push(e.message));
  await p.context().setOffline(true);
  await p.goto(pathToFileURL(out).href);
  await p.waitForSelector("#loading", { state: "hidden", timeout: 8000 });
  assert.equal(await p.evaluate(() => window.bad), undefined);
  assert.equal(await p.evaluate(() => document.body.scrollWidth), 390);
  await p.click("#next");
  await p.click("#next");
  assert.match(await p.textContent("#progress"), /Scene 2.*Step 1/);
  const image = () => p.evaluate(() => document.querySelector("canvas").toDataURL());
  const first = await image();
  await p.waitForFunction((url) => document.querySelector("canvas").toDataURL() !== url, first);
  await p.click("#play");
  const still = await image();
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await image(), still);
  await p.click("#replay");
  await p.click("#back");
  assert.match(await p.textContent("#progress"), /Step 0/);
  await p.selectOption("#scene", "2");
  assert.equal(await p.isDisabled("#next"), true);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
});
