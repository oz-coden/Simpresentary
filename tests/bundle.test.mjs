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
import { compileProject, projectJson } from "@simpresentary/project";
import { loadDirectory, MANIFEST, openProject, saveProject } from "@simpresentary/tools";
import { workspace } from "../packages/tools/editor/workspace.mjs";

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
      execFileSync(process.execPath, ["packages/tools/dist/cli.js", ...args, "--json"], {
        encoding: "utf8",
      }),
    );
  const initial = cli("init", "--out", source);
  const w = await workspace({ dir, name: "original", presentation: { save() {} } });
  t.after(() => w.close());
  const state = await w.command({ op: "read" });
  assert.equal(state.project.hash, initial.projectHash);
  const next = await w.command({ op: "preset", kind: "rect", id: "extra", version: state.version });
  assert.notEqual(next.project.hash, initial.projectHash);
  await assert.rejects(w.command({ op: "save", name: "original", version: next.version }), {
    code: "save.exists",
  });
  assert.equal((await w.command({ op: "read" })).dirty, true);
  const saved = await w.command({ op: "save", name: "発表 2", version: next.version });
  assert.equal(saved.dirty, false);
  const copy = join(dir, "発表 2");
  assert.equal(cli("inspect", "--project", copy).projectHash, next.project.hash);
  assert.equal((await openProject(join(copy, MANIFEST))).project.hash, next.project.hash);
  assert.equal((await openProject(source)).project.hash, initial.projectHash);
  const live = await w.command({ op: "start", version: saved.version });
  assert.equal((await fetch(live.presenter)).status, 200);
  await w.command({ op: "stop", version: live.version });
});

test("two IDs share one external asset and independent revisions survive corruption", async (t) => {
  const dir = await folder(t);
  const bundle = await loadDirectory("examples/phase4");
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
  await saveProject(fresh, copy, true);
  const path = join(copy, doc.assets[0].path);
  const data = await readFile(path);
  data[10] ^= 1;
  await writeFile(path, data);
  await assert.rejects(loadDirectory(copy), { code: "asset.hash" });
  assert.equal((await loadDirectory(root)).project.hash, shared.project.hash);
});

test("failed writes remove only the new revision and concurrent saves cannot replace each other", async (t) => {
  const dir = await folder(t);
  const bundle = await loadDirectory("examples/phase2");
  const root = join(dir, "same");
  const results = await Promise.allSettled([
    saveProject(bundle, root),
    saveProject(bundle, root, true),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "save.exists");
  await access(join(root, "FONT-LICENSE.txt"));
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
  await assert.rejects(saveProject(await loadDirectory("examples/phase3"), join(link, "new")), {
    code: "path.link",
  });
  assert.deepEqual(await readdir(dest), []);
});

test("bundle limits reject excessive declarations before opening external resources", async (t) => {
  const dir = await folder(t);
  const raw = projectJson((await loadDirectory("examples/phase3")).project);
  const path = join(dir, MANIFEST);
  for (const [count, bytes] of [
    [1025, 1],
    [9, 32 * 1024 * 1024],
  ]) {
    const assets = Array.from({ length: count }, (_, i) => ({
      ...raw.assets[0],
      id: i === 0 ? "jp" : "font" + i,
      bytes,
    }));
    await writeFile(path, JSON.stringify({ ...raw, assets }));
    await assert.rejects(loadDirectory(dir), { code: "asset.budget" });
  }
  await writeFile(
    path,
    JSON.stringify({ ...raw, assets: [{ ...raw.assets[0], path: "../private.ttf" }] }),
  );
  await assert.rejects(loadDirectory(dir), { code: "schema.pattern" });
});
