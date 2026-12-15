import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? "docs/validation/phase-2-fixes/independent");
mkdirSync(out, { recursive: true });
const temp = mkdtempSync(join(tmpdir(), "simpresentary-phase2-audit-"));
const archive = resolve("docs/validation/phase-2-first-audit.zip");
const patches = [];
const suites = [
  ["core-independent", 613],
  ["browser-independent", 10],
  ["browser-followup", 5],
  ["io-independent", 9],
  ["cli-independent", 9],
  ["metadata-independent", 1],
];
try {
  execFileSync("python3", [
    "-c",
    "import zipfile,sys;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])",
    archive,
    temp,
  ]);
  // Imports retain one Core identity; IO roots are real directories, not symlinks.
  mkdirSync(join(temp, "repo/packages"), { recursive: true });
  cpSync(resolve("examples"), join(temp, "repo/examples"), { recursive: true });
  cpSync(resolve("packages/tools"), join(temp, "repo/packages/tools"), { recursive: true });
  for (const p of ["core", "project", "browser"])
    symlinkSync(resolve("packages", p), join(temp, "repo/packages", p));
  symlinkSync(resolve("node_modules"), join(temp, "repo/node_modules"));
  rmSync(join(temp, "audit/png"), { recursive: true, force: true });
  mkdirSync(join(temp, "audit/png"));
  function adapt(file, from, to, reason) {
    const path = join(temp, "audit", file + ".mjs"),
      original = readFileSync(path, "utf8");
    assert.ok(original.includes(from));
    const updated = original.replace(from, to);
    writeFileSync(path, updated);
    patches.push({
      file,
      reason,
      from,
      to,
      originalSha256: createHash("sha256").update(original).digest("hex"),
      adaptedSha256: createHash("sha256").update(updated).digest("hex"),
    });
  }
  // Only adapt the temporary runner copies. Preserve the original fixtures and assertions.
  for (const [suite] of suites) {
    const path = join(temp, "audit", suite + ".mjs");
    const before = readFileSync(path, "utf8");
    const after = before
      .replaceAll("project.json", "project.simpresentary.json")
      .replaceAll("phase2/reverse.json", "phase2/reverse/project.simpresentary.json")
      .replaceAll(
        "phase2',import.meta.url).pathname,'reverse.json'",
        "phase2/reverse',import.meta.url).pathname",
      )
      .replaceAll("phase2'),'reverse.json'", "phase2/reverse')")
      .replaceAll(
        "new URL('../repo/examples/phase2',import.meta.url).pathname,file+'.json'",
        "new URL('../repo/examples/phase2/'+(file==='project'?'':file),import.meta.url).pathname",
      )
      .replaceAll("RootReader.create(", "rootReader(")
      .replaceAll("RootReader", "rootReader")
      .replaceAll("await root.close();", "")
      .replaceAll("await r.close()", "");
    if (before !== after) {
      writeFileSync(path, after);
      patches.push({
        file: suite,
        reason: "directory bundle paths and stateless file reads",
        originalSha256: createHash("sha256").update(before).digest("hex"),
        adaptedSha256: createHash("sha256").update(after).digest("hex"),
      });
    }
  }
  adapt(
    "cli-independent",
    "states:{files:['states.json']}",
    "states:[{id:'a'}]",
    "Use a state array in the only project definition. Keep the CLI state inspection assertion.",
  );
  // The constant is now rejected earlier, as required. Keep the same rejection oracle.
  adapt(
    "core-independent",
    "const {r}=setup(d=>{d.states[0].on=[{event:'go',actions:[{op:'set-object',id:'o',property:'color',value:{literal:'not-a-color'}}]}]});const s=r.snapshot();let rejected=false;try{send(r,'go')}catch{rejected=true}eq(rejected,true);eq(r.snapshot(),s)",
    "let compiled;try{compiled=setup(d=>{d.states[0].on=[{event:'go',actions:[{op:'set-object',id:'o',property:'color',value:{literal:'not-a-color'}}]}]})}catch(e){eq(e.code,'color.invalid');return {rejectedAt:'compile'}}const {r}=compiled;const s=r.snapshot();let rejected=false;try{send(r,'go')}catch{rejected=true}eq(rejected,true);eq(r.snapshot(),s)",
    "M02: permit required earlier constant validation; dynamic writer rollback tested separately",
  );
  adapt(
    "browser-followup",
    "await page.evaluate(t=>window.simpresentary.advanceTo(t+500000),s.snapshot.state.t)",
    "await page.evaluate(t=>{window.simpresentary.resumeClock();window.simpresentary.advanceTo(t+500000)},s.snapshot.state.t)",
    "H03: Stop/Back cancel host target; synthetic progression must explicitly resume",
  );
  const summary = {
    purpose:
      "Implementation regression rerun of preserved first-audit runners; not an independent audit",
    archiveSha256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    layout:
      "real IO roots; tools copied so CLI import.meta entrypoint identity is preserved; other packages use the single verified build",
    patches,
    suites: [],
    total: 0,
    passed: 0,
    failed: 0,
  };
  for (const [name, count] of suites) {
    const output = execFileSync(process.execPath, [`audit/${name}.mjs`], {
      cwd: temp,
      encoding: "utf8",
      timeout: 180000,
    });
    writeFileSync(join(out, name + ".log"), output);
    const data = JSON.parse(readFileSync(join(temp, "audit/results", name + ".json"), "utf8"));
    assert.equal(data.total, count);
    summary.suites.push({ name, total: data.total, passed: data.passed, failed: data.failed });
    summary.total += data.total;
    summary.passed += data.passed;
    summary.failed += data.failed;
  }
  writeFileSync(
    join(out, "reverse.log"),
    execFileSync(process.execPath, ["audit/reverse-probe.mjs"], { cwd: temp, encoding: "utf8" }),
  );
  const dense = JSON.parse(readFileSync(join(temp, "audit/results/reverse-dense.json"), "utf8"));
  summary.denseReverse = dense;
  cpSync(join(temp, "audit/results"), join(out, "results"), { recursive: true });
  cpSync(join(temp, "audit/png"), join(out, "png"), { recursive: true });
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
  assert.equal(summary.failed, 0);
  assert.equal(summary.total, 647);
  assert.equal(dense.errorSamples, 0);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
