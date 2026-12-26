import assert from "node:assert/strict";
import test from "node:test";
import { applyChange, difference } from "../packages/project/edits.mjs";

const wire = (x) => JSON.parse(JSON.stringify(x));
test("Studio deltas preserve untouched branches, array membership and Unicode text", () => {
  const text = "あ".repeat(300) + "🍎" + "右".repeat(300);
  const original = {
    scenes: [
      { id: "left", notes: text },
      { id: "right", objects: [1, 2] },
    ],
    commonNotes: "Q",
  };
  const edited = {
    scenes: [
      { id: "left", notes: text.replace("🍎", "🍏") },
      { id: "right", objects: [1, 2] },
    ],
  };
  const diff = wire(difference(original, edited));
  assert.deepEqual(diff, { scenes: { 0: { notes: [300, 2, "🍏"] } }, commonNotes: [] });
  const actual = applyChange(original, diff);
  assert.deepEqual(actual, edited);
  assert.equal(actual.scenes[1], original.scenes[1]);
  assert.equal(original.scenes[0].notes, text);
  assert.equal(difference(actual, edited), undefined);
  assert.equal(applyChange(actual, {}), actual);
  for (const after of [
    [edited.scenes[1], edited.scenes[0]],
    [edited.scenes[0], { id: "third" }, edited.scenes[1]],
    [edited.scenes[0]],
    [],
  ]) {
    assert.deepEqual(applyChange(original.scenes, wire(difference(original.scenes, after))), after);
    assert.deepEqual(applyChange(after, wire(difference(after, original.scenes))), original.scenes);
  }
});

test("Studio rejects malformed ranges and fields without modifying the source", () => {
  const base = Object.freeze({ items: Object.freeze([1]), text: "hello" });
  for (const delta of [
    { items: { 1: [1] } },
    { items: { 0: [] } },
    { items: [-1, 1, []] },
    { items: [0, 2, []] },
    { items: [0, 1, ""] },
    { text: [1, 1, []] },
    { text: [4, 2, ""] },
    { missing: [] },
    { constructor: [1] },
    JSON.parse('{"__proto__":[{}]}'),
    null,
    [],
  ])
    assert.throws(() => applyChange(base, delta), /editor.change/);
});

import { canonical } from "@simpresentary/core";
import { compileProject, compileRevision, revisionText } from "@simpresentary/project";

function initialRevision() {
  const title = { id: "title", kind: "text", text: "日本語", style: "heading" };
  return compileRevision({
    projectId: "demo",
    styles: [{ id: "heading", fontSize: 18 }],
    scenes: [
      { id: "intro", objects: [title], notes: "冒頭", steps: [] },
      { id: "last", objects: [], steps: [] },
    ],
  });
}

test("Studio validates immutable shared revisions against the same canonical contract as full imports", () => {
  const base = initialRevision(),
    d = base.definition;
  assert.throws(() => {
    d.scenes[0].objects[0].text = "mutated";
  });
  const edit = applyChange(d, { scenes: { 0: { notes: ["新版🍎"] } } });
  const changed = compileRevision(edit, base);
  assert.strictEqual(changed.definition.scenes[1], d.scenes[1]);
  assert.strictEqual(changed.definition.scenes[0].objects, d.scenes[0].objects);
  assert.equal(d.scenes[0].notes, "冒頭");
  assert.deepEqual(changed, compileProject(edit));
  assert.equal(revisionText(changed), canonical(edit));
  const child = applyChange(edit, { scenes: { 0: { objects: { 0: { x: [368] } } } } });
  const moved = compileRevision(child, changed);
  assert.equal(moved.definition.scenes[0].objects[0].x, 368);
  assert.deepEqual(moved, compileProject(child));
  assert.equal(revisionText(structuredClone(moved)), undefined);
  const styles = compileRevision({ ...child, styles: [{ id: "heading", fontSize: 42 }] }, moved);
  assert.deepEqual(styles, compileProject(styles.definition));
  assert.equal(styles.definition.styles[0].fontSize, 42);
});

test("Incremental checks reject broken references, invalid shared inputs and untrusted baselines", () => {
  const base = initialRevision(),
    d = base.definition;
  const first = d.scenes[0],
    title = first.objects[0];
  const update = (fields) => ({ ...d, scenes: [{ ...first, ...fields }, d.scenes[1]] });
  const invalid = [
    update({ id: "last" }),
    update({ notes: "x".repeat(100001) }),
    update({ extra: 1 }),
    update({ camera: { scale: 0 } }),
    update({ layers: [{ id: "absent", visible: true }] }),
    update({ objects: [{ ...title, parent: "absent" }] }),
    update({ objects: [{ ...title, fontId: "absent" }] }),
    update({
      steps: [
        { animations: [{ target: "absent", start: "click", durationMs: 10, to: { x: 20 } }] },
      ],
    }),
    { ...d, styles: [] },
    { ...d, viewport: { width: 0, height: 800 } },
    { ...d, scenes: [] },
    { ...d, commonNotes: "\ud800" },
    { ...d, extra: "bad" },
  ];
  for (const value of invalid) {
    assert.throws(() => compileProject(value));
    assert.throws(() => compileRevision(value, base));
  }
  const fake = structuredClone(base);
  fake.definition.scenes[0].objects[0].style = "absent";
  assert.throws(() => compileRevision({ ...fake.definition, commonNotes: "a" }, fake));
  assert.deepEqual(
    compileRevision({ ...d, commonNotes: "b" }, base),
    compileProject({ ...d, commonNotes: "b" }),
  );
});
