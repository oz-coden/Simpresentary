import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import * as C from "../../packages/core/dist/index.js";
import { compileProject } from "../../packages/project/dist/index.js";
import { launchBrowser, loadDirectory, previewServer } from "../../packages/tools/dist/index.js";

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});
async function pageFor(bundle, fn) {
  const server = await previewServer(bundle),
    page = await browser.newPage();
  try {
    await page.goto(server.url + "/?capture=1");
    await page.waitForFunction(() => Boolean(window.simpresentary));
    await page.evaluate((b) => window.simpresentary.prepare(b.project, b.packets), bundle);
    return await fn(page);
  } finally {
    await page.close();
    await server.close();
  }
}
const options = { width: 320, height: 180, dpr: 1, background: "#ffffff" };
const doc = () => ({
  schemaVersion: 1,
  projectId: "browser-fixes",
  entryStateId: "a",
  logicalViewport: { width: 320, height: 180 },
  states: [{ id: "a" }],
  objects: [],
});
const capture = (page, input) =>
  page.evaluate((input) => window.simpresentary.capture(input), {
    timeUs: 0,
    seed: 17,
    options,
    ...input,
  });
test("M03 actual pixels: zero line/polyline/path/shape stroke is inert, positive stroke draws", async () => {
  for (const width of [0, 2]) {
    const d = doc();
    d.objects = [
      {
        id: "line",
        kind: "shape",
        paint: { shape: "line" },
        base: { x: 10, y: 10, width: 100, height: 20, color: "#ff0000", strokeWidth: width },
      },
      {
        id: "poly",
        kind: "path",
        paint: {
          points: [
            { x: 10, y: 50 },
            { x: 110, y: 50 },
          ],
        },
        base: { strokeWidth: width, color: "#ff0000" },
      },
      {
        id: "path",
        kind: "path",
        paint: { path: "M10 70L110 70" },
        base: { strokeWidth: width, color: "#ff0000" },
      },
      {
        id: "rect",
        kind: "shape",
        base: { x: 10, y: 90, width: 100, height: 20, color: "#ffffff", strokeWidth: width },
        paint: { stroke: "#ff0000" },
      },
    ];
    await pageFor({ project: compileProject(d), packets: [] }, async (page) => {
      await capture(page, {});
      const red = await page.evaluate(() => {
        const a = document
          .querySelector("canvas")
          .getContext("2d")
          .getImageData(0, 0, 320, 180).data;
        let n = 0;
        for (let i = 0; i < a.length; i += 4) if (a[i] > 200 && a[i + 1] < 100) n++;
        return n;
      });
      if (!width) assert.equal(red, 0);
      else assert.ok(red > 500);
    });
  }
});
test("M04 actual path pixels and independent pointer expectation through parent/camera", async () => {
  const d = doc();
  d.objects = [
    { id: "camera", kind: "camera", base: { centerX: 160, centerY: 90, zoom: 2 } },
    {
      id: "g",
      kind: "group",
      base: { x: 20, y: 10, width: 100, height: 100 },
      referenceSize: { width: 100, height: 100 },
    },
    {
      id: "path",
      kind: "path",
      parentId: "g",
      base: { width: 10, height: 10 },
      paint: { path: "M60 30 L100 30 L100 60 L60 60 Z", fill: "#ff0000" },
    },
  ];
  const project = compileProject(d),
    r = C.createRuntime(project, { seed: 17 }),
    f = C.resolveFrame(project, r.evaluate());
  // Parent translates interior (80,45) to (100,55); camera maps it to (40,20).
  assert.equal(C.hitTest(f, { x: 40, y: 20 }), "path");
  assert.equal(C.hitTest(f, { x: 100, y: 100 }), null);
  await pageFor({ project, packets: [] }, async (page) => {
    await capture(page, {});
    assert.deepEqual(
      await page.evaluate(() => [
        ...document.querySelector("canvas").getContext("2d").getImageData(40, 20, 1, 1).data,
      ]),
      [255, 0, 0, 255],
    );
  });
});
test("L01 LF/CRLF/CR pixels match with rich spans crossing the original UTF-16 newline", async () => {
  const bundle = await loadDirectory(resolve("examples/phase2"));
  const font = bundle.project.definition.assets.find(
    (a) => a.mime.startsWith("font/") && a.bytes > 10000,
  );
  const images = [];
  for (const newline of ["\n", "\r\n", "\r"]) {
    const d = doc();
    d.assets = [font];
    d.objects = [
      {
        id: "text",
        kind: "text",
        base: {
          text: `構造${newline}${newline}時間${newline}`,
          width: 240,
          height: 175,
          fontSize: 20,
        },
        paint: {
          fontId: font.id,
          align: "center",
          spans: [
            { start: 2, end: 3, color: "#ff0000" },
            { start: 2 + newline.length * 2, end: 4 + newline.length * 2, color: "#0000ff" },
          ],
        },
      },
    ];
    await pageFor(
      { project: compileProject(d), packets: bundle.packets.filter((p) => p.id === font.id) },
      async (page) => images.push((await capture(page, {})).png),
    );
  }
  assert.equal(new Set(images).size, 1);
});
for (const type of ["back", "pause", "emergency-stop", "stop"])
  test(`H03 actual Live ${type} stops backlog and stale rAF`, async () => {
    const d = doc();
    d.variables = [{ id: "n", type: "number", initial: 0 }];
    d.simulation = { stepUs: 1, actions: [{ op: "increment", variable: "n", by: 1 }] };
    d.states = [{ id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] }, { id: "b" }];
    await pageFor({ project: compileProject(d), packets: [] }, async (page) => {
      await capture(page, {});
      await page.evaluate(() => {
        window.simpresentary.command("next");
        window.simpresentary.advanceTo(10000);
      });
      const before = await page.evaluate(() => window.simpresentary.inspect());
      assert.equal(before.host.backlog, true);
      await page.locator(`[data-command="${type}"]`).click();
      const after = await page.evaluate(() => window.simpresentary.inspect());
      assert.equal(after.host.stopped, true);
      assert.equal(after.host.targetUs, 32);
      assert.equal(after.host.backlog, false);
      await page.waitForTimeout(40);
      assert.equal((await page.evaluate(() => window.simpresentary.inspect())).hash, after.hash);
      const status = await page.locator("#status").textContent();
      assert.ok(status.includes('"stopped": true'));
      if (type !== "stop") assert.equal(after.host.command.status, "executed");
      await page.locator('[data-command="play"]').click();
      await page.waitForTimeout(30);
      await page.locator('[data-command="stop"]').click();
      assert.equal((await page.evaluate(() => window.simpresentary.inspect())).host.stopped, true);
    });
  });
