import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import * as C from "../../packages/core/dist/index.js";
import { compileProject } from "../../packages/project/dist/index.js";
import {
  launchBrowser,
  loadDirectory,
  previewServer,
  renderCapture,
} from "../../packages/tools/dist/index.js";

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});
async function pageFor(bundle, fn) {
  const server = await previewServer(bundle),
    page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  try {
    await page.goto(server.url + "/?capture=1");
    await page.waitForFunction(() => Boolean(window.simpresentary));
    await page.evaluate(
      (bundle) => window.simpresentary.prepare(bundle.project, bundle.packets),
      bundle,
    );
    return await fn(page, server);
  } finally {
    try {
      await page.close();
    } finally {
      await server.close();
    }
  }
}
const input = (timeUs = 0, dpr = 1) => ({
  timeUs,
  seed: 1,
  options: { width: 960, height: 540, dpr },
});
test("B08 independent pixel oracle: ordered World geometry + Screen HUD + opacity", async () => {
  const project = compileProject({
    schemaVersion: 1,
    projectId: "golden",
    entryStateId: "a",
    logicalViewport: { width: 320, height: 180 },
    states: [{ id: "a" }],
    objects: [
      { id: "camera", kind: "camera", base: { centerX: 120, centerY: 90, zoom: 2 } },
      {
        id: "rectangle",
        kind: "shape",
        base: { x: 80, y: 70, width: 40, height: 20, color: "#ff0000", opacity: 0.5 },
      },
      {
        id: "hud",
        kind: "shape",
        space: "screen",
        base: { x: 0, y: 0, width: 20, height: 10, color: "#0000ff" },
      },
    ],
  });
  await pageFor({ project, packets: [] }, async (page) => {
    const actual = await page.evaluate(
      () =>
        window.simpresentary.capture({
          timeUs: 0,
          seed: 1,
          options: { width: 320, height: 180, dpr: 1, background: "#ffffff" },
        }).png,
    );
    // Independent literal Canvas instructions derived from the declared camera transform.
    // Camera maps rect corners (80,70)..(120,90) to (80,50)..(160,90).
    const expected = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 180;
      const x = c.getContext("2d");
      x.fillStyle = "#ffffff";
      x.fillRect(0, 0, 320, 180);
      x.globalAlpha = 0.5;
      x.fillStyle = "#ff0000";
      x.fillRect(80, 50, 80, 40);
      x.globalAlpha = 1;
      x.fillStyle = "#0000ff";
      x.fillRect(0, 0, 20, 10);
      return c.toDataURL("image/png").split(",")[1];
    });
    assert.equal(actual, expected);
    await writeFile(
      new URL("../../docs/validation/phase2-captures/geometry-golden.png", import.meta.url),
      Buffer.from(actual, "base64"),
    );
  });
});
test("B08 Live Preview and headless CLI pipeline produce byte-identical PNG with pinned assets/fonts", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2", import.meta.url)),
  );
  const command = input(750000),
    headless = await renderCapture(bundle, command);
  await pageFor(bundle, async (page) => {
    const capture = await page.evaluate(
      (command) => window.simpresentary.capture(command),
      command,
    );
    assert.equal(capture.png, headless.png.toString("base64"));
    assert.equal(capture.metadata.logicalHash, headless.metadata.logicalHash);
    assert.equal(capture.metadata.readiness, true);
    assert.equal(capture.metadata.diagnostics.filter((d) => d.severity === "error").length, 0);
    const second = await page.evaluate((command) => window.simpresentary.capture(command), command);
    assert.equal(second.png, capture.png);
    const state = await page.evaluate(() => window.simpresentary.inspect());
    assert.equal(
      state.frame.nodes.length,
      bundle.project.definition.objects.filter((o) => o.kind !== "camera").length,
    );
    assert.ok(state.frame.nodes.some((n) => n.kind === "image"));
    assert.ok(state.frame.nodes.some((n) => n.kind === "svg"));
  });
});
for (const dpr of [1, 2])
  test(
    "B05/B08 viewport/DPR change preserves logical hash and changes backing pixels " + dpr,
    async () => {
      const bundle = await loadDirectory(
        fileURLToPath(new URL("../../examples/phase2/", import.meta.url)),
        "reverse.json",
      );
      await pageFor(bundle, async (page) => {
        const c = await page.evaluate(
          (command) => window.simpresentary.capture(command),
          input(0, dpr),
        );
        const before = c.metadata.logicalHash;
        const view = await page.evaluate(() => {
          const frame = window.simpresentary.resize({
            width: 500,
            height: 500,
            dpr: 2,
            fit: "fit",
          });
          return {
            hash: window.simpresentary.inspect().hash,
            width: document.querySelector("canvas").width,
            height: document.querySelector("canvas").height,
            frame,
          };
        });
        assert.equal(view.hash, before);
        assert.equal(view.width, 1000);
        assert.equal(view.height, 1000);
      });
    },
  );
