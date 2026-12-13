import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  cpSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { RootReader } from "../../packages/tools/dist/io.js";
import { checkpointDirectory, localPath, native } from "../../packages/tools/dist/windows.js";

function sandbox(t) {
  assert.equal(process.platform, "win32");
  const dir = mkdtempSync(join(tmpdir(), "資料 例-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 4 }));
  return dir;
}
test("NTFS component policy, junction, hardlink, replacement and handle lifetime", async (t) => {
  const dir = sandbox(t),
    d = join(dir, "root"),
    outside = join(dir, "other");
  mkdirSync(d);
  mkdirSync(outside);
  writeFileSync(join(outside, "secret"), "private");
  symlinkSync(outside, join(d, "junction"), "junction");
  linkSync(join(outside, "secret"), join(d, "alias"));
  await assert.rejects(RootReader.create(join(d, "junction")));
  for (const x of [
    "C:x",
    "//server/share",
    "\\\\?\\C:\\",
    "\\\\.\\C:\\",
    "\\file",
    "x/../y",
    "c:/a:b",
    "con.txt",
    "Lpt1",
    "x. ",
    "x.",
    "COM¹.txt",
  ])
    assert.throws(() => localPath(x));
  writeFileSync(join(d, "画像 例.txt"), "hello");
  const r = await RootReader.create(d);
  try {
    renameSync(d, join(dir, "old"));
    symlinkSync(outside, d, "junction");
    const before = native().handles(),
      start = performance.now();
    for (let i = 0; i < 100; i++) {
      for (const path of [
        "junction/secret",
        "alias",
        "secret",
        "画像 例.txt:ads",
        "NUL",
        "..",
        "CON",
        "x\\y",
        "画像 例.txt.",
      ])
        await assert.rejects(r.read(path));
      assert.equal(String(await r.read("画像 例.TXT", 5)), "hello");
      await assert.rejects(r.read("画像 例.txt", 4));
    }
    const after = native().handles();
    console.log({ before, after, iterations: 100, elapsedMs: performance.now() - start });
    assert.ok(after <= before + 5);
  } finally {
    await r.close();
  }
  await assert.rejects(r.read("secret"));
});
test("private DACL, competing reader, atomic replacement, cleanup", async (t) => {
  const dir = sandbox(t),
    w = checkpointDirectory(dir);
  try {
    w.save("original");
    const ps = (code) =>
      execFileSync("pwsh", ["-NoProfile", "-Command", code], {
        env: { ...process.env, FILE: w.file },
        encoding: "utf8",
      });
    ps(
      "$id=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; foreach($p in @($env:FILE,(Split-Path $env:FILE))){$acl=Get-Acl -LiteralPath $p; $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]); if(!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IdentityReference.Value -ne $id){throw 'DACL'}}",
    );
    const lock = spawn(
      "pwsh",
      [
        "-NoProfile",
        "-Command",
        "$f=[IO.File]::OpenRead($env:FILE);'locked';[Console]::ReadLine();$f.Dispose()",
      ],
      { env: { ...process.env, FILE: w.file } },
    );
    try {
      await once(lock.stdout, "data");
      assert.throws(() => w.save("failed"));
      assert.equal(readFileSync(w.file, "utf8"), "original");
      assert.deepEqual(readdirSync(dirname(w.file)), ["checkpoint.json"]);
    } finally {
      const done = once(lock, "exit");
      lock.stdin.end("\n");
      await done;
    }
    const start = performance.now();
    for (let i = 0; i < 20; i++) w.save(String(i));
    console.log({ writes: 20, elapsedMs: performance.now() - start });
    assert.equal(readFileSync(w.file, "utf8"), "19");
    linkSync(w.file, join(dir, "alias"));
    assert.throws(() => w.save("blocked"));
    assert.equal(readFileSync(w.file, "utf8"), "19");
  } finally {
    w.close();
  }
});
test("Unicode and spaces, real sample CLI", (t) => {
  const dir = sandbox(t),
    sample = join(dir, "発表 1");
  cpSync("examples/phase3", sample, { recursive: true });
  for (const command of ["validate", "inspect", "render"])
    execFileSync(process.execPath, [
      "packages/tools/dist/cli.js",
      command,
      "--project",
      join(sample, "project.json"),
      "--out",
      join(dir, "結果 1.png"),
    ]);
  assert.ok(readFileSync(join(dir, "結果 1.png")).length > 100);
});
