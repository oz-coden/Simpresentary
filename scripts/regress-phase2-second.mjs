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

// The private original archive is supplied locally; it is not redistributed by this repository.
const archive = resolve(process.argv[2]),
  legacy = resolve(process.argv[3]);
const out = resolve(process.argv[4] ?? "docs/validation/phase-2-residual/second-runner");
const archiveSha256 = createHash("sha256").update(readFileSync(archive)).digest("hex");
assert.equal(archiveSha256, "70f1a59772365d87a7f4eb9efcb840c7fb0886ce104e10a84662a95f0d3cf494");
const temp = mkdtempSync(join(tmpdir(), "simpresentary-second-regression-"));
mkdirSync(out, { recursive: true });
try {
  execFileSync("python3", [
    "-c",
    "import pathlib,sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);root=pathlib.Path(sys.argv[2]);names=['second-core','second-log','second-terminal','second-browser','second-io'];[(root/'audit/code').mkdir(parents=True,exist_ok=True)];[(root/('audit/code/'+n+'.mjs')).write_bytes(z.read('audit/code/'+n+'.mjs')) for n in names]",
    archive,
    temp,
  ]);
  for (const dir of ["audit/results", "audit/png", "repo/packages"])
    mkdirSync(join(temp, dir), { recursive: true });
  cpSync(resolve("packages/tools"), join(temp, "repo/packages/tools"), { recursive: true });
  cpSync(resolve("examples"), join(temp, "repo/examples"), { recursive: true });
  for (const p of ["core", "project", "browser"])
    symlinkSync(resolve("packages", p), join(temp, "repo/packages", p));
  symlinkSync(resolve("node_modules"), join(temp, "repo/node_modules"));
  symlinkSync(legacy, join(temp, "baseline"));
  const path = join(temp, "audit/code/second-io.mjs"),
    original = readFileSync(path, "utf8");
  // The old observation expected successful invalid-SVG capture. Require structured rejection now.
  const from =
    "const r=await run(process.execPath,[resolve('repo/packages/tools/dist/cli.js'),'render','--project',resolve('audit/svg-'+name+'/project.json'),'--seed','17','--time-us','0','--out',output],{timeout:10000});const result=JSON.parse(r.stdout);return {accepted:true,readiness:result.readiness,diagnostics:result.diagnostics,output}";
  const to =
    "let rejected=false,code;try{await run(process.execPath,[resolve('repo/packages/tools/dist/cli.js'),'render','--project',resolve('audit/svg-'+name+'/project.json'),'--seed','17','--time-us','0','--out',output],{timeout:10000})}catch(e){assert.equal(e.code,1);code=JSON.parse(e.stderr).code;assert.equal(code,'svg.reference');rejected=true}assert.equal(rejected,true);return {accepted:false,code}";
  assert.ok(original.includes(from));
  const adapted = original.replace(from, to);
  writeFileSync(path, adapted);
  const summary = {
    purpose:
      "Implementation regression of the preserved second independent audit; not a new independent review",
    archiveSha256,
    legacyReaderHead: "a7c232caff1307507fb521ad28a150ebfe808f00",
    adapter: {
      file: "second-io.mjs",
      originalSha256: createHash("sha256").update(original).digest("hex"),
      adaptedSha256: createHash("sha256").update(adapted).digest("hex"),
      reason:
        "Three CLI observations of diagnostic-free invalid-SVG acceptance now require exit1/svg.reference; conformance expectations are unchanged",
    },
    suites: [],
    total: 0,
    passed: 0,
    failed: 0,
  };
  for (const [name, count] of [
    ["core", 365],
    ["log", 31],
    ["terminal", 18],
    ["browser", 7],
    ["io", 9],
  ]) {
    const log = execFileSync(process.execPath, ["audit/code/second-" + name + ".mjs"], {
      cwd: temp,
      encoding: "utf8",
      timeout: 180000,
    });
    writeFileSync(join(out, name + ".log"), log);
    const data = JSON.parse(
      readFileSync(join(temp, "audit/results/second-" + name + ".json"), "utf8"),
    );
    const rows = name === "io" ? data.results.filter((r) => r.id.startsWith("IO-")) : data.results;
    const passed = rows.filter((r) => r.pass).length;
    assert.equal(rows.length, count);
    assert.equal(data.failed, 0);
    summary.suites.push({ name, total: count, passed, failed: count - passed });
    summary.total += count;
    summary.passed += passed;
    summary.failed += count - passed;
  }
  assert.equal(summary.total, 430);
  assert.equal(summary.failed, 0);
  cpSync(join(temp, "audit/results"), join(out, "results"), { recursive: true });
  cpSync(join(temp, "audit/png"), join(out, "png"), { recursive: true });
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary, null, 2));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