test("H02 Live transaction error is visible and Stop/rescue remain usable", async () => {
  const d = doc();
  d.variables = [{ id: "n", type: "number", initial: 0 }];
  d.budget = { actions: 1 };
  d.simulation = {
    stepUs: 1,
    actions: [
      { op: "increment", variable: "n", by: 1 },
      { op: "increment", variable: "n", by: 1 },
    ],
  };
  await pageFor({ project: compileProject(d), packets: [] }, async (page) => {
    await capture(page, {});
    await page.locator('[data-command="play"]').click();
    await page.waitForFunction(() => window.simpresentary.inspect().host.failure !== null);
    const s = await page.evaluate(() => window.simpresentary.inspect());
    assert.equal(s.host.stopped, true);
    assert.equal(s.snapshot.state.t, 0);
    await page.locator('[data-command="emergency-stop"]').click();
    const q = await page.evaluate(() => window.simpresentary.inspect());
    assert.equal(q.host.command.status, "executed");
    assert.equal(q.snapshot.state.content.clock.paused, true);
  });
});
test("M07 logical metadata for Reverse/Instant/Custom, nonmidpoints and saved-state capture", async () => {
  const bundle = await loadDirectory(resolve("examples/phase2/reverse"));
  await pageFor(bundle, async (page) => {
    for (const mode of ["Reverse", "Instant", "Custom"])
      for (const t of [1000000, 1059000, 1250000, 1500000, 1999999, 2000000]) {
        const operations = [
          { event: { type: "next", timeUs: 0, rootSeq: 1, payload: {} } },
          {
            event: { type: "back", timeUs: 1000000, rootSeq: 2, payload: {} },
            visual: { mode, ...(mode === "Custom" ? { templateId: "return" } : {}) },
          },
        ];
        const result = await capture(page, { operations, timeUs: t });
        const r = C.createRuntime(bundle.project, { seed: 17 });
        for (const op of operations) r.dispatch(op.event, op.visual);
        r.advanceTo(t);
        assert.equal(result.metadata.contentUs, t - 1000000);
        assert.equal(result.metadata.sessionUs, t);
        assert.equal(result.metadata.logicalHash, r.stateHash());
        assert.equal(result.metadata.stateId, "a");
        if (mode === "Reverse" && t < 2000000)
          assert.equal(result.metadata.viewEffect.traceSampleUs, 2000000 - t);
        for (const saved of [
          { snapshot: r.snapshot() },
          { log: r.exportLog() },
          { logLines: [...r.exportLogLines()] },
        ]) {
          const restored = await capture(page, { ...saved, timeUs: t });
          assert.equal(restored.metadata.contentUs, t - 1000000);
          assert.equal(restored.metadata.logicalHash, r.stateHash());
        }
      }
  });
});
test("H04/M07 real CLI PNG and metadata at endpoints, 59us and nonmidpoints", async () => {
  const dir = await mkdtemp(join(tmpdir(), "simpresentary-cli-fixes-"));
  try {
    const path = join(dir, "path.json");
    await writeFile(
      path,
      JSON.stringify([
        { event: { type: "next", payload: {}, timeUs: 0, rootSeq: 1 } },
        {
          event: { type: "back", payload: {}, timeUs: 1000000, rootSeq: 2 },
          visual: { mode: "Reverse" },
        },
      ]),
    );
    for (const t of [1000000, 1059000, 1250000, 1500000, 1999999, 2000000]) {
      const out = join(dir, `${t}.png`);
      await promisify(execFile)(
        process.execPath,
        [
          resolve("packages/tools/dist/cli.js"),
          "render",
          "--project",
          resolve("examples/phase2/reverse/project.simpresentary.json"),
          "--seed",
          "17",
          "--path",
          path,
          "--time-us",
          String(t),
          "--out",
          out,
        ],
        { timeout: 20000 },
      );
      const m = JSON.parse(await readFile(out + ".json", "utf8"));
      assert.equal(m.contentUs, t - 1000000);
      assert.equal(m.sessionUs, t);
      assert.equal(m.seed, 17);
      assert.equal(m.stateId, "a");
      assert.ok((await readFile(out)).length > 1000);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
