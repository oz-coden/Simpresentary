import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("O01 O02 first connected Presenter frame and extreme capture surfaces", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "p6-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "result.json");
  execFileSync(process.execPath, ["scripts/phase6-probes.mjs", path], { timeout: 120000 });
  const result = JSON.parse(readFileSync(path));
  for (const row of result.reloads) assert.deepEqual(row.first, row.stable);
  for (const row of result.surface) assert.equal(row.exit, 0, JSON.stringify(row.errors));
});
