import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRuntime, replay } from "@simpresentary/core";
import { parseProject } from "@simpresentary/project";

const project = parseProject(
  readFileSync(new URL("./project.simpresentary.json", import.meta.url), "utf8"),
);
const runtime = createRuntime(project, { seed: 42 });
runtime.dispatch({ type: "next", payload: {}, timeUs: 200000, rootSeq: 1 });
runtime.dispatch({ type: "back", payload: {}, timeUs: 800000, rootSeq: 2 });
assert.equal(runtime.evaluate().animations.a1.temporal.life[0], 800000);
assert.equal(replay(project, runtime.exportLog()).stateHash(), runtime.stateHash());
console.log(
  JSON.stringify(
    {
      state: runtime.evaluate().stateId,
      contentUs: runtime.evaluate().contentUs,
      sessionUs: runtime.evaluate().sessionUs,
      animationLife: runtime.evaluate().animations.a1.temporal.life,
      hash: runtime.stateHash(),
    },
    null,
    2,
  ),
);
