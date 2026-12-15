import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import * as C from "../../packages/core/dist/index.js";
import { compileProject } from "../../packages/project/dist/index.js";
import { launchBrowser, loadDirectory, previewServer } from "../../packages/tools/dist/index.js";

let browser;
const run = promisify(execFile),
  out = resolve("docs/validation/phase-2-residual/captures");
before(async () => {
  browser = await launchBrowser();
  await mkdir(out, { recursive: true });
});
after(async () => {
  await browser?.close();
});
const doc = () => ({
  schemaVersion: 1,
  projectId: "residual-browser",
  entryStateId: "a",
  logicalViewport: { width: 160, height: 100 },
  states: [{ id: "a" }],
  objects: [],
});
async function pageFor(bundle, fn, prepare = true) {
  const s = await previewServer(bundle),
    page = await browser.newPage(),
    external = [];
  page.on("request", (r) => {
    if (!r.url().startsWith(s.url) && !r.url().startsWith("blob:")) external.push(r.url());
  });
  try {
    await page.goto(s.url + "/?capture=1");
    await page.waitForFunction(() => window.simpresentary);
    if (prepare)
      await page.evaluate((b) => window.simpresentary.prepare(b.project, b.packets), bundle);
    return await fn(page);
  } finally {
    assert.deepEqual(external, []);
    await page.close();
    await s.close();
  }
}
const capture = (p) =>
  p.evaluate(() =>
    window.simpresentary.capture({
      timeUs: 0,
      seed: 17,
      options: { width: 160, height: 100, dpr: 1, background: "#ffffff" },
    }),
  );
