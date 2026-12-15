import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { applyPatch, compileProject, projectJson } from "@simpresentary/project";
import {
  arrow,
  candidates,
  flow,
  focus,
  inspect,
  loadDirectory,
  minimal,
  ms,
  openProject,
  operations,
  plan,
  reveal,
  saveProject,
} from "@simpresentary/tools";
import { build } from "../../examples/phase4/create.ts";

const dir = async (t) => {
  const d = await mkdtemp(join(tmpdir(), "author-発表-"));
  t.after(() => rm(d, { recursive: true, force: true }));
  return d;
};
const cli = async (...args) => {
  try {
    return JSON.parse(
      (
        await promisify(execFile)(process.execPath, [
          "packages/tools/dist/cli.js",
          ...args,
          "--json",
        ])
      ).stdout,
    );
  } catch (e) {
    assert.equal(e.code, 1);
    return JSON.parse(e.stdout);
  }
};
const example = await loadDirectory("examples/phase4");
const doc = projectJson(example.project);
const patch = JSON.parse(await readFile("examples/phase4/fix.json"));
const draft = compileProject(build(true));
test("D01/D04/D05 typed sample and editable presets", () => {
  assert.equal(compileProject(build()).hash, example.project.hash);
  assert.equal(applyPatch(draft, patch).project.hash, example.project.hash);
  const p = minimal();
  p.objects.push(arrow("edge", 60, 60, 200, "#008866"));
  p.animations = [flow("run", "edge", 40, 180, ms(900)), reveal("show", "edge", ms(300))];
  assert.equal(compileProject(p).definition.objects.length, 3);
  assert.equal(focus("pan", 0, 200, ms(400)).durationUs, 400000);
  assert.throws(() => ms(0.001));
  assert.throws(() => ms(Number.MAX_SAFE_INTEGER));
});
for (const [name, mutate] of [
  ["duplicate", (d) => d.objects.push(d.objects[0])],
  [
    "parent",
    (d) => {
      d.objects[0].parentId = "missing";
    },
  ],
  [
    "unit",
    (d) => {
      d.animations[0].durationUs = 1.25;
    },
  ],
  [
    "type",
    (d) => {
      d.objects[0].base.x = "42";
    },
  ],
  [
    "private dependency",
    (d) => {
      d.assets[0].access = "presenter";
    },
  ],
])
  test("D03 rejects " + name, () => {
    const d = structuredClone(doc);
    mutate(d);
    assert.throws(() => compileProject(d));
  });
