import assert from "node:assert/strict";
import test from "node:test";
import { launchBrowser } from "@simpresentary/tools";
import { build } from "esbuild";

test("Incremental Canvas matches a clean full render across overlaps, removals, transforms and resize", async (t) => {
  const js = await build({
    stdin: {
      contents:
        'import {createFrameRenderer,drawFrame} from "@simpresentary/browser";Object.assign(window,{createFrameRenderer,drawFrame});',
      resolveDir: process.cwd(),
    },
    write: false,
    bundle: true,
    platform: "browser",
    format: "iife",
  });
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addScriptTag({ content: js.outputFiles[0].text });
  const stats = await page.evaluate(async () => {
    const a = document.createElement("canvas"),
      b = document.createElement("canvas");
    const renderer = window.createFrameRenderer(a);
    const image = new Image();
    image.src =
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="20"><circle cx="10" cy="10" r="9" fill="#0080ff"/></svg>',
      );
    await image.decode();
    const media = {
      ready: true,
      images: new Map([["icon", image]]),
      fonts: new Map(),
      formulas: new Map(),
    };
    const pixels = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const results = [];
    function compare(nodes, options, background = "#f9eccf") {
      const frame = { width: 360, height: 200, background, nodes };
      const result = renderer.draw(frame, media, options);
      window.drawFrame(b, frame, media, options);
      const x = pixels(a),
        y = pixels(b);
      let count = 0,
        pos = -1;
      for (let i = 0; i < x.length; i++)
        if (x[i] !== y[i]) {
          count++;
          pos = i;
        }
      if (count)
        throw Error(
          JSON.stringify({
            index: results.length,
            count,
            pos: [Math.floor(pos / 4) % a.width, Math.floor(pos / (a.width * 4))],
            result,
          }),
        );
      results.push(result);
      return result.mode;
    }
    const node = (object, x, y, paint = {}, opacity = 1, angle = 0) => ({
      object,
      paint,
      opacity,
      screen: [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), x, y],
    });
    const base = node(
      { kind: "rect", width: 195, height: 122, radius: 30 },
      23,
      15,
      { fill: "#ff88bb", stroke: "#007020", strokeWidth: 7 },
      0.6,
      0.12,
    );
    const far = node({ kind: "rect", width: 28, height: 40 }, 300, 47);
    const label = node({ kind: "text", text: "**Ink** あ" }, 72, 95, { fontSize: 17 });
    const icon = node({ kind: "image", asset: "icon", width: 22, height: 25 }, 118, 95);
    const disk = (x, opacity) =>
      node(
        { kind: "ellipse", width: 32, height: 28 },
        x,
        64,
        { fill: "#0788ff80", stroke: "#109822", strokeWidth: 3.2 },
        opacity,
        0.44,
      );
    const line = (x) =>
      node(
        {
          kind: "line",
          points: [
            { x: 0, y: 0 },
            { x: 25, y: 58 },
            { x, y: 32 },
          ],
        },
        72,
        64,
        { stroke: "#10224a", strokeWidth: 4 },
        0.8,
      );
    for (const opts of [
      { width: 360, height: 200, dpr: 1 },
      { width: 403, height: 240, dpr: 1.5 },
      { width: 332, height: 191, dpr: 2, fit: "fill" },
    ]) {
      const list = [base, far, label, icon, disk(54, 1), line(51)];
      compare(list, opts);
      compare(structuredClone(list), opts);
      for (let i = 0; i < 9; i++) {
        list[4] = disk(54 + i * 9.125, 0.83);
        compare([...list], opts);
      }
      compare([base, far, label, icon, list[4], line(86)], opts);
      compare([base, far, label, icon, list[4]], opts);
      compare([base, far, label, list[4], icon], opts);
      compare([base, far, label], opts);
      compare([base, far, { ...label, paint: { fontSize: 21 } }], opts);
      compare([base, far], opts, "#ddddee");
      const edge = node(
        { kind: "ellipse", width: 44, height: 30 },
        -6,
        -10,
        { fill: "#191970" },
        0.8,
      );
      compare([base, far, edge], opts, "#ddddee");
      compare([base, far, { ...edge, opacity: 0.9 }], opts, "#ddddee");
      const rich = node(
        { kind: "text", text: "*fŷ* A\n日本語" },
        154,
        75,
        { fontSize: 16, align: "center" },
        1,
        0.11,
      );
      compare([base, far, rich], opts);
      const moved = { ...rich, screen: [0.9, 0.4, -0.4, 0.9, 170, 88] };
      if (compare([base, far, moved], opts) !== "partial") throw Error("expected text movement");
      compare([base, far, { ...moved, opacity: 0.2 }], opts);
      compare([base, far], opts);
      renderer.reset();
      compare([base, far], opts, "#ddddee");
    }
    return results;
  });
  assert.equal(stats[0].mode, "full");
  assert.equal(stats[1].mode, "skip");
  assert.equal(stats[2].mode, "partial");
  assert.ok(stats[2].pixels < stats[0].pixels / 10);
  assert.ok(stats[2].nodes < stats[0].nodes);
  assert.equal(stats.at(-1).mode, "full");
});
