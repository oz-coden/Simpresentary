import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

async function makeRaw() {
  const raw = JSON.parse(
    await readFile(
      new URL("../examples/phase2/project.simpresentary.json", import.meta.url),
      "utf8",
    ),
  );
  // Retain text/PNG/SVG/camera/HUD and add a deterministic heavy diagram through normal project data.
  raw.objects.push({
    id: "long-text",
    kind: "text",
    space: "screen",
    order: 101,
    base: {
      x: 40,
      y: 160,
      width: 600,
      height: 180,
      text: "構造から、伝わる一枚へ。状態・時間・視点をひとつのモデルで。".repeat(10),
      fontSize: 18,
      lineHeight: 1.5,
      color: "#173c30",
    },
    paint: { fontId: "jp", spans: [{ start: 0, end: 8, color: "#e26a36", weight: 700 }] },
  });
  const count = 300 - raw.objects.length;
  for (let i = 0; i < count; i++)
    raw.objects.push({
      id: "stress" + i,
      kind: i % 3 ? "shape" : "path",
      order: 10,
      base: {
        x: 20 + (i % 20) * 60,
        y: 190 + Math.floor(i / 20) * 24,
        width: 35,
        height: 18,
        color: i % 2 ? "#29614d" : "#e26a36",
        opacity: 0.65,
        strokeWidth: i % 3 ? 0 : 1,
      },
      ...(i % 3
        ? { paint: { shape: i % 2 ? "ellipse" : "rect" } }
        : {
            paint: {
              points: [
                { x: 0, y: 0 },
                { x: 18, y: 15 },
                { x: 35, y: 0 },
              ],
            },
          }),
    });
  raw.animations = Array.from({ length: 50 }, (_, i) => ({
    id: "stress-animation" + i,
    targetId: "stress" + i,
    scope: "Session",
    durationUs: 1000000,
    tracks: [
      {
        property: "rotationDeg",
        composition: "Replace",
        keys: [
          { offsetUs: 0, value: 0 },
          { offsetUs: 1000000, value: 360 },
        ],
      },
    ],
  }));
  raw.entryStateId = "a";
  raw.states = [
    { id: "a", transitions: [{ id: "ab", event: "next", target: "b" }] },
    { id: "b", transitions: [{ id: "ba", event: "next", target: "a" }] },
  ];
  raw.states[0].entry = raw.animations.map((a) => ({ op: "start", id: a.id }));
  raw.states[0].on = [
    { event: "retarget", actions: [{ op: "retarget", id: "stress-animation0" }] },
  ];
  return raw;
}
const roots = [resolve(process.argv[2]), resolve(process.argv[3])];
const implementations = await Promise.all(
  roots.map(async (root) => ({
    C: await import(pathToFileURL(resolve(root, "packages/core/dist/index.js"))),
    P: await import(pathToFileURL(resolve(root, "packages/project/dist/index.js"))),
  })),
);
const rows = [[], []],
  hashes = [];
for (const index of [0, 1, 1, 0]) {
  const { C, P } = implementations[index],
    p = P.compileProject(await makeRaw()),
    r = C.createRuntime(p, { seed: 7 });
  r.advanceTo(1166690);
  for (let i = 0; i < 33; i++)
    r.dispatch({ type: "retarget", timeUs: 1166690, payload: {}, rootSeq: i + 1 });
  hashes.push(r.stateHash());
  for (let i = 0; i < 5; i++) C.restore(p, r.snapshot());
  for (let i = 0; i < 30; i++) {
    const t = performance.now();
    C.restore(p, r.snapshot());
    rows[index].push(performance.now() - t);
  }
}
assert.equal(new Set(hashes).size, 1);
const result = {
  purpose: "Focused reproduction of Snapshot/Exact Restore full-harness p95 outlier",
  method: {
    objects: 300,
    tracks: 50,
    retargets: 33,
    order: ["before", "after", "after", "before"],
    warmupPerBlock: 5,
    samplesPerBlock: 30,
    gc: "No forced GC; original full harness also includes natural GC",
  },
  logicalHash: hashes[0],
  cases: rows.map((samplesMs, index) => {
    const s = [...samplesMs].sort((a, b) => a - b);
    return {
      name: index ? "after" : "before",
      samplesMs,
      p50Ms: s[30],
      p95Ms: s[56],
      maxMs: s[59],
    };
  }),
};
await writeFile(process.argv[4], JSON.stringify(result, null, 2) + "\n");
console.log(
  JSON.stringify(
    result.cases.map(({ samplesMs, ...x }) => x),
    null,
    2,
  ),
);
