import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const dir = new URL("../docs/validation/", import.meta.url),
  read = (p) => JSON.parse(readFileSync(new URL(p, dir), "utf8"));
const previous = read("phase-1-fixture-map.json"),
  phase1 = read("phase-2-phase1-fixture-results.json"),
  numeric = read("phase-2-numeric-fixture-results.json"),
  visual = read("phase-2-visual-fixture-results.json");
const fields = {};
let inherited = 0,
  rendering = 0;
const cases = [
  "animation-composition",
  "animation-playback",
  "animation-restoration",
  "restore-visuals",
  "event-contracts",
].flatMap((name) => read("fixtures/" + name + ".json").cases);
for (const c of cases)
  for (const [key, value] of Object.entries(c.expected)) {
    const id = c.id + "." + key,
      old = previous.fields[id];
    assert.ok(old, "Unknown normative field " + id);
    if (old.phase === 1) {
      assert.equal(phase1[id], true, "Missing executed Phase 1 proof " + id);
      fields[id] = {
        ...old,
        phase: 2,
        baselinePhase: 1,
        executedEvidence: "phase-2-phase1-fixture-results.json",
        verification: old.verification,
      };
      inherited++;
    } else {
      const proof = numeric[id] ?? visual[id];
      assert.ok(proof, "Missing Phase 2 proof " + id);
      assert.deepEqual(proof.actual, value, "Normative product mismatch " + id);
      fields[id] = {
        phase: 2,
        baselinePhase: 2,
        test: numeric[id] ? "tests/phase2-fixtures.test.mjs" : "tests/phase2-visual.test.mjs",
        api: proof.api,
        verification: numeric[id] ? "product-numeric-runtime" : "product-visual-controller",
        executedEvidence: numeric[id]
          ? "phase-2-numeric-fixture-results.json"
          : "phase-2-visual-fixture-results.json",
        ...(visual[id]
          ? {
              browserIntegration:
                "tests/browser/render.test.mjs; actual Reverse/Custom and mode hash tests (not every field is a pixel golden)",
            }
          : {}),
      };
      rendering++;
    }
  }
assert.equal(cases.length, 104);
assert.equal(inherited, 123);
assert.equal(rendering, 67);
assert.equal(Object.keys(fields).length, 190);
const result = {
  cases: 104,
  expectedFields: 190,
  baselinePhase1: 123,
  phase2ProductFields: 67,
  unverifiedFields: 0,
  fields,
};
const json = JSON.stringify(result, null, 2) + "\n";
if (process.argv.includes("--check"))
  assert.equal(
    readFileSync(new URL("phase-2-fixture-map.json", dir), "utf8"),
    json,
    "Regenerate phase2 fixture map",
  );
else writeFileSync(new URL("phase-2-fixture-map.json", dir), json);
console.log("104 cases / 190 expected fields: 123 preserved + 67 Phase 2 product assertions");
