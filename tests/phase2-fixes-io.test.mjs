import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { RootReader } from "../packages/tools/dist/index.js";

const run = promisify(execFile);
test("M05 real FIFO, directory, device, symlink and intermediate links reject with fd cleanup", {
  skip:
    process.platform === "win32" && "Linux /proc, FIFO, socket and /dev only. See test:windows.",
}, async () => {
  const root = await mkdtemp(join(tmpdir(), "simpresentary-nonregular-"));
  try {
    execFileSync("mkfifo", [join(root, "pipe")]);
    execFileSync("python3", [
      "-c",
      "import os,stat,sys;os.mknod(sys.argv[1],stat.S_IFSOCK|0o600)",
      join(root, "socket"),
    ]);
    await mkdir(join(root, "dir"));
    await writeFile(join(root, "file"), "ok");
    await symlink("file", join(root, "link"));
    await symlink("dir", join(root, "middle"));
    const reader = await RootReader.create(root),
      fdCount = (await readdir("/proc/self/fd")).length;
    try {
      for (let i = 0; i < 20; i++)
        for (const path of ["pipe", "socket", "dir", "link", "middle/child"])
          await assert.rejects(reader.read(path));
      assert.equal((await reader.read("file")).toString(), "ok");
      assert.equal((await readdir("/proc/self/fd")).length, fdCount);
    } finally {
      await reader.close();
    }
    const dev = await RootReader.create("/dev");
    try {
      await assert.rejects(dev.read("null"));
    } finally {
      await dev.close();
    }
    await assert.rejects(RootReader.create(join(root, "middle")));
    await assert.rejects(RootReader.create(join(root, "middle", "child")));
    await assert.rejects(
      run(
        process.execPath,
        [resolve("packages/tools/dist/cli.js"), "validate", "--project", join(root, "pipe")],
        { timeout: 3000 },
      ),
      (e) => e.killed !== true && e.code === 1,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("M06 CLI rejects malformed SVG geometry and leaves no PNG/metadata", async () => {
  const root = await mkdtemp(join(tmpdir(), "simpresentary-svg-"));
  try {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0 L NaN 10"/></svg>';
    const { createHash } = await import("node:crypto"),
      sha = createHash("sha256").update(svg).digest("hex");
    await mkdir(join(root, "assets"));
    await writeFile(join(root, "assets", `${sha}.svg`), svg);
    await writeFile(
      join(root, "project.json"),
      JSON.stringify({
        schemaVersion: 1,
        projectId: "svg",
        entryStateId: "a",
        states: [{ id: "a" }],
        assets: [
          {
            id: "svg",
            path: `assets/${sha}.svg`,
            sha256: sha,
            bytes: Buffer.byteLength(svg),
            mime: "image/svg+xml",
          },
        ],
        objects: [{ id: "s", kind: "svg", assetId: "svg" }],
      }),
    );
    const out = join(root, "bad.png");
    await assert.rejects(
      run(
        process.execPath,
        [
          resolve("packages/tools/dist/cli.js"),
          "render",
          "--project",
          join(root, "project.json"),
          "--out",
          out,
        ],
        { timeout: 3000 },
      ),
      (e) => e.killed !== true && e.code === 1,
    );
    assert.ok(!(await readdir(root)).includes("bad.png"));
    assert.ok(!(await readdir(root)).includes("bad.png.json"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