test("D02/D03 init and select, private notes withheld, no overwrite", async (t) => {
  const d = await dir(t),
    out = join(d, "new");
  const result = await cli(
    "init",
    "--out",
    out,
    "--script",
    "Never print these notes",
    "--entry",
    "hello",
    "--seed",
    "17",
  );
  assert.equal(result.valid, true);
  const bytes = await readFile(join(out, "project.simpresentary.json"));
  assert.equal((await cli("init", "--out", out)).valid, false);
  assert.deepEqual(await readFile(join(out, "project.simpresentary.json")), bytes);
  const info = await cli("inspect", "--project", out, "--kind", "notes", "--id", "intro");
  assert.ok(info.entries[0].hasScript);
  assert.doesNotMatch(JSON.stringify(info), /Never print/);
  assert.equal(info.initial.stateId, "hello");
  assert.equal((await cli("validate", "--project", out)).projectHash, result.projectHash);
  assert.equal((await cli("presets", "--help")).valid, true);
});
test("D06/D07 patch dry run, stale, broken transaction, collision and apply", async (t) => {
  const d = await dir(t),
    source = join(d, "source"),
    output = join(d, "new"),
    file = join(d, "patch.json");
  await saveProject({ ...example, project: draft }, source);
  const bytes = await readFile(join(source, "project.simpresentary.json")),
    args = ["patch", "--project", source, "--patch", file];
  await writeFile(file, JSON.stringify(patch));
  const initial = await readdir(d);
  const preview = await cli(...args, "--dry-run");
  assert.equal(preview.afterHash, example.project.hash);
  assert.deepEqual(await readdir(d), initial);
  assert.equal((await cli(...args, "--out", source)).valid, false);
  for (const bad of [
    { ...patch, baseHash: "stale" },
    {
      ...patch,
      operations: [...patch.operations, { op: "remove", collection: "objects", id: "camera" }],
    },
  ]) {
    await writeFile(file, JSON.stringify(bad));
    const res = await cli(...args, "--out", output);
    assert.equal(res.valid, false);
    assert.ok(res.diagnostics.length);
    await assert.rejects(readFile(output));
  }
  await writeFile(file, JSON.stringify(patch));
  assert.equal((await cli(...args, "--out", output)).afterHash, preview.afterHash);
  assert.deepEqual(await readFile(join(source, "project.simpresentary.json")), bytes);
  assert.equal((await openProject(output)).project.hash, preview.afterHash);
  for (const flags of [["--dry-run", "--in-place"], ["--out", join(d, "copy"), "--in-place"], []])
    assert.equal((await cli(...args, ...flags)).code, "cli.output");
  assert.equal((await cli(...args, "--in-place")).afterHash, preview.afterHash);
  assert.deepEqual(await readFile(join(source, "project.simpresentary.json.bak")), bytes);
  assert.equal((await cli(...args, "--in-place")).code, "patch.conflict");
  assert.equal((await openProject(source)).project.hash, preview.afterHash);
  assert.ok(!(await readdir(d)).some((p) => p.endsWith(".tmp")));
});
test("D08 single manifest retains access, notes, asset hash and stable IDs", async (t) => {
  const d = await dir(t);
  const compiled = compileProject({
    ...doc,
    variables: [
      ...doc.variables,
      { id: "hidden", type: "boolean", initial: false, access: "presenter" },
    ],
  });
  const bundle = { ...example, project: compiled };
  await saveProject(bundle, join(d, "deck"));
  const reloaded = await loadDirectory(join(d, "deck"));
  assert.equal(reloaded.project.hash, compiled.hash);
  assert.deepEqual(reloaded.project.definition, compiled.definition);
  assert.deepEqual(
    (await readdir(join(d, "deck"))).filter((x) => x.endsWith(".json")),
    ["project.simpresentary.json"],
  );
});
const base = { seed: 1, timeUs: 0, options: { width: 960, height: 540, dpr: 1 } };
test("D10 static guarded paths, loops and omissions", () => {
  assert.ok(inspect(example.project, 1).graph.some((t) => t.guarded));
  assert.ok(candidates(example.project, 6, 1).truncated);
  assert.ok(candidates(example.project, 1).paths.some((p) => p.stop === "depth"));
  const loop = compileProject({
    schemaVersion: 1,
    projectId: "loop",
    entryStateId: "a",
    states: [
      { id: "a", transitions: [{ id: "again", event: "next", target: "a", reenter: true }] },
    ],
  });
  assert.equal(candidates(loop).paths[0].stop, "loop");
  assert.throws(() => candidates(loop, 100));
  assert.throws(() => operations(Array(257).fill({ advanceUs: 1 })));
});
for (const [name, captures] of Object.entries({
  duplicate: [
    { id: "case", timeUs: 0 },
    { id: "Case", timeUs: 0 },
  ],
  time: [{ id: "x", timeUs: -1 }],
  unknown: [{ id: "a", timeUs: 0, timeMs: 50 }],
  empty: [],
  missing: [{ id: "one", pathId: "other", timeUs: 0 }],
  reserved: [{ id: "con", timeUs: 0 }],
}))
  test("D10/D11 plan rejects " + name, () =>
    assert.throws(() => plan(example.project, { version: 1, captures }, base)),
  );
