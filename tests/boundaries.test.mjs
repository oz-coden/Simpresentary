import assert from "node:assert/strict";
import { test } from "node:test";
import { boundaryErrors, check } from "../scripts/check-boundaries.mjs";

test("A11 Core compiles without host ambient; AST guard rejects imports, aliases and computed random access", () => {
  assert.deepEqual(check(), []);
  for (const source of [
    'import fs from "node:fs";',
    'export * from "@simpresentary/project";',
    'import "../../project/src/index.js";',
    "const now=Date.now;",
    "const {random}=Math; random();",
    'const f=Math["random"];',
    'const n=globalThis["Date"];',
    'await import("node:fs");',
    "const r=Math.random;",
    "setTimeout(()=>{},1);",
    'const clock = (({}).constructor.constructor as (code: string) => () => number)("return Date.now()")();',
    'const build = ({})["constructor"]["constructor"];',

    'window["document"];',
  ]) {
    // Destructuring Math is detected separately to prevent an alias bypass.
    assert.ok(boundaryErrors(source).length > 0, source);
  }
  assert.deepEqual(
    boundaryErrors('import { integer } from "./value.js"; const x=Math.abs(-1);'),
    [],
  );
});