async function pixels(page) {
  return page.evaluate(() => {
    const c = document.querySelector("canvas"),
      a = c.getContext("2d").getImageData(0, 0, 160, 100).data;
    let count = 0;
    for (let i = 0; i < a.length; i += 4)
      if (a[i] !== 255 || a[i + 1] !== 255 || a[i + 2] !== 255) count++;
    return count;
  });
}
async function save(name, r) {
  await writeFile(join(out, name + ".png"), Buffer.from(r.png, "base64"));
  await writeFile(join(out, name + ".png.json"), JSON.stringify(r.metadata, null, 2) + "\n");
}
test("N-M01 Canvas pixels/native bounds/hit exclude isolated moves and empty subpaths", async () => {
  const rows = [];
  for (const [name, path, count] of [
    ["normal", "M60 30L100 30L100 60L60 60Z", 1200],
    ["origin", "M0 0 M60 30L100 30L100 60L60 60Z", 1200],
    ["negative", "M-1000 -1000 M60 30L100 30L100 60L60 60Z", 1200],
    ["trailing", "M60 30L100 30L100 60L60 60Z M-1000 -1000", 1200],
    ["empty", "M0 0 M60 30Z", 0],
  ]) {
    const d = doc();
    d.objects = [
      { id: "p", kind: "path", base: { width: 10, height: 10 }, paint: { path, fill: "#ff0000" } },
    ];
    const p = compileProject(d),
      r = C.createRuntime(p, { seed: 17 }),
      f = C.resolveFrame(p, r.evaluate());
    await pageFor({ project: p, packets: [] }, async (page) => {
      const result = await capture(page);
      await save("path-" + name, result);
      assert.equal(await pixels(page), count);
      assert.equal(C.hitTest(f, { x: 5, y: 5 }), null);
      assert.equal(C.hitTest(f, { x: 80, y: 40 }), count ? "p" : null);
      const native = await page.evaluate((path) => {
        const ns = "http://www.w3.org/2000/svg",
          s = document.createElementNS(ns, "svg"),
          p = document.createElementNS(ns, "path");
        p.setAttribute("d", path);
        s.append(p);
        document.body.append(s);
        const { x, y, width, height } = p.getBBox();
        s.remove();
        return { x, y, width, height };
      }, path);
      if (count && name !== "trailing") assert.deepEqual(C.pathBounds(path), native);
      rows.push({ name, count, native, bounds: C.pathBounds(path), phantomHit: false });
    });
  }
  await writeFile(join(out, "geometry-oracle.json"), JSON.stringify(rows, null, 2));
});
test("N-M01 explicit zero-length segment remains eligible for cap-dependent rendering", async () => {
  const p = compileProject({
      ...doc(),
      objects: [
        { id: "p", kind: "path", paint: { path: "M50 50L50 50" }, base: { strokeWidth: 10 } },
      ],
    }),
    f = C.resolveFrame(p, C.createRuntime(p, { seed: 1 }).evaluate());
  assert.notEqual(C.geometryBounds(f.nodes[0]).empty, true);
  await pageFor({ project: p, packets: [] }, async (page) => {
    await capture(page);
    const n = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 100;
      const x = c.getContext("2d");
      x.lineWidth = 10;
      x.lineCap = "round";
      x.beginPath();
      x.moveTo(50, 50);
      x.lineTo(50, 50);
      x.stroke();
      return [...x.getImageData(0, 0, 100, 100).data].filter((v, i) => i % 4 === 3 && v).length;
    });
    assert.ok(n > 60);
    assert.equal(C.hitTest(f, { x: 50, y: 50 }), "p");
  });
});
test("N-M01 corrected geometry survives camera/group/stroke/clip/visibility", async () => {
  const d = doc();
  d.objects = [
    { id: "camera", kind: "camera", base: { centerX: 80, centerY: 50, zoom: 1.5 } },
    {
      id: "g",
      kind: "group",
      paint: { clip: true },
      base: { x: 10, y: 5, width: 120, height: 90 },
      referenceSize: { width: 120, height: 90 },
    },
    {
      id: "p",
      parentId: "g",
      kind: "path",
      base: { width: 10, height: 10, strokeWidth: 2 },
      paint: { path: "M-1000 -1000 M60 30L100 30L100 60L60 60Z", fill: "#ff0000" },
    },
  ];
  const p = compileProject(d),
    r = C.createRuntime(p, { seed: 1 }),
    f = C.resolveFrame(p, r.evaluate()),
    node = f.nodes.find((n) => n.id === "p"),
    inside = C.point(node.screen, { x: 80, y: 40 }),
    outside = C.point(node.screen, { x: 5, y: 5 });
  assert.equal(C.hitTest(f, inside), "p");
  assert.equal(C.hitTest(f, outside), null);
  await pageFor({ project: p, packets: [] }, async (page) => {
    const result = await capture(page);
    assert.ok((await pixels(page)) > 1200);
    await save("path-camera", result);
  });
  node.visible = false;
  assert.equal(C.hitTest(f, inside), null);
});
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">${s}</svg>`;
async function svgBundle(source, dir) {
  const bytes = Buffer.from(source),
    hash = createHash("sha256").update(bytes).digest("hex"),
    d = doc();
  d.assets = [
    {
      id: "s",
      path: `assets/${hash}.svg`,
      mime: "image/svg+xml",
      bytes: bytes.length,
      sha256: hash,
    },
  ];
  d.objects = [{ id: "s", kind: "svg", assetId: "s", base: { width: 40, height: 40 } }];
  await mkdir(join(dir, "assets"), { recursive: true });
  await writeFile(join(dir, `assets/${hash}.svg`), bytes);
  await writeFile(join(dir, "project.simpresentary.json"), JSON.stringify(d));
  return {
    project: compileProject(d),
    packets: [{ id: "s", mime: "image/svg+xml", sha256: hash, base64: bytes.toString("base64") }],
  };
}
test("N-M02 malformed reference assets fail Node preparation, Live preparation and CLI validate/render", async () => {
  const sources = [
      svg(
        '<defs><rect id="p" width="40" height="40"/></defs><rect width="40" height="40" fill="url(#p)"/>',
      ),
      svg(
        '<defs><linearGradient id="p"/></defs><rect width="40" height="40" clip-path="url(#p)"/>',
      ),
      svg(
        '<defs><clipPath id="p" clip-path="url(#p)"><rect width="40" height="40"/></clipPath></defs><rect clip-path="url(#p)"/>',
      ),
    ],
    rows = [];
  for (const [index, source] of sources.entries()) {
    const dir = await mkdtemp(join(tmpdir(), "simpresentary-svg-reference-"));
    try {
      const b = await svgBundle(source, dir);
      await assert.rejects(loadDirectory(dir), (e) => e.code === "svg.reference");
      await pageFor(
        b,
        async (page) => {
          await assert.rejects(
            page.evaluate((b) => window.simpresentary.prepare(b.project, b.packets), b),
            /reference|Cyclic/,
          );
        },
        false,
      );
      for (const command of ["validate", "render"]) {
        const target = join(dir, command + ".png");
        await assert.rejects(
          run(
            process.execPath,
            [
              resolve("packages/tools/dist/cli.js"),
              command,
              "--project",
              join(dir, "project.simpresentary.json"),
              ...(command === "render" ? ["--out", target] : []),
            ],
            { timeout: 5000 },
          ),
          (e) => {
            assert.equal(e.code, 1);
            assert.equal(JSON.parse(e.stderr).code, "svg.reference");
            return true;
          },
        );
        await assert.rejects(readFile(target));
        rows.push({ index, command, exit: 1, code: "svg.reference", pngCreated: false });
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  await writeFile(join(out, "svg-rejection-oracle.json"), JSON.stringify(rows, null, 2));
});
test("N-M02 valid forward gradient and shared clip render exact pixels through Live/headless", async () => {
  for (const clip of [false, true]) {
    const source = svg(
        `<rect width="40" height="40" fill="url(#p)"${clip ? ' clip-path="url(#c)"' : ""}/><defs><linearGradient id="p"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient><clipPath id="c"><rect width="20" height="40"/></clipPath></defs>`,
      ),
      dir = await mkdtemp(join(tmpdir(), "simpresentary-svg-normal-"));
    try {
      await svgBundle(source, dir);
      const b = await loadDirectory(dir);
      await pageFor(b, async (page) => {
        const r = await capture(page);
        assert.equal(await pixels(page), clip ? 800 : 1600);
        await save(clip ? "svg-clipped" : "svg-gradient", r);
        await page.evaluate(() => window.simpresentary.play());
        await page.waitForTimeout(30);
        await page.evaluate(() => window.simpresentary.stop());
        assert.equal(
          (await page.evaluate(() => window.simpresentary.inspect())).host.stopped,
          true,
        );
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});
