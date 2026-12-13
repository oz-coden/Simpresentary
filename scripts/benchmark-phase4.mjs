import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { compileProject, projectJson } from "@simpresentary/project";
import {
  batch,
  contactSheet,
  flow,
  inspect,
  loadDirectory,
  plan,
  rect,
  renderCapture,
  revision,
  saveProject,
} from "@simpresentary/tools";
import { build } from "../examples/phase4/create.ts";
import { native } from "../packages/tools/dist/windows.js";

const report = {
  node: process.version,
  cpu: cpus()[0].model,
  platform: process.platform,
  cases: [],
};
const handles = async () =>
  process.platform === "win32" ? native().handles() : (await readdir("/proc/self/fd")).length;
const options = { width: 960, height: 540, dpr: 1 };
const input = { timeUs: 0, seed: 1, options };
const routes = JSON.parse(await readFile("examples/phase4/plan.json"));
for (const heavy of [false, true]) {
  const d = await mkdtemp(join(tmpdir(), "simpresentary-measure-"));
  const times = {};
  const run = async (key, fn) => {
    const start = performance.now(),
      value = await fn();
    times[key] = performance.now() - start;
    return value;
  };
  try {
    const initial = await loadDirectory("examples/phase4");
    const generated = await run("generate", () => {
      const doc = projectJson(compileProject(build()));
      if (heavy) {
        const count = 300 - doc.objects.length;
        for (let i = 0; i < count; i++) {
          doc.objects.push(rect("dot" + i, 20 + i * 4, 550, 2, 2, "#448888"));
          if (i < 47) {
            const id = "move" + i;
            doc.animations.push(flow(id, "dot" + i, 20 + i * 4, 50 + i * 4, 1000000));
            doc.states.find((s) => s.id === "intro").entry.push({ op: "start", id });
          }
        }
      }
      return compileProject(doc);
    });
    const bundle = { project: generated, packets: initial.packets };
    const frame = await run("validateDraw", () => renderCapture(bundle, input));
    const before = await handles();
    await run("inspect", () => inspect(generated, 1));
    const change = { ...generated.definition.objects.find((o) => o.id === "caption") };
    change.base = { ...change.base, x: 101 };
    const patch = {
      baseHash: generated.hash,
      operations: [{ op: "set", collection: "objects", id: "caption", value: change }],
    };
    const revise = (dry) => revision(generated, patch, "examples/phase4", dry);
    const preview = await run("patchDry", () => revise(true));
    const applied = await run("patchApply", () => revise(false));
    assert.equal(preview.report.afterHash, applied.report.afterHash);
    await run("saveSplit", () => saveProject(applied.bundle, join(d, "deck.json"), true));
    assert.equal((await loadDirectory(d, "deck.json")).project.hash, applied.report.afterHash);
    const selected = plan(generated, routes, input);
    await run("single", () => renderCapture(bundle, input));
    const captures = await run("batch8", () => batch(bundle, selected, d));
    assert.ok(captures.valid);
    const review = await run("review8", () => batch(bundle, selected));
    assert.ok(review.valid);
    assert.deepEqual(
      review.results.map((x) => x.sha256),
      captures.results.map((x) => x.sha256),
    );
    await run("sheet", () => contactSheet(join(d, "batch.json"), d, 2, 480, 16, 2));
    const after = await handles();
    const temporary = (await readdir(d, { recursive: true })).filter((p) => p.endsWith(".tmp"));
    assert.deepEqual(temporary, []);
    report.cases.push({
      objects: generated.definition.objects.length,
      tracks: generated.definition.animations.flatMap((a) => a.tracks).length,
      browser: frame.metadata.browserVersion,
      times,
      prepareMs: captures.prepareMs,
      handles: [before, after],
      nodePeakKiB: process.resourceUsage().maxRSS,
      temporary,
    });
  } finally {
    await rm(d, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(report, null, 2));
