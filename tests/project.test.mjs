import assert from "node:assert/strict";
import { test } from "node:test";
import { canonical, createRuntime, hash } from "../packages/core/dist/index.js";
import {
  applyPatch,
  compileProject,
  loadProject,
  migration,
  parseProject,
  projectSchema,
  safeRelativePath,
} from "../packages/project/dist/index.js";
import { animation, code, document } from "./helpers.mjs";

test("A09 inline/split files and definition ordering normalize to identical hashes", async () => {
  const d = document(),
    inline = compileProject(d);
  const split = {
    ...d,
    states: { files: ["states/a.json", "states/b.json"] },
    objects: { files: ["objects.json"] },
  };
  const files = {
    "states/a.json": JSON.stringify(d.states[0]),
    "states/b.json": JSON.stringify(d.states[1]),
    "objects.json": JSON.stringify(d.objects),
  };
  const result = await loadProject(JSON.stringify(split), async (p) => files[p]);
  assert.equal(result.hash, inline.hash);
  const reverse = structuredClone(d);
  reverse.states.reverse();
  reverse.objects.reverse();
  assert.equal(compileProject(reverse).hash, inline.hash);
  assert.equal(parseProject(JSON.stringify(d)).hash, inline.hash);
});
test("A09 schema rejects unknown fields, wrong versions, missing fields, arbitrary code and invalid numeric types", () => {
  for (const edit of [
    (d) => {
      d.schemaVersion = 2;
    },
    (d) => {
      delete d.entryStateId;
    },
    (d) => {
      d.code = "process.exit()";
    },
    (d) => {
      d.variables[0].initial = "bad";
    },
    (d) => {
      d.budget = { actions: 0 };
    },
    (d) => {
      d.logicalViewport = { width: 0, height: 10 };
    },
    (d) => {
      d.objects[0].base.x = Infinity;
    },
  ]) {
    const d = document();
    edit(d);
    assert.throws(() => compileProject(d));
  }
  assert.ok(projectSchema.properties.states);
  assert.throws(
    () => parseProject('{"schemaVersion":1,"schemaVersion":1}'),
    code("json.duplicate"),
  );
});
test("A09 IDs, references, parent cycles, self transitions, initial ownership and composition types validate", () => {
  for (const edit of [
    (d) => d.states.push(d.states[0]),
    (d) => {
      d.entryStateId = "missing";
    },
    (d) => {
      d.states[0].transitions[0].target = "missing";
    },
    (d) => {
      d.states[0].transitions[0].target = "a";
    },
    (d) => {
      d.objects[0].parentId = "obj";
    },
    (d) => {
      d.objects[0].parentId = "missing";
    },
    (d) => {
      d.states[0].notesRef = "missing";
    },
    (d) => {
      d.objects[0].base.width = -1;
    },
    (d) => {
      d.animations = [animation("bad", "Session", { targetId: "missing" })];
    },
  ]) {
    const d = document();
    edit(d);
    assert.throws(() => compileProject(d));
  }
  for (const property of ["text", "color", "visible", "assetId"]) {
    const d = document();
    d.animations = [
      animation("bad", "Session", {
        tracks: [
          {
            property,
            composition: "Multiply",
            keys: [
              { offsetUs: 0, value: 1 },
              { offsetUs: 1000, value: 2 },
            ],
          },
        ],
      }),
    ];
    assert.throws(() => compileProject(d), code("composition.unsupported"));
  }
});
test("A09 reference/guard/action type validation is strict, including event payload expressions", () => {
  const d = document();
  d.events.push({ id: "numberEvent", fields: { x: "number" } });
  d.states[0].on = [
    { event: "numberEvent", actions: [{ op: "set", variable: "n", value: { payload: "x" } }] },
  ];
  const p = compileProject(d);
  const r = createRuntime(p, { seed: 1 });
  r.dispatch({ type: "numberEvent", payload: { x: 4 }, timeUs: 0, rootSeq: 1 });
  assert.equal(r.snapshot().state.content.variables.n, 4);
  d.states[0].on[0].actions[0].value = { literal: "wrong" };
  assert.throws(() => compileProject(d), code("variable.type"));
});
test("A09 split resolver rejects traversal/absolute/URL/duplicate paths before calling IO", async () => {
  for (const p of ["../secret", "/tmp/x", "C:/x", "a\\b", "https://host/x", "a//b", "a/./b"])
    assert.throws(() => safeRelativePath(p), code("path.invalid"));
  let reads = 0;
  const d = document();
  d.states = { files: ["../secret"] };
  await assert.rejects(
    () =>
      loadProject(d, async () => {
        reads++;
        return "{}";
      }),
    code("path.invalid"),
  );
  assert.equal(reads, 0);
});
test("A09 stable-ID Patch is atomic, conflict checked, dry-run does not modify either input", () => {
  const p = compileProject(document());
  const original = canonical(p);
  const patch = {
    baseHash: p.hash,
    operations: [
      { collection: "notes", id: "noteA", op: "set", value: { id: "noteA", script: "updated" } },
    ],
  };
  const saved = canonical(patch);
  const result = applyPatch(p, patch, { dryRun: true });
  assert.equal(result.dryRun, true);
  assert.equal(result.project.definition.notes[0].script, "updated");
  assert.equal(canonical(p), original);
  assert.equal(canonical(patch), saved);
  assert.throws(() => applyPatch(p, { ...patch, baseHash: "bad" }), code("patch.conflict"));
  assert.throws(() =>
    applyPatch(p, {
      baseHash: p.hash,
      operations: [...patch.operations, { collection: "states", id: "a", op: "remove" }],
    }),
  );
  assert.equal(canonical(p), original);
  assert.throws(
    () =>
      applyPatch(p, {
        baseHash: p.hash,
        operations: [
          { collection: "notes", id: "noteA", op: "set", value: { id: "changed", script: "x" } },
        ],
      }),
    code("patch.id"),
  );
});
test("A09 explicit v1 identity migration is pure; unsupported migrations reject", () => {
  const d = document();
  const before = canonical(d);
  assert.equal(migration(d, 1, 1).changes.length, 0);
  assert.equal(canonical(d), before);
  assert.throws(() => migration(d, 0, 1), code("migration.unsupported"));
  assert.throws(() => migration(d, 1, 2));
});
test("A08 malicious semantic values never execute code and schema types share Core action contract", () => {
  const d = document();
  d.states[0].entry = [{ op: "eval", source: "globalThis.sideEffect=true" }];
  assert.throws(() => compileProject(d));
  const minimal = {
    schemaVersion: 1,
    projectId: "minimal",
    entryStateId: "a",
    states: [{ id: "a" }, { id: "b" }],
    sequence: ["a", "b"],
  };
  const p = compileProject(minimal);
  assert.equal(p.hash, hash(p.definition));
  assert.equal(createRuntime(p, { seed: 1 }).evaluate().stateId, "a");
});