test("D11/D12 real batch, partial failure, review, bounded sheet and hashes", async (t) => {
  const d = await dir(t),
    p = join(d, "plan.json"),
    args = ["--project", "examples/phase4/project.simpresentary.json", "--plan", p];
  await writeFile(
    p,
    JSON.stringify({
      version: 1,
      captures: [
        { id: "a", timeUs: 0 },
        { id: "bad", timeUs: 0, expect: { stateId: "end" } },
        { id: "b", timeUs: 0 },
        { id: "skipped", timeUs: 1 },
      ],
    }),
  );
  const r = await cli("batch", ...args, "--limit", "3", "--out", d);
  assert.equal(r.valid, false);
  assert.deepEqual(r.omitted, ["skipped"]);
  assert.deepEqual(
    r.results.map((x) => x.valid),
    [true, false, true],
  );
  assert.equal(r.results[0].sha256, r.results[2].sha256);
  assert.doesNotMatch(JSON.stringify(r), /受付|checkpoint|capability/);
  const sheet = ["contact-sheet", "--manifest", join(d, "batch.json"), "--out", d];
  const s = await cli(...sheet, "--columns", "1", "--rows", "1");
  assert.equal(s.pages.length, 2);
  assert.equal(s.pages[1].tiles[0].file, "b.png");
  assert.equal(
    (await cli(...sheet, "--rows", "8", "--columns", "6", "--tile-width", "1200")).code,
    "sheet.budget",
  );
  const before = await readFile(join(d, "sheet-01.png"));
  assert.equal((await cli(...sheet)).valid, false);
  assert.deepEqual(await readFile(join(d, "sheet-01.png")), before);
  await writeFile(join(d, "a.png"), "changed");
  assert.equal((await cli(...sheet)).code, "sheet.png");
  const clean = await cli(
    "review",
    "--project",
    "examples/phase4/project.simpresentary.json",
    "--plan",
    "examples/phase4/plan.json",
  );
  assert.equal(clean.valid, true);
  assert.deepEqual(clean.diagnostics, []);
  assert.equal(clean.results[6].viewEffect.mode, "Custom");
  assert.equal(clean.results[6].epoch, 1);
});
test("D02/D07 font override and repeated creation conflict", async (t) => {
  const d = await dir(t),
    file = join(d, "talk");
  const font = example.project.definition.assets[0].path;
  const args = [
    "init",
    "--out",
    file,
    "--font",
    join("examples/phase4", font),
    "--title",
    "日本語",
  ];
  assert.equal((await cli(...args)).valid, true);
  const files = await readdir(d);
  assert.equal((await cli(...args)).code, "save.exists");
  assert.deepEqual(await readdir(d), files);
});
test("D09 CLI refuses contradictory origins, ambiguous state and incomplete runtime input", async (t) => {
  const d = await dir(t),
    bad = join(d, "bad.json");
  await writeFile(bad, "null");
  const args = [
    "inspect",
    "--project",
    "examples/phase2/reverse/project.simpresentary.json",
    "--kind",
    "runtime",
  ];
  assert.equal((await cli(...args, "--state", "b")).code, "capture.ambiguous");
  assert.equal((await cli(...args, "--seed", "0", "--log", bad)).code, "capture.ambiguous");
  assert.equal((await cli(...args, "--snapshot", bad)).code, "capture.origin");
  assert.equal((await cli(...args, "--log", bad)).code, "capture.origin");
});
test("D15 shared Phase 3 invocation accepts --out for read-only commands without writing", async (t) => {
  const d = await dir(t);
  for (const op of ["validate", "inspect"]) {
    const res = await cli(
      op,
      "--project",
      "examples/phase3/project.simpresentary.json",
      "--out",
      join(d, "結果 1.png"),
    );
    assert.equal(res.valid, true);
  }
  assert.deepEqual(await readdir(d), []);
});

