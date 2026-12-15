// Exercise the real CLI with a private scratch home and disposable child processes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { launchBrowser } from "@simpresentary/tools";

test("F03 SIGKILL, resume last durable checkpoint, SIGTERM, start a third process", {
  timeout: 75000,
}, async (t) => {
  assert.equal(process.platform, "linux");
  const output = process.argv[2];
  assert.ok(output);
  const home = mkdtempSync(join(tmpdir(), "recover-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const b = await launchBrowser();
  t.after(() => b.close());
  const report = { node: process.version, platform: process.platform, exits: [], points: [] };
  const latest = () => {
    const dirs = readdirSync(home).filter((x) => x.startsWith(".simpresentary-"));
    return dirs.map((x) => join(home, x, "checkpoint.json"));
  };
  const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
  const observe = (path) => {
    const { state, stateHash } = JSON.parse(readFileSync(path)).snapshot;
    report.points.push({
      logical: stateHash,
      root: state.rootSeq,
      t: state.t,
      state: state.content.stateId,
      sha256: digest(path),
    });
  };
  const start = async (expected, path) => {
    const args = [
      "packages/tools/present/cli.mjs",
      "--project",
      "examples/phase3/project.simpresentary.json",
    ];
    if (path) args.push("--restore", path);
    const child = spawn(process.execPath, args, { env: { ...process.env, HOME: home } });
    const closed = once(child, "close");
    t.after(() => {
      if (child.exitCode === null && !child.signalCode) child.kill("SIGKILL");
    });
    child.stderr.resume();
    const lines = createInterface({ input: child.stdout });
    const [line] = await Promise.race([
      once(lines, "line"),
      closed.then(() => {
        throw Error("present.start");
      }),
    ]);
    const p = await b.newPage();
    p.setDefaultTimeout(10000);
    await p.goto(line.split(" ").at(-1));
    await p.waitForSelector("#connection.ok");
    const state = (id) =>
      p.waitForFunction((id) => document.querySelector("#state").textContent === id, id);
    await state(expected);
    if (path) assert.ok(await p.isDisabled("#next"));
    return {
      p,
      state,
      async stop(signal) {
        child.kill(signal);
        const result = await closed;
        report.exits.push(result);
        assert.deepEqual(result, signal === "SIGKILL" ? [null, "SIGKILL"] : [0, null]);
        await p.close();
      },
    };
  };
  const a = await start("intro");
  await a.p.click("#start");
  await a.p.click("#next");
  await a.state("focus");
  await a.p.click("#save");
  await a.p.waitForSelector('#receipt:has-text("保存済み")');
  const [first] = latest();
  observe(first);
  await a.p.click("#next");
  await a.state("flowing");
  await a.stop("SIGKILL");
  assert.equal(digest(first), report.points[0].sha256);
  const second = await start("focus", first);
  await second.p.click("#recover");
  await second.p.click("#next");
  await second.state("flowing");
  await second.stop("SIGTERM");
  const next = latest().find((x) => x !== first);
  observe(next);
  assert.equal(report.points[1].root, 2);
  const last = await start("flowing", next);
  await last.stop("SIGINT");
  assert.equal(latest().length, 3);
  assert.equal(digest(first), report.points[0].sha256);
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
});
