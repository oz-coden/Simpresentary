import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRuntime, replayLogLines, restore } from "@simpresentary/core";
import { compileProject } from "@simpresentary/project";
import { build } from "../examples/phase6/create.mjs";
import { Authority } from "../packages/session/authority.mjs";
import { loadDirectory } from "../packages/tools/dist/index.js";
import { serve } from "../packages/tools/present/server.mjs";
import { boundaryErrors } from "../scripts/check-boundaries.mjs";

const { project } = await loadDirectory("examples/phase3");
test("N04 checkpoint cannot precede compressed replay or initial commit", () => {
  let time = 0;
  const a = new Authority(project, () => time);
  const from = (checkpoint) => new Authority(project, () => time, { checkpoint });
  const zero = a.checkpoint();
  const first = JSON.parse(zero.lines[0]);
  first.initial.state.commitSeq = zero.snapshot.state.commitSeq = 0;
  zero.lines[0] = JSON.stringify(first);
  assert.throws(() => from(zero), /checkpoint.commitSeq/);
  a.resume(false);
  for (time = 100; time <= 600; time += 100) a.advance();
  const cp = a.checkpoint(),
    min = replayLogLines(project, cp.lines).sessionInfo().commitSeq;
  assert.ok(cp.snapshot.state.commitSeq > min);
  assert.equal(from(cp).runtime.sessionInfo().commitSeq, cp.snapshot.state.commitSeq);
  cp.snapshot.state.commitSeq = min - 1;
  assert.throws(() => from(cp), /checkpoint.commitSeq/);
});
test("AD01 static TS module references respect package boundaries", () => {
  for (const code of [
    'import fs = require("node:fs")',
    'type T = typeof import("node:fs")',
    'type T = import("../../tools/src/files.js").rootReader',
  ]) {
    for (const pkg of ["core", "browser"])
      assert.ok(boundaryErrors(code, `packages/${pkg}/src/a.ts`).length, code);
  }
  assert.ok(
    boundaryErrors(
      'type T = import("../../tools/src/files.js").rootReader',
      "packages/project/src/x.ts",
    ).length,
  );
  assert.deepEqual(boundaryErrors('type T = import("./runtime.js").Runtime'), []);
});
test("F03 present reports unsuccessful shutdown save", {
  skip: process.platform === "win32",
  timeout: 20000,
}, async (t) => {
  const project = resolve("examples/phase3/project.simpresentary.json");
  const child = spawn(process.execPath, ["packages/tools/present/cli.mjs", "--project", project], {
    env: { ...process.env, HOME: project },
  });
  t.after(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });
  let error = "";
  child.stderr.on("data", (x) => {
    error += x;
  });
  child.stdout.once("data", () => child.kill("SIGINT"));
  const [code, signal] = await once(child, "close");
  assert.equal(signal, null);
  assert.match(error, /checkpoint.failed/);
  assert.equal(code, 1);
});

test("F05 fresh authority shutdown releases listeners and credentials over 20 sessions", async () => {
  const bundle = await loadDirectory("examples/phase3");
  const stats = () => ({
    handles:
      process.platform === "win32"
        ? Number(
            execFileSync(
              "powershell.exe",
              [
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                `(Get-Process -Id ${process.pid}).HandleCount`,
              ],
              { encoding: "utf8" },
            ).trim(),
          )
        : null,
    fd: process.platform === "linux" ? readdirSync("/proc/self/fd").length : null,
    rss: process.memoryUsage().rss,
  });
  const samples = [];
  for (let i = 0; i <= 20; i++) {
    const app = await serve(bundle);
    await app.close();
    assert.deepEqual(app.counts(), { servers: 0, sockets: 0, tickets: 0, leases: 0 });
    if (i % 5 === 0) {
      await sleep(100);
      samples.push(stats());
    }
  }
  console.log(JSON.stringify({ shutdown: samples }));
});
test("F02 routes, loop identity, Back, exact resume and replay at different observation rates", () => {
  const project = compileProject(build());
  function execute(hz, detail) {
    const r = createRuntime(project, { seed: 1 });
    const act = (type, t) =>
      r.dispatch({ type, timeUs: t, payload: {}, rootSeq: r.status().rootSeq + 1 });
    act("next", 0);
    act("next", 0);
    const first = r.evaluate();
    const uid = first.objects.routerB.uid;
    const visit = first.visitUid;
    for (let frame = 1; frame <= 2 * hz; frame++) {
      r.advanceTo(Math.round((frame * 1000000) / hz));
      r.evaluate();
    }
    r.advanceTo(601000000);
    assert.deepEqual(Object.keys(r.evaluate().animations), Object.keys(first.animations));
    for (const x of Object.values(r.evaluate().animations))
      assert.deepEqual(x.temporal.life, [601000000, 1]);
    const before = r.evaluate();
    act("hint", 601000000);
    assert.equal(r.evaluate().noteId, "hint");
    assert.deepEqual(r.evaluate().objects, before.objects);
    act("next", 601000000);
    assert.equal(r.evaluate().objects.routerB.uid, uid);
    assert.deepEqual(r.evaluate().animations, before.animations);
    act("back", 601250000);
    assert.equal(r.status().visitUid, visit);
    assert.equal(r.sessionInfo().epoch, 1);
    assert.equal(r.sessionInfo().noteId, "hint");
    act("next", 601500000);
    if (detail) {
      const fault = r.evaluate();
      act("detail", 601500000);
      assert.deepEqual(r.evaluate().objects, fault.objects);
      assert.equal(r.sessionInfo().noteId, "detail");
    }
    const resumed = restore(project, r.snapshot());
    for (const [i, type] of ["next", "next", "next", "again"].entries()) {
      const timeUs = 602000000 + 500000 * i;
      const e = { type, timeUs, rootSeq: r.status().rootSeq + 1, payload: {} };
      resumed.dispatch(e);
      r.dispatch(e);
      assert.equal(r.stateHash(), resumed.stateHash());
    }
    assert.equal(r.status().stateId, "routing");
    assert.notEqual(r.status().visitUid, visit);
    assert.equal(Object.keys(r.evaluate().animations).length, 2);
    assert.equal(replayLogLines(project, r.exportLogLines()).stateHash(), r.stateHash());
    return r.stateHash();
  }
  for (const detail of [true, false]) {
    const hashes = [30, 60, 144].map((hz) => execute(hz, detail));
    assert.equal(new Set(hashes).size, 1);
  }
});
