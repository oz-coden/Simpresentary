import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createRuntime } from "../../packages/core/dist/index.js";
import { loadDirectory } from "../../packages/tools/dist/index.js";

const run = promisify(execFile),
  manifest = fileURLToPath(new URL("../../examples/phase2/reverse.json", import.meta.url));
const cli = (...args) =>
  run(process.execPath, ["packages/tools/dist/cli.js", ...args], { maxBuffer: 2 ** 20 });
for (const command of ["validate", "inspect"])
  test("B09 CLI " + command + " emits structured actual project diagnostics", async () => {
    const out = JSON.parse((await cli(command, "--project", manifest)).stdout);
    if (command === "validate") {
      assert.equal(out.valid, true);
      assert.equal(out.readiness, true);
    } else {
      assert.deepEqual(out.states, ["a", "b"]);
      assert.equal(out.objects.length, 1);
    }
  });
test("B09 CLI capture persists PNG and provenance and preserves existing outputs on conflict", async () => {
  const dir = await mkdtemp(join(tmpdir(), "simpresentary-cli-"));
  try {
    const out = join(dir, "frame.png");
    await cli(
      "render",
      "--project",
      manifest,
      "--out",
      out,
      "--time-us",
      "100",
      "--width",
      "640",
      "--height",
      "360",
      "--dpr",
      "2",
    );
    assert.equal((await readFile(out)).subarray(1, 4).toString(), "PNG");
    const meta = JSON.parse(await readFile(out + ".json", "utf8"));
    assert.equal(meta.sessionUs, 100);
    assert.equal(meta.dpr, 2);
    assert.equal(meta.fit, "fit");
    assert.equal(
      meta.browserVersion,
      process.platform === "win32" ? "143.0.7499.4" : "143.0.7499.0",
    );
    const conflict = join(dir, "conflict.png");
    await writeFile(conflict + ".json", "preserve");
    await assert.rejects(cli("render", "--project", manifest, "--out", conflict));
    await assert.rejects(readFile(conflict));
    assert.equal(await readFile(conflict + ".json", "utf8"), "preserve");
  } finally {
    await rm(dir, { recursive: true });
  }
});
test("B09 CLI JSON Lines reads through mandatory end and rejects truncated prefix without output", async () => {
  const dir = await mkdtemp(join(tmpdir(), "simpresentary-log-"));
  try {
    const bundle = await loadDirectory(
        fileURLToPath(new URL("../../examples/phase2/", import.meta.url)),
        "reverse.json",
      ),
      r = createRuntime(bundle.project, { seed: 72 });
    r.dispatch({ type: "next", payload: {}, timeUs: 0, rootSeq: 1 });
    r.advanceTo(500000);
    const path = join(dir, "valid.jsonl"),
      out = join(dir, "valid.png"),
      lines = [...r.exportLogLines()];
    await writeFile(path, lines.join("\n") + "\n");
    await cli("render", "--project", manifest, "--log", path, "--time-us", "500000", "--out", out);
    const meta = JSON.parse(await readFile(out + ".json", "utf8"));
    assert.equal(meta.logicalHash, r.stateHash());
    assert.equal(meta.initial.kind, "log-jsonl");
    await writeFile(path, lines.slice(0, -1).join("\n"));
    const bad = join(dir, "bad.png");
    await assert.rejects(cli("render", "--project", manifest, "--log", path, "--out", bad));
    await assert.rejects(readFile(bad));
  } finally {
    await rm(dir, { recursive: true });
  }
});
test("B09 CLI errors are structured and ambiguous execution input is rejected", async () => {
  await assert.rejects(
    cli("invalid", "--project", manifest),
    (e) => JSON.parse(e.stderr).code === "cli.command",
  );
  await assert.rejects(
    cli("render", "--project", manifest, "--snapshot", "a", "--log", "b"),
    (e) => JSON.parse(e.stderr).code === "capture.ambiguous",
  );
});
