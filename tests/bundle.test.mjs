import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { canonical } from "@simpresentary/core";
import { compileProject, compileRevision } from "@simpresentary/project";
import {
  loadBackup,
  loadDirectory,
  MANIFEST,
  openProject,
  saveProject,
} from "@simpresentary/tools";
import { applyChange } from "../packages/project/edits.mjs";
import { workspace } from "../packages/tools/editor/workspace.mjs";

function projectJson(p) {
  return structuredClone(p.definition);
}
async function change(w, id) {
  const { project, version } = await w.command({ op: "read" });
  return w.command({
    op: "edit",
    json: JSON.stringify({ ...project.definition, projectId: id }),
    version,
  });
}
async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), "bundle-発表 "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("CLI and Studio create, edit, save, reopen and start a local presentation without a browser binary", async (t) => {
  const dir = await folder(t);
  const source = join(dir, "original");
  process.env.SIMPRESENTARY_CHROMIUM = join(dir, "missing-browser");
  const cli = (...args) =>
    JSON.parse(
      execFileSync(process.execPath, ["packages/tools/dist/cli.js", ...args], {
        encoding: "utf8",
      }),
    );
  cli("copy", "--project", "examples/network", "--out", source);
  const initial = cli("validate", "--project", source);
  const w = await workspace({ dir, name: "original", presentation: { save() {} } });
  t.after(() => w.close());
  const state = await w.command({ op: "read" });
  assert.equal(state.project.hash, initial.hash);
  const next = await change(w, "extra");
  assert.notEqual(next.project.hash, initial.hash);
  await assert.rejects(w.command({ op: "save", name: "original", version: next.version }), {
    code: "save.exists",
  });
  assert.equal((await w.command({ op: "read" })).dirty, true);
  const saved = await w.command({ op: "save", name: "発表 2", version: next.version });
  assert.equal(saved.dirty, false);
  const copy = join(dir, "発表 2");
  assert.equal(cli("validate", "--project", copy).hash, next.project.hash);
  assert.equal((await openProject(join(copy, MANIFEST))).project.hash, next.project.hash);
  assert.equal((await openProject(source)).project.hash, initial.hash);
  const live = await w.command({ op: "start", version: saved.version });
  assert.equal((await fetch(live.presenter)).status, 200);
  await w.command({ op: "stop", version: live.version });
});

test("two IDs share one external asset and independent revisions survive corruption", async (t) => {
  const dir = await folder(t);
  const bundle = await loadDirectory("examples/network");
  const doc = projectJson(bundle.project);
  doc.assets.push({ ...doc.assets[0], id: "second", fontFamily: "Second" });
  const shared = {
    project: compileProject(doc),
    packets: [...bundle.packets, { ...bundle.packets[0], id: "second" }],
  };
  const root = join(dir, "deck");
  await saveProject(shared, root);
  assert.equal((await readdir(join(root, "assets"))).length, 1);
  assert.ok(!(await readFile(join(root, MANIFEST), "utf8")).includes("base64"));
  const fresh = await loadDirectory(root);
  assert.equal(fresh.packets[1].fontFamily, "Second");
  assert.equal(fresh.project.hash, shared.project.hash);
  const copy = join(dir, "copy");
  await saveProject(fresh, copy);
  const path = join(copy, doc.assets[0].path);
  const data = await readFile(path);
  data[10] ^= 1;
  await writeFile(path, data);
  await assert.rejects(loadDirectory(copy), { code: "asset.hash" });
  assert.equal((await loadDirectory(root)).project.hash, shared.project.hash);
});