test("B06 actual Canvas Reverse midpoint has independent expected screen position", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2/", import.meta.url)),
    "reverse.json",
  );
  await pageFor(bundle, async (page) => {
    const capture = await page.evaluate(() =>
      window.simpresentary.capture({
        timeUs: 1500000,
        seed: 1,
        options: { width: 640, height: 360, dpr: 1 },
        operations: [
          { event: { type: "next", payload: {}, timeUs: 0, rootSeq: 1 } },
          {
            event: { type: "back", payload: {}, timeUs: 1000000, rootSeq: 2 },
            visual: { mode: "Reverse" },
          },
        ],
      }),
    );
    assert.equal(capture.metadata.viewEffect.mode, "Reverse");
    const inspect = await page.evaluate(() => {
      const c = document.querySelector("canvas"),
        x = c.getContext("2d");
      return {
        node: window.simpresentary.inspect().frame.nodes[0],
        inside: [...x.getImageData(320, 170, 1, 1).data],
        outside: [...x.getImageData(150, 170, 1, 1).data],
      };
    });
    assert.equal(inspect.node.properties.x, 270);
    assert.deepEqual(inspect.inside, [225, 106, 55, 255]);
    assert.notDeepEqual(inspect.outside, inspect.inside);
    await writeFile(
      new URL("../../docs/validation/phase2-captures/reverse-midpoint.png", import.meta.url),
      Buffer.from(capture.png, "base64"),
    );
  });
});
test("B06 Custom Canvas overlay, interruption, Session pause, and cleanup", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2/", import.meta.url)),
    "reverse.json",
  );
  await pageFor(bundle, async (page) => {
    const out = await page.evaluate(() => {
      const c = window.simpresentary.capture({
        timeUs: 1250000,
        seed: 1,
        options: { width: 640, height: 360, dpr: 1 },
        operations: [
          { event: { type: "next", payload: {}, timeUs: 0, rootSeq: 1 } },
          {
            event: { type: "back", payload: {}, timeUs: 1000000, rootSeq: 2 },
            visual: { mode: "Custom", templateId: "return" },
          },
        ],
      });
      const before = window.simpresentary.inspect();
      window.simpresentary.pause(true);
      window.simpresentary.advanceTo(1400000);
      const paused = window.simpresentary.inspect();
      window.simpresentary.command("next");
      const interrupted = window.simpresentary.inspect();
      window.simpresentary.dispose();
      return {
        out: c,
        before,
        paused,
        interrupted,
        resources: window.simpresentary.inspect().resources,
      };
    });
    assert.equal(out.out.metadata.viewEffect.mode, "Custom");
    assert.equal(out.before.frame.nodes[0].properties.x, 270);
    assert.equal(out.paused.frame.contentUs, out.before.frame.contentUs);
    assert.equal(out.interrupted.frame.stateId, "b");
    assert.equal(out.interrupted.resources.effects, 0);
    assert.equal(out.resources.images, 0);
    assert.equal(out.resources.fonts, 0);
  });
});
test("B07 Japanese rich text/emoji use explicit fonts; unsupported glyph fails capture", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2", import.meta.url)),
  );
  await pageFor(bundle, async (page) => {
    const result = await page.evaluate(() => {
      const a = window.simpresentary.capture({
        timeUs: 0,
        seed: 1,
        options: { width: 960, height: 540, dpr: 1 },
      });
      return {
        fonts: window.simpresentary.inspect().resources.fonts,
        diagnostics: a.metadata.diagnostics,
      };
    });
    assert.equal(result.fonts, 2);
    assert.equal(result.diagnostics.filter((d) => d.severity === "error").length, 0);
  });
  const raw = JSON.parse(
    await readFile(new URL("../../examples/phase2/project.json", import.meta.url), "utf8"),
  );
  raw.objects.find((o) => o.id === "heading").base.text = "𠮷";
  const bad = { project: compileProject(raw), packets: structuredClone(bundle.packets) };
  for (const packet of bad.packets) if (packet.glyphs) packet.glyphs.push(0x20bb7); // Forged cmap metadata cannot override bytes decoded in the browser.
  await assert.rejects(
    renderCapture(bad, input()),
    (e) => e.code === "capture.failed" && e.diagnostics.some((d) => d.code === "font.glyph"),
  );
});
test("B07 browser rejects packet hash mismatch and corrupt image decode", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2", import.meta.url)),
  );
  const bad = structuredClone(bundle);
  bad.packets[0].base64 = "AA==";
  await assert.rejects(renderCapture(bad, input()));
  const bytes = Buffer.alloc(32);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
  const digest = await import("node:crypto").then((c) =>
    c.createHash("sha256").update(bytes).digest("hex"),
  );
  const project = compileProject({
    schemaVersion: 1,
    projectId: "corrupt",
    entryStateId: "a",
    states: [{ id: "a" }],
    assets: [
      {
        id: "a",
        path: "assets/" + digest + ".png",
        sha256: digest,
        bytes: bytes.length,
        mime: "image/png",
      },
    ],
  });
  await assert.rejects(
    renderCapture(
      {
        project,
        packets: [{ id: "a", mime: "image/png", base64: bytes.toString("base64"), sha256: digest }],
      },
      input(),
    ),
  );
});
test("B09 capture provenance and complete Log rejection survive headless transport", async () => {
  const bundle = await loadDirectory(
      fileURLToPath(new URL("../../examples/phase2/", import.meta.url)),
      "reverse.json",
    ),
    r = C.createRuntime(bundle.project, { seed: 42 });
  r.dispatch({ type: "next", payload: {}, timeUs: 0, rootSeq: 1 });
  r.advanceTo(500000);
  const log = r.exportLog(),
    out = await renderCapture(bundle, { ...input(500000), log });
  assert.equal(out.metadata.seed, 42);
  assert.equal(out.metadata.logicalHash, r.stateHash());
  assert.equal(out.metadata.initial.kind, "log");
  assert.equal(
    out.metadata.browserVersion,
    process.platform === "win32" ? "143.0.7499.4" : "143.0.7499.0",
  );
  delete log.end;
  await assert.rejects(renderCapture(bundle, { ...input(500000), log }));
});
test("B10 RAF progression and a hidden-time jump retain all logical ticks across catch-up frames", async () => {
  const project = compileProject({
    schemaVersion: 1,
    projectId: "catchup",
    entryStateId: "a",
    variables: [{ id: "n", type: "number", initial: 0 }],
    states: [{ id: "a" }],
    simulation: { stepUs: 1000, actions: [{ op: "increment", variable: "n", by: 1 }] },
    budget: { boundaries: 40 },
  });
  await pageFor({ project, packets: [] }, async (page) => {
    await page.evaluate(() =>
      window.simpresentary.capture({
        timeUs: 0,
        seed: 1,
        options: { width: 320, height: 180, dpr: 1 },
      }),
    );
    const values = await page.evaluate(() => {
      const states = [];
      for (let i = 0; i < 32; i++) {
        const s = window.simpresentary.advanceTo(1000000);
        states.push(s);
        if (!s.backlog) break;
      }
      const snapshot = window.simpresentary.inspect().snapshot;
      return { states, snapshot };
    });
    assert.equal(values.states.length, 32);
    assert.equal(values.snapshot.state.content.variables.n, 1000);
    assert.equal(values.states.at(-1).backlog, false);
    await page.evaluate(() => window.simpresentary.play());
    await page.waitForTimeout(100);
    await page.evaluate(() => window.simpresentary.stop());
    assert.ok(
      (await page.evaluate(() => window.simpresentary.inspect().snapshot.state.t)) > 1000000,
    );
  });
});
test("B04/B07 repeated preparation and disposal release browser resource references", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2", import.meta.url)),
  );
  await pageFor(bundle, async (page) => {
    const counts = await page.evaluate(async (bundle) => {
      const out = [];
      for (let i = 0; i < 5; i++) {
        await window.simpresentary.prepare(bundle.project, bundle.packets);
        window.simpresentary.capture({
          timeUs: i * 10000,
          seed: 1,
          options: { width: 640, height: 360, dpr: 1 },
        });
        out.push(window.simpresentary.inspect().resources);
        window.simpresentary.dispose();
        out.push(window.simpresentary.inspect().resources);
      }
      return out;
    }, bundle);
    for (let i = 0; i < counts.length; i++) assert.equal(counts[i].images, i % 2 ? 0 : 2);
  });
});
test("B04 actual Canvas Path2D and group clip isolate object drawing state", async () => {
  const project = compileProject({
    schemaVersion: 1,
    projectId: "path-clip",
    entryStateId: "a",
    logicalViewport: { width: 200, height: 120 },
    states: [{ id: "a" }],
    objects: [
      {
        id: "path",
        kind: "path",
        base: { width: 120, height: 120 },
        paint: { path: "M20 20 L100 20 L60 90 Z", fill: "#ff0000" },
      },
      {
        id: "clip",
        kind: "group",
        order: 1,
        base: { x: 130, y: 10, width: 40, height: 40 },
        paint: { clip: true },
      },
      {
        id: "child",
        parentId: "clip",
        kind: "shape",
        base: { width: 100, height: 100, color: "#0000ff" },
      },
    ],
  });
  await pageFor({ project, packets: [] }, async (page) => {
    const data = await page.evaluate(() => {
      window.simpresentary.capture({
        timeUs: 0,
        seed: 1,
        options: { width: 200, height: 120, dpr: 1, background: "#ffffff" },
      });
      const c = document.querySelector("canvas").getContext("2d");
      return [
        [60, 40],
        [130, 20],
        [169, 49],
        [175, 25],
        [135, 60],
      ].map(([x, y]) => [...c.getImageData(x, y, 1, 1).data]);
    });
    assert.deepEqual(data, [
      [255, 0, 0, 255],
      [0, 0, 255, 255],
      [0, 0, 255, 255],
      [255, 255, 255, 255],
      [255, 255, 255, 255],
    ]);
  });
});
test("B04 Canvas follows create/remove and Back restores the same object instance", async () => {
  const bundle = await loadDirectory(
    fileURLToPath(new URL("../../examples/phase2", import.meta.url)),
    "lifecycle.json",
  );
  await pageFor(bundle, async (page) => {
    const stages = await page.evaluate(() => {
      window.simpresentary.capture({
        timeUs: 0,
        seed: 1,
        options: { width: 640, height: 360, dpr: 1, background: "#ffffff" },
      });
      window.simpresentary.command("next");
      const created = window.simpresentary.inspect().frame.nodes.find((n) => n.id === "created");
      const canvas = document.querySelector("canvas"),
        pixel = () => [...canvas.getContext("2d").getImageData(350, 180, 1, 1).data],
        a = pixel();
      window.simpresentary.command("next");
      const removed = {
        nodes: window.simpresentary.inspect().frame.nodes.map((n) => n.id),
        pixel: pixel(),
      };
      window.simpresentary.command("back");
      return {
        created,
        a,
        removed,
        restored: window.simpresentary.inspect().frame.nodes.find((n) => n.id === "created"),
        b: pixel(),
      };
    });
    assert.equal(stages.created.uid, stages.restored.uid);
    assert.equal(stages.created.properties.x, 300);
    assert.deepEqual(stages.a, [69, 135, 115, 255]);
    assert.deepEqual(stages.b, stages.a);
    assert.equal(stages.removed.nodes.includes("created"), false);
    assert.deepEqual(stages.removed.pixel, [255, 255, 255, 255]);
  });
});
