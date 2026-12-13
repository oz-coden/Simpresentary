import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const suites = [
  ["runners/prior-35-classified", "prior-35-results", 35],
  ["runners/new-scenarios", "new-results", 77],
  ["runners/scheduler-reference", "scheduler-results", 6],
  ["runners/normal-boundaries", "normal-boundary-results", 5],
  ["runners/animation-boundaries", "animation-boundary-results", 15],
  ["runners/log-scenarios", "log-results", 23],
  ["additional", "additional-results", 137],
  ["final-boundaries", "final-boundaries-results", 37],
];
let passed = 0,
  total = 0;
for (const [file, result, count] of suites) {
  execFileSync(process.execPath, ["tests/phase1-independent/" + file + ".mjs"], {
    env: { ...process.env, TARGET_ROOT: process.cwd() },
    stdio: "inherit",
  });
  const data = JSON.parse(
    readFileSync("docs/validation/phase2-independent/" + result + ".json", "utf8"),
  );
  if (data.total !== count || data.passed !== count || data.failed)
    throw Error("Independent baseline regression failed: " + file);
  passed += data.passed;
  total += data.total;
}
writeFileSync(
  "docs/validation/phase2-independent/summary.json",
  JSON.stringify(
    {
      baselineAuditHead: "f998cc54f898b4e39644ecf9a1cce5a19f8a2c07",
      purpose:
        "Regression rerun of preserved independent Phase 1 scenarios; not an independent Phase 2 review",
      total,
      passed,
      failed: total - passed,
      suites,
    },
    null,
    2,
  ) + "\n",
);