test("D03/D06 reject malformed JSON bytes before editing, preserve literal U+FFFD", async (t) => {
  const d = await dir(t),
    source = join(d, "project.simpresentary.json"),
    file = join(d, "edit.json"),
    out = join(d, "out");
  const note = { id: "n1", script: "AAA_\uFFFD_BBB" };
  const doc = {
    schemaVersion: 1,
    projectId: "simple",
    entryStateId: "a",
    states: [{ id: "a", notesRef: "n1" }],
    notes: [note],
  };
  const corrupt = (value) => {
    const bytes = Buffer.from(JSON.stringify(value).replace("\uFFFD", "X"));
    bytes[bytes.indexOf("X")] = 0xff;
    return bytes;
  };
  const bad = { code: "json.unicode" };
  await writeFile(source, corrupt(doc));
  await assert.rejects(openProject(source), bad);
  await writeFile(source, JSON.stringify(doc));
  const { project } = await openProject(source);
  assert.equal(project.definition.notes[0].script, note.script);
  const edit = {
    baseHash: project.hash,
    operations: [
      { op: "set", collection: "notes", id: "n1", value: { ...note, script: "new \uFFFD" } },
    ],
  };
  const args = ["patch", "--project", source, "--patch", file];
  await writeFile(file, corrupt(edit));
  for (const mode of [["--dry-run"], ["--out", out]])
    assert.equal((await cli(...args, ...mode)).code, bad.code);
  await assert.rejects(readFile(out), { code: "ENOENT" });
  await writeFile(file, JSON.stringify(edit));
  assert.equal((await cli(...args, "--out", out)).valid, true);
  assert.equal((await openProject(out)).project.definition.notes[0].script, "new \uFFFD");
  assert.equal((await openProject(source)).project.hash, project.hash);
});

test("D15 outer filenames round-trip independently of internal path restrictions", async (t) => {
  const d = await dir(t),
    file = join(d, "発表 1");
  const init = await cli("init", "--out", file);
  assert.equal(init.valid, true);
  assert.equal((await openProject(file)).project.hash, init.projectHash);
  const copy = join(d, "my talk");
  await saveProject(await openProject(file), copy);
  const bundle = await openProject(copy);
  assert.equal(bundle.project.hash, init.projectHash);
  await assert.rejects(saveProject(bundle, file), { code: "save.exists" });
  for (const name of ["CON.json", "com¹.json", "aux .json", "bad:name.json"]) {
    await assert.rejects(saveProject(bundle, join(d, name)), { code: "path.invalid" });
  }
  const manifest = JSON.parse(await readFile(join(file, "project.simpresentary.json")));
  manifest.assets[0].path = "assets/発表 1.ttf";
  await writeFile(join(file, "project.simpresentary.json"), JSON.stringify(manifest));
  await assert.rejects(openProject(join(file, "project.simpresentary.json")), {
    code: "schema.pattern",
  });
});

test("D10 only explicit references among selected samples consume named paths", () => {
  const paths = { origin: [{ advanceUs: 0 }], Origin: [], toString: [], alone: [] };
  const captures = [
    { id: "alone", timeUs: 0 },
    { id: "prefix", timeUs: 0, pathId: "origin", steps: 0 },
    { id: "third", timeUs: 0, pathId: "toString" },
  ];
  const select = (limit) => plan(example.project, { version: 1, paths, captures }, base, limit);
  assert.deepEqual(select(1).unusedPaths, Object.keys(paths));
  assert.deepEqual(select(2).unusedPaths, ["Origin", "toString", "alone"]);
  assert.deepEqual(select(3).unusedPaths, ["Origin", "alone"]);
  assert.deepEqual(select(1).items[0].input.operations, []);
  assert.throws(
    () => plan(example.project, { version: 1, paths: {}, captures: [captures[2]] }, base),
    { code: "plan.path" },
  );
});

test("D11 use rounded canvas pixels for batch admission and sheet input", async (t) => {
  const d = await dir(t),
    file = join(d, "plan.json");
  await writeFile(file, JSON.stringify({ version: 1, captures: [{ id: "one", timeUs: 0 }] }));
  const batch = (w, h, dpr) =>
    cli(
      "batch",
      "--project",
      "examples/phase2/reverse/project.simpresentary.json",
      "--plan",
      file,
      "--out",
      d,
      "--width",
      String(w),
      "--height",
      String(h),
      "--dpr",
      String(dpr),
    );
  for (const args of [
    [3266, 2177, 1.5],
    [1, 4, 0.1],
  ])
    assert.equal((await batch(...args)).code, "viewport.budget");
  assert.deepEqual(await readdir(d), ["plan.json"]);
  assert.equal((await batch(4000, 4000, 1.0001)).valid, true);
  const png = await readFile(join(d, "one.png"));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [4000, 4000]);
  assert.equal(
    (await cli("contact-sheet", "--manifest", join(d, "batch.json"), "--out", d)).valid,
    true,
  );
});
