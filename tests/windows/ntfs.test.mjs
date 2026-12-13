import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  closeSync,
  cpSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { RootReader } from "../../packages/tools/dist/io.js";
import {
  capture,
  checkpointDirectory,
  localPath,
  native,
} from "../../packages/tools/dist/windows.js";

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
    const checkRights = () =>
      ps(
        "$id=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; foreach($p in @($env:FILE,(Split-Path $env:FILE))){$acl=Get-Acl -LiteralPath $p; $rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]); if(!$acl.AreAccessRulesProtected -or $rules.Count -ne 1 -or $rules[0].IsInherited -or $rules[0].AccessControlType -ne 'Allow' -or $rules[0].IdentityReference.Value -ne $id){throw 'DACL'}}",
      );
    checkRights();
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
      const before = native().handles();
      for (let i = 0; i < 100; i++) assert.throws(() => w.save("failed"));
      const after = native().handles();
      console.log({ failedSaves: 100, before, after });
      assert.ok(after <= before + 5);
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
    checkRights();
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

test("NTFS intermediate replacements, writer exclusion and capture collision cleanup", async (t) => {
  const dir = sandbox(t),
    middle = join(dir, "middle"),
    held = join(dir, "held"),
    other = join(dir, "other");
  mkdirSync(middle);
  mkdirSync(other);
  const file = join(middle, "file");
  writeFileSync(file, "original");
  writeFileSync(join(other, "file"), "other");
  const r = await RootReader.create(dir);
  try {
    const fd = openSync(file, "r+");
    try {
      await assert.rejects(r.read("middle/file"));
    } finally {
      closeSync(fd);
    }
    const png = join(dir, "result.png");
    writeFileSync(png + ".json", "keep");
    const before = native().handles();
    for (let i = 0; i < 100; i++) {
      renameSync(middle, held);
      symlinkSync(other, middle, "junction");
      await assert.rejects(r.read("middle/file"));
      unlinkSync(middle);
      renameSync(held, middle);
      assert.equal(String(await r.read("middle/file")), "original");
      assert.throws(() => capture(png, Buffer.from("bytes"), {}));
      assert.equal(readFileSync(png + ".json", "utf8"), "keep");
      assert.ok(!readdirSync(dir).includes("result.png"));
    }
    const after = native().handles();
    console.log({ swaps: 100, collisions: 100, before, after });
    assert.ok(after <= before + 5);
  } finally {
    await r.close();
  }
});
test("NTFS finalizers release abandoned roots in an isolated node process", (t) => {
  const dir = sandbox(t);
  const output = execFileSync(
    process.execPath,
    [
      "--expose-gc",
      "--input-type=module",
      "-e",
      `
 import assert from "node:assert/strict";
 import {native} from "./packages/tools/dist/windows.js";
 import {RootReader} from "./packages/tools/dist/io.js";
 const api=native();
 const settle=async()=>{for(let i=0;i<6;i++){global.gc();await new Promise(r=>setTimeout(r,40))}};
 const exercise=async()=>{
 const roots=[];
 for(let i=0;i<80;i++)roots.push(await RootReader.create(process.env.TEST_ROOT));
 const peak=api.handles();
 assert.equal(roots.length,80);
 return peak;
 };
 const h=api.volume(process.env.TEST_ROOT[0].toUpperCase());
 api.close(h);api.close(h);assert.throws(()=>api.directory(h,"child"));
 await settle();
 const before=api.handles(),peak=await exercise();
 await settle();
 const after=api.handles();
 console.log({abandoned:80,before,peak,after});
 assert.ok(peak>=before+75 && after<=before+5);
 `,
    ],
    { env: { ...process.env, TEST_ROOT: dir }, encoding: "utf8", timeout: 30000 },
  );
  console.log(output.trim());
});