test("failed writes remove only the new revision and concurrent saves cannot replace each other", async (t) => {
  const dir = await folder(t);
  const bundle = await loadDirectory("examples/network");
  const root = join(dir, "same");
  const results = await Promise.allSettled([saveProject(bundle, root), saveProject(bundle, root)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "save.exists");
  await access(join(root, bundle.project.definition.assets[0].path));
  const before = await readFile(join(root, MANIFEST));
  const incomplete = join(dir, "partial");
  await assert.rejects(
    saveProject({ ...bundle, packets: bundle.packets.slice(0, -1) }, incomplete),
    { code: "save.asset" },
  );
  await assert.rejects(access(incomplete), { code: "ENOENT" });
  assert.deepEqual(await readFile(join(root, MANIFEST)), before);
  assert.equal((await loadDirectory(root)).project.hash, bundle.project.hash);
});

test("reject linked directories and unsafe Studio names, distinguish missing inputs", async (t) => {
  const dir = await folder(t);
  const w = await workspace({ dir });
  t.after(() => w.close());
  for (const name of ["../other", "..", "C:other", "CON", "\\\\host", "x/y", "foo."])
    await assert.rejects(w.command({ op: "save", version: 0, name }), { code: "path.invalid" });
  const dest = join(dir, "outside");
  await mkdir(dest);
  const link = join(dir, "link");
  await symlink(dest, link, "junction");
  await assert.rejects(w.command({ op: "open", version: 0, name: "link", discard: true }), {
    code: "path.link",
  });
  await assert.rejects(loadDirectory(dest), { code: "ENOENT" });
  await assert.rejects(saveProject(await loadDirectory("examples/network"), join(link, "new")), {
    code: "path.link",
  });
  assert.deepEqual(await readdir(dest), []);
});

test("bundle limits reject excessive declarations before opening external resources", async (t) => {
  const dir = await folder(t);
  const raw = projectJson((await loadDirectory("examples/network")).project);
  const path = join(dir, MANIFEST);
  for (const [count, bytes] of [
    [1025, 1],
    [9, 32 * 1024 * 1024],
  ]) {
    const assets = Array.from({ length: count }, (_, i) => ({
      ...raw.assets[0],
      id: i === 0 ? "mark" : `font${i}`,
      bytes,
    }));
    await writeFile(path, JSON.stringify({ ...raw, assets }));
    await assert.rejects(loadDirectory(dir), {
      code: count === 1025 ? "schema.invalid" : "asset.budget",
    });
  }
  await writeFile(
    path,
    JSON.stringify({ ...raw, assets: [{ ...raw.assets[0], path: "../private.ttf" }] }),
  );
  await assert.rejects(loadDirectory(dir), { code: "schema.invalid" });
});

test("overwrite rotates one verified backup, rejects stale writers, and retains unused assets", async (t) => {
  const root = join(await folder(t), "deck");
  const first = await loadDirectory("examples/network");
  const second = {
    project: compileProject({
      projectId: "second",
      scenes: [{ id: "only", objects: [], steps: [] }],
    }),
    packets: [],
  };
  const third = {
    project: compileProject({ ...second.project.definition, projectId: "third" }),
    packets: [],
  };
  const file = join(root, MANIFEST);
  const { revision } = await saveProject(first, root);
  const original = await readFile(file);
  const asset = first.project.definition.assets[0].path;
  const unused = await readFile(join(root, asset));
  const results = await Promise.allSettled(
    [second, third].map((b) => saveProject(b, root, revision)),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(
    ["save.conflict", "save.busy"].includes(
      results.find((r) => r.status === "rejected").reason.code,
    ),
  );
  const winner = await loadDirectory(root);
  const next = winner.project.hash === second.project.hash ? third : second;
  assert.deepEqual(await readFile(`${file}.bak`), original);
  assert.deepEqual(await readFile(join(root, asset)), unused);
  assert.equal((await loadBackup(root)).project.hash, first.project.hash);
  await saveProject(winner, root, winner.revision);
  assert.deepEqual(await readFile(`${file}.bak`), original);
  const before = await readFile(file);
  await saveProject(next, root, winner.revision);
  assert.deepEqual(await readFile(`${file}.bak`), before);
  assert.equal((await loadBackup(root)).project.hash, winner.project.hash);
  assert.deepEqual((await readdir(root)).filter((f) => f.startsWith(MANIFEST)).sort(), [
    MANIFEST,
    `${MANIFEST}.bak`,
  ]);
  await assert.rejects(saveProject(first, root, winner.revision), { code: "save.conflict" });
  assert.equal((await loadDirectory(root)).project.hash, next.project.hash);
});

test("whitespace conflicts, unavailable backup and occupied temp never replace the main file", async (t) => {
  const dir = await folder(t);
  const root = join(dir, "deck");
  const file = join(root, MANIFEST);
  await saveProject(await loadDirectory("examples/network"), root);
  const w = await workspace({ dir, name: "deck" });
  t.after(() => w.close());
  const edit = await change(w, "extra");
  const save = () => w.command({ op: "save", version: edit.version });
  const before = await readFile(file);
  await writeFile(file, `${before} `);
  await assert.rejects(save(), { code: "save.conflict" });
  assert.equal(await readFile(file, "utf8"), `${before} `);
  await writeFile(file, before);
  await mkdir(`${file}.bak`);
  await assert.rejects(save(), { code: "path.link" });
  await rm(`${file}.bak`, { recursive: true });
  await assert.rejects(access(`${file}.tmp`), { code: "ENOENT" });
  await writeFile(`${file}.tmp`, "reserved");
  await assert.rejects(save(), { code: "save.busy" });
  assert.equal(await readFile(`${file}.tmp`, "utf8"), "reserved");
  assert.deepEqual(await readFile(file), before);
  assert.equal((await w.command({ op: "read" })).dirty, true);
  await rm(`${file}.tmp`);
  assert.equal((await save()).dirty, false);
  assert.deepEqual(await readFile(`${file}.bak`), before);
});

test("Studio recovers a committed edit and its new external asset across restarts, including before first save", async (t) => {
  const dir = await folder(t);
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  );
  const w = await workspace({ dir });
  const edited = await w.command({
    op: "asset",
    id: "art",
    suffix: "svg",
    data: svg.toString("base64"),
    license: "own",
    version: 0,
  });
  assert.equal(edited.autosaved, true, edited.draftWarning);
  await w.close();
  assert.deepEqual(await readdir(dir), []);
  const fresh = await workspace({ dir });
  assert.equal((await fresh.command({ op: "read" })).pendingDraft, true);
  const restored = await fresh.command({
    op: "recover",
    source: "draft",
    discard: true,
    version: 0,
  });
  assert.equal(restored.project.hash, edited.project.hash);
  assert.equal(restored.dirty, true);
  await fresh.command({ op: "save", name: "art", version: 1 });
  await fresh.close();
  const blank = await workspace({ dir });
  assert.equal((await blank.command({ op: "read" })).pendingDraft, false);
  await blank.close();
  const root = join(dir, "art");
  const { project } = await loadDirectory(root);
  const asset = project.definition.assets.find((a) => a.id === "art");
  assert.deepEqual(await readFile(join(root, asset.path)), svg);
  const a = await workspace({ dir, name: "art" });
  const next = await change(a, "extra");
  await a.close();
  assert.equal((await loadDirectory(root)).project.hash, project.hash);
  const b = await workspace({ dir, name: "art" });
  assert.equal((await b.command({ op: "read" })).pendingDraft, true);
  await change(b, "other");
  const review = await b.command({
    op: "recover",
    name: "art",
    source: "draft",
    discard: true,
    version: 1,
  });
  assert.equal(review.project.hash, next.project.hash);
  await b.command({ op: "save", version: 2 });
  await b.close();
  assert.equal((await loadDirectory(root)).project.hash, next.project.hash);
  await writeFile(join(root, MANIFEST), "corrupt");
  const c = await workspace({ dir });
  const backup = await c.command({
    op: "recover",
    name: "art",
    source: "backup",
    discard: true,
    version: 0,
  });
  assert.equal(backup.project.hash, project.hash);
  assert.ok(!backup.name);
  await c.command({ op: "save", name: "recovered", version: 1 });
  assert.equal(await readFile(join(root, MANIFEST), "utf8"), "corrupt");
  await c.close();
});

test("an edit on disk while Studio is closed cannot be overwritten by a recovered draft", async (t) => {
  const dir = await folder(t);
  const root = join(dir, "deck");
  await saveProject(await loadDirectory("examples/network"), root);
  const first = await workspace({ dir, name: "deck" });
  const edit = await change(first, "extra");
  await first.close();
  const file = join(root, MANIFEST);
  const external = `${await readFile(file, "utf8")} `;
  await writeFile(file, external);
  const reopened = await workspace({ dir, name: "deck" });
  const restored = await reopened.command({
    op: "recover",
    source: "draft",
    name: "deck",
    version: 0,
  });
  assert.equal(restored.project.hash, edit.project.hash);
  await assert.rejects(reopened.command({ op: "save", version: 1 }), { code: "save.conflict" });
  await reopened.command({ op: "save", version: 1, name: "rescued" });
  assert.equal(await readFile(file, "utf8"), external);
  assert.equal((await loadDirectory(join(dir, "rescued"))).project.hash, edit.project.hash);
  await reopened.close();
});

test("failed open keeps the draft and confirmed New replaces only the discarded unsaved work", async (t) => {
  const dir = await folder(t);
  const w = await workspace({ dir });
  const edit = await change(w, "extra");
  await assert.rejects(w.command({ op: "open", version: 1, name: "missing", discard: true }), {
    code: "ENOENT",
  });
  const current = await w.command({ op: "read" });
  assert.equal(current.project.hash, edit.project.hash);
  assert.equal(current.autosaved, true);
  const fresh = await w.command({ op: "new", version: 1, options: { id: "other" }, discard: true });
  assert.equal(fresh.pendingDraft, false);
  assert.equal(fresh.autosaved, true);
  await w.close();
  const reopened = await workspace({ dir });
  const restored = await reopened.command({
    op: "recover",
    source: "draft",
    version: 0,
    discard: true,
  });
  assert.equal(restored.project.hash, fresh.project.hash);
  await reopened.command({ op: "save", version: 1, name: "saved" });
  await reopened.close();
});

test("Compact Studio revisions validate before commit and replay undo and redo exactly", async (t) => {
  const dir = await folder(t);
  const w = await workspace({ dir });
  t.after(() => w.close());
  const { version, project } = await w.command({ op: "read" });
  const edit = {
    op: "edit",
    compact: true,
    version,
    projectHash: project.hash,
    change: { commonNotes: ["Q&A"] },
  };
  for (const invalid of [
    { projectHash: "stale" },
    { version: version + 1 },
    { projectHash: undefined },
    { change: { scenes: [[]] } },
    { change: { scenes: { 1: [null] } } },
    { json: "{}" },
  ])
    await assert.rejects(w.command({ ...edit, ...invalid }));
  const saved = await w.command(edit);
  assert.equal(saved.version, version + 1);
  await assert.rejects(w.command(edit));
  const reverse = await w.command({
    op: "undo",
    compact: true,
    version: saved.version,
    projectHash: saved.hash,
  });
  const forward = await w.command({
    op: "redo",
    compact: true,
    version: reverse.version,
    projectHash: reverse.hash,
  });
  let d = project.definition;
  for (const response of [saved, reverse, forward]) {
    assert.equal(response.project, undefined);
    assert.equal(response.packets, undefined);
    d = applyChange(d, response.change);
    assert.equal(d.scenes, project.definition.scenes);
    assert.equal(compileProject(d).hash, response.hash);
  }
  assert.equal(reverse.hash, project.hash);
  assert.equal(forward.hash, saved.hash);
  assert.equal(d.commonNotes, "Q&A");
});

test("Studio writes canonical JSON and preserves an unchanged formatted file and its exact backup", async (t) => {
  const dir = await folder(t),
    root = join(dir, "compact"),
    draft = join(dir, "preview");
  const sample = await loadDirectory("examples/network");
  const bundle = {
    ...sample,
    project: compileRevision({ ...sample.project.definition, commonNotes: " 日本語 🍎  \n" }),
  };
  const file = join(root, MANIFEST);
  const saved = await saveProject(bundle, root);
  const bytes = await readFile(file);
  assert.equal(bytes.toString(), canonical(bundle.project.definition));
  assert.equal(saved.revision, bundle.project.hash);
  await saveProject(bundle, draft, undefined, "new");
  assert.deepEqual(await readFile(join(draft, MANIFEST)), bytes);
  assert.equal((await loadDirectory(draft)).project.definition.commonNotes, " 日本語 🍎  \n");
  const formatted = Buffer.from(JSON.stringify(bundle.project.definition, null, 2) + "\r\n");
  assert.ok(bytes.length < formatted.length);
  await writeFile(file, formatted);
  const original = await loadDirectory(root);
  const same = await saveProject(original, root, original.revision);
  assert.deepEqual(same, { revision: original.revision, outputs: [] });
  assert.deepEqual(await readFile(file), formatted);
  await assert.rejects(access(file + ".bak"), { code: "ENOENT" });
  const edited = compileRevision(
    { ...bundle.project.definition, commonNotes: "next" },
    bundle.project,
  );
  await saveProject({ ...bundle, project: edited }, root, same.revision);
  assert.deepEqual(await readFile(file + ".bak"), formatted);
  assert.equal((await loadBackup(root)).project.hash, bundle.project.hash);
  assert.equal((await loadDirectory(root)).project.hash, edited.hash);
});

test("An unchanged save rechecks files and invalidates cached packet verification after mutation", async (t) => {
  const root = join(await folder(t), "photos");
  const bundle = await loadDirectory("examples/network");
  const file = join(root, MANIFEST);
  const { revision } = await saveProject(bundle, root);
  const original = await readFile(file),
    assetPath = join(root, bundle.project.definition.assets[0].path);
  const packet = bundle.packets[0];
  const good = packet.base64;
  const bytes = Buffer.from(good, "base64");
  bytes[20] ^= 1;
  packet.base64 = bytes.toString("base64");
  await assert.rejects(saveProject(bundle, root, revision), { code: "asset.hash" });
  packet.base64 = good;
  await writeFile(assetPath, bytes);
  await assert.rejects(saveProject(bundle, root, revision), { code: "asset.hash" });
  await assert.rejects(saveProject(bundle, root, revision, "new"), { code: "asset.hash" });
  assert.deepEqual(await readFile(file), original);
  assert.deepEqual(await readFile(assetPath), bytes);
  await assert.rejects(access(file + ".tmp"), { code: "ENOENT" });
  await assert.rejects(access(file + ".bak"), { code: "ENOENT" });
});
